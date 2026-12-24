<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter, type RouteLocationRaw } from "vue-router";
import FilterBar from "../components/FilterBar.vue";
import SearchRail from "../components/SearchRail.vue";
import SourcePanel from "../components/SourcePanel.vue";
import LoginForm from "../components/LoginForm.vue";
import ReviewQueue from "../components/ReviewQueue.vue";
import ResultRow from "../components/ResultRow.vue";
import HeldList from "../components/HeldList.vue";
import MarketPane from "../components/MarketPane.vue";
import MarketBlock from "../components/MarketBlock.vue";
import VehicleBody from "../components/VehicleBody.vue";
import { useWorkspace } from "../lib/useWorkspace";
import { useSession } from "../lib/useSession";
import { useReviewQueue } from "../lib/useReviewQueue";
import { byChange, changeMark, changeSummary, useLastVisit } from "../lib/useLastVisit";
import { api } from "../lib/api";
import { stamp } from "../lib/format";
import type { Result, Source } from "../lib/types";
import { sourceState, staleNotice, summarise } from "../lib/sourceState";
import { restoreFocus, sameItem, showStart } from "../lib/useFocus";
import { readListQuery, writeListQuery, type Sort } from "../lib/listQuery";
import { keepListTop, listLoading, listTop } from "../lib/listReady";
import { useWide } from "../lib/useWide";
import { priceScale } from "../lib/priceScale";
import { pageCountOf, pageHolding, pageOf, withUndo } from "../lib/listPage";

const route = useRoute();
const router = useRouter();
const opened = readListQuery(route.query);
const listShown = listLoading();
const ws = useWorkspace();
ws.scope.value = opened.scope;
const since = useLastVisit(ws.resultsSearchId);
const session = useSession();
const owner = session.owner;
const queue = useReviewQueue();
const showQueue = ref(false);
const showLogin = ref(false);
const showTrend = ref(false);
const showView = ref(false);
const showFilters = ref(false);
const sort = ref<Sort>(opened.sort);
const onlyBelowMedian = ref(opened.belowMedian);
const sources = ref<Source[]>([]);
const showSources = ref(false);
const wide = useWide();
const carId = ref(opened.carId);
const left = ref<HTMLElement | null>(null);
watch(() => route.query["fahrzeug"], (id) => { carId.value = typeof id === "string" && id !== "" ? id : null; });

const SORTERS = {
  vsMedian: (a: { vsMedian: number | null }, b: { vsMedian: number | null }) => (a.vsMedian ?? 0) - (b.vsMedian ?? 0),
  price: (a: { price: number }, b: { price: number }) => a.price - b.price,
  days: (a: { daysListed: number }, b: { daysListed: number }) => a.daysListed - b.daysListed,
  mileage: (a: { mileageKm: number | null }, b: { mileageKm: number | null }) =>
    (a.mileageKm ?? Infinity) - (b.mileageKm ?? Infinity),
} as const;

const visible = computed(() => {
  const rows = onlyBelowMedian.value ? ws.results.value.filter((r) => r.vsMedian !== null && r.vsMedian < 0) : ws.results.value;
  const marked = byChange(since.value);
  const order = sort.value === "changes"
    ? (a: Result, b: Result): number => marked(a, b) || SORTERS.vsMedian(a, b)
    : SORTERS[sort.value];
  // An ended advert cannot be bought: whatever the order, the running ones come first.
  return [...rows].sort((a, b) => Number(a.delistedAt !== null) - Number(b.delistedAt !== null) || order(a, b));
});

const changes = computed(() => changeSummary(visible.value, since.value));

/** What the closed view controls of a narrow screen would otherwise hide. */
const viewState = computed(() => [
  ws.scope.value === "all" ? "auch beendete" : null,
  onlyBelowMedian.value ? "nur unter Median" : null,
].filter(Boolean).join(", "));

const comparison = computed(() => ws.market.value?.comparison ?? null);
const scale = computed(() => (comparison.value === null ? null : priceScale(comparison.value)));

/** Stored for this search but filtered out by the words in the search box. */
const excluded = computed(() => ws.market.value?.excludedByText ?? 0);

/** Wanted ads and placeholder prices: stored, but not counted as listings. */
const held = computed(() => ws.market.value?.heldCount ?? 0);

/** Left out because the search sets a range for a value the advert does not state. */
const unknown = computed(() => ws.market.value?.unknownCount ?? 0);

/** Words the query read as a build period rather than as a word to look for. */
const periods = computed(() => ws.market.value?.periods ?? []);

/**
 * Rendering several hundred cards at once made the page heavy and buried the
 * market pane below an endless list. A new filter or search starts at page one;
 * a refresh only moves the reader off a page that no longer exists.
 */
const page = ref(opened.page);
/**
 * False until results have arrived, which a restored page has to wait for. A
 * failed load leaves it false, so the address keeps what was asked for.
 */
const loaded = ref(false);
/** Where each removed car stood among the visible ones. */
const removedAt = new Map<string, number>();
const lines = computed(() => {
  const gone = ws.removed.value;
  return withUndo(visible.value, gone, removedAt.get(gone?.id ?? "") ?? 0);
});
const pageCount = computed(() => pageCountOf(lines.value.length));
const paged = computed(() => pageOf(lines.value, page.value));

watch([sort, onlyBelowMedian, () => ws.scope.value], () => {
  page.value = 1;
  // The line's place belongs to the list as it was.
  ws.removed.value = null;
});
watch([pageCount, () => ws.loading.value, loaded], ([count, loading, ready]) => {
  if (ready && !loading && page.value > count) page.value = count;
});

watch([() => ws.market.value, () => ws.loading.value], ([report, loading]) => {
  if (report !== null && !loading) loaded.value = true;
});

const listState = computed(() => ({
  sort: sort.value, belowMedian: onlyBelowMedian.value, scope: ws.scope.value,
  page: page.value, searchId: ws.activeId.value, carId: carId.value,
}));

/** The car in the pane: the one the address names, or the first of the list. */
const shownId = computed(() =>
  visible.value.some((r) => r.id === carId.value) ? carId.value : visible.value[0]?.id ?? null);

/** With a pane the title chooses the car for it; without one it opens the car's page. */
const rowTarget = (id: string): RouteLocationRaw => (wide.value
  ? { query: writeListQuery({ ...listState.value, carId: id }) }
  : { path: `/fahrzeug/${id}`, query: ws.resultsSearchId.value === null ? {} : { suche: ws.resultsSearchId.value } });

const portalNames = computed(() => Object.fromEntries(sources.value.map((s) => [s.id, s.label])));
watch([listState, loaded], ([state, ready]) => {
  if (ready && route.name === "workspace") void router.replace({ query: writeListQuery(state), hash: route.hash });
});

function pickSearch(id: string): void {
  page.value = 1;
  void ws.select(id);
}

function runSearch(): void {
  page.value = 1;
  void ws.search();
}

function undoDelete(): void {
  page.value = 1;
  void ws.undoRemove();
}

const enabled = computed(() => sources.value.filter((s) => s.enabled));
const allFailed = computed(() =>
  enabled.value.length > 0 && enabled.value.every((s) => sourceState(s) === "failed"));
const attention = computed(() =>
  enabled.value.some((s) => ["failed", "stale"].includes(sourceState(s))));

const warning = computed(() => staleNotice(sources.value));
/** The last successful run of any active source, so "aktuell" has a time. */
const freshest = computed(() => enabled.value.map((s) => s.lastOkAt).filter((at) => at !== null).sort().at(-1) ?? null);

async function changeFilters(): Promise<void> {
  showFilters.value = true;
  await nextTick();
  document.querySelector<HTMLElement>("#criteria input")?.focus();
}

async function loadSources(): Promise<void> {
  try {
    sources.value = await api.sources();
  } catch {
    sources.value = [];
  }
}

async function toggleSource(id: string, enabled: boolean): Promise<void> {
  try {
    sources.value = await api.setSource(id, enabled);
  } catch {
    await loadSources();
  }
}

const savedName = computed(() =>
  ws.searches.value.find((s) => s.id === ws.activeId.value)?.name ?? null);

function create(): void {
  page.value = 1;
  // A narrow screen keeps the search field inside the filter form.
  showFilters.value = true;
  ws.reset();
  void ws.refresh();
  void restoreFocus('[data-focus="query"]');
}

async function login(password: string): Promise<void> {
  if (await session.login(password)) showLogin.value = false;
}

async function logout(): Promise<void> {
  // A delete still waiting for its undo time would be refused after the logout.
  await ws.commitRemove();
  await session.logout();
}

async function decide(id: string, action: (id: string) => Promise<void>): Promise<void> {
  if (queue.busy.value) return;
  const index = queue.submissions.value.findIndex((s) => s.id === id);
  await action(id);
  await restoreFocus(...sameItem("#queue", index), '[data-focus="queue"]', '[data-focus="logout"]');
}

async function accept(id: string): Promise<void> {
  await decide(id, queue.accept);
  await ws.reloadSearches();
}

const reject = (id: string): Promise<void> => decide(id, queue.reject);

function toggleQueue(): void {
  showQueue.value = !showQueue.value;
  void restoreFocus('[data-focus="logout"]');
}

function closeLogin(): void {
  showLogin.value = false;
  void restoreFocus('[data-focus="login"]');
}

function closeSources(): void {
  showSources.value = false;
  void restoreFocus('[data-focus="sources"]');
}

function closeQueue(): void {
  showQueue.value = false;
  queue.error.value = null;
  void restoreFocus('[data-focus="queue"]', '[data-focus="logout"]');
}

async function hide(id: string): Promise<void> {
  removedAt.set(id, visible.value.findIndex((r) => r.id === id));
  await ws.hideResult(id);
}

// As soon as the line is there: the refresh behind it can be slow.
watch(() => ws.removed.value, (gone) => {
  if (gone !== null) void restoreFocus('[data-focus="undo-car"]');
}, { flush: "post" });

async function undoHide(): Promise<void> {
  const id = ws.removed.value?.id;
  await ws.undoHide();
  await nextTick();
  const index = visible.value.findIndex((r) => r.id === id);
  if (index >= 0) page.value = pageHolding(index);
  await restoreFocus(`[data-car="${id ?? ""}"] h3 a`, '[data-focus="list"]');
}

async function release(id: string): Promise<void> {
  const index = ws.heldResults.value.findIndex((r) => r.id === id);
  await ws.releaseHeld(id);
  await restoreFocus(...sameItem("#held", index), '[data-focus="held"]', '[data-focus="list"]');
}

function turn(delta: number): void {
  const next = Math.min(pageCount.value, Math.max(1, page.value + delta));
  if (next === page.value) return;
  page.value = next;
  void showStart('[data-focus="list"]');
}

/** False until the first load, so that learning the session is not a change of it. */
let ready = false;

onMounted(async () => {
  await session.load();
  ready = true;
  await ws.loadSearches(opened.searchId);
  await loadSources();
  // Before the list counts as shown: the queue link adds a line to a narrow header, which would move a restored scroll position.
  if (owner.value) await queue.load();
  await nextTick();
  // Back from a car page: the column scrolls by itself, so the router does not restore it.
  if (left.value !== null && typeof window.history.state?.forward === "string") left.value.scrollTop = listTop();
  listShown();
});
onBeforeRouteLeave(() => keepListTop(left.value?.scrollTop ?? 0));
onUnmounted(listShown);
watch(owner, async (is) => {
  if (!ready) return;
  showQueue.value = false;
  if (!is) queue.clear();
  await ws.ownerChanged();
  await loadSources();
  if (is) await queue.load();
});
// Login, logout and an expired session all take away the control in use.
watch(owner, () => {
  if (ready) void restoreFocus('[data-focus="logout"]', '[data-focus="login"]', "h1");
}, { flush: "post" });
watch(() => ws.collecting.value, (busy) => { if (!busy) void loadSources(); });
</script>

<template>
  <div class="shell">
    <header class="app">
      <div class="brand">
        <h1 tabindex="-1">Fahrzeugmarkt</h1>
        <p v-if="!owner" class="about">Inserate eines Autos auf mehreren Portalen werden zusammengefasst, die Preise verfolgt.</p>
      </div>
      <SearchRail
        :searches="ws.searches.value" :active-id="ws.activeId.value"
        :current-count="ws.market.value?.activeCount ?? null"
        :saved-name="savedName" :deleted-name="ws.deleting.value?.name ?? null"
        :owner="owner" :sent="ws.sent.value"
        @select="pickSearch" @remove="ws.remove" @create="create" @save="ws.save" @undo="undoDelete" />
      <p v-if="owner && ws.job.value && ws.collecting.value" class="progress" role="status">
        Fragt {{ ws.job.value.current ?? "Quellen" }} ab, {{ ws.job.value.done }} von {{ ws.job.value.total }} fertig<template
          v-if="ws.job.value.stored > 0">, {{ ws.job.value.stored }} Angebote</template>
      </p>
      <p v-else-if="owner && ws.job.value?.timedOut" class="progress over" role="status">
        Abfrage nach Zeitlimit abgebrochen. Die Ergebnisse sind unvollständig.
      </p>
      <p v-if="session.expired.value" class="notice over" role="status">Die Anmeldung ist abgelaufen.</p>
      <p v-if="owner && session.logoutError.value" class="notice over" role="alert">{{ session.logoutError.value }}</p>
      <button
        class="link status" :class="{ over: attention }" data-focus="sources" aria-controls="sources"
        :aria-expanded="showSources" @click="showSources = !showSources" @keydown.esc="closeSources">
        Quellen: {{ summarise(sources) }}<template v-if="freshest">, Stand {{ stamp(freshest) }}</template>
      </button>
      <span class="account">
        <template v-if="owner">
          <button
            v-if="queue.submissions.value.length > 0 || showQueue" class="link" data-focus="queue"
            aria-controls="queue" :aria-expanded="showQueue" @click="toggleQueue" @keydown.esc="closeQueue">
            Zur Prüfung ({{ queue.submissions.value.length }})
          </button>
          <button class="link" data-focus="logout" @click="logout">Abmelden</button>
        </template>
        <button
          v-else-if="session.loginAvailable.value" class="link" data-focus="login" aria-controls="login"
          :aria-expanded="showLogin" @click="showLogin = !showLogin" @keydown.esc="closeLogin">
          Anmelden
        </button>
      </span>
    </header>

    <LoginForm
      v-if="showLogin && !owner" id="login" :error="session.loginError.value" :invalid="session.wrongPassword.value"
      @login="login" @keydown.esc="closeLogin" />
    <ReviewQueue
      v-if="owner && (showQueue || queue.error.value)" id="queue" :submissions="queue.submissions.value"
      :error="queue.error.value" :busy="queue.busy.value"
      @accept="accept" @reject="reject" @keydown.esc="closeQueue" />

    <SourcePanel
      v-if="showSources" id="sources" :sources="sources" :owner="owner"
      @toggle="toggleSource" @keydown.esc="closeSources" />

    <div class="work">
      <main ref="left" class="left">
        <FilterBar
          v-model="ws.criteria.value"
          v-model:open="showFilters"
          :loading="ws.loading.value"
          :collecting="ws.collecting.value"
          @search="runSearch" />

        <p v-if="ws.error.value" class="err" role="alert">{{ ws.error.value }}</p>

        <section v-if="ws.market.value" class="summary" aria-label="Markt">
          <MarketBlock :report="ws.market.value" :scale="scale" :warning="warning">
            <button class="link more" aria-controls="trend" :aria-expanded="showTrend" @click="showTrend = !showTrend">
              {{ showTrend ? "Marktdetails ausblenden" : "Marktdetails zeigen" }}
            </button>
          </MarketBlock>
          <MarketPane v-if="showTrend" id="trend" class="trend" :report="ws.market.value" />
        </section>

        <!-- Above the list: below a pager nobody reads why a car is missing. -->
        <div v-if="periods.length || held || unknown || excluded" class="left-out">
          <p v-for="p in periods" :key="p.token">
            „{{ p.token.toUpperCase() }}“ wird als Baujahre {{ p.fromYear }}–{{ p.toYear }} gelesen, auch wenn das Inserat das Wort nicht nennt.
          </p>
          <p v-if="held > 0">
            {{ held }} {{ held === 1 ? "Inserat" : "Inserate" }} zurückgehalten (Gesuche, Platzhalterpreise).
            <button
              v-if="owner" type="button" class="link" data-focus="held" aria-controls="held"
              :aria-expanded="ws.showHeld.value" @click="ws.toggleHeld">
              {{ ws.showHeld.value ? "Ausblenden" : "Ansehen" }}
            </button>
          </p>
          <HeldList v-if="owner && ws.showHeld.value" id="held" :results="ws.heldResults.value" @release="release" />
          <p v-if="unknown > 0">
            {{ unknown === 1 ? "1 Angebot fehlt in der Liste, weil es" : `${unknown} Angebote fehlen in der Liste, weil sie` }} einen Filterwert nicht {{ unknown === 1 ? "nennt" : "nennen" }} (Leistung, EZ, km).
          </p>
          <p v-if="excluded > 0">
            {{ excluded }} {{ excluded === 1 ? "gespeichertes Inserat passt" : "gespeicherte Inserate passen" }} nicht zum Suchtext „{{ ws.criteria.value.text }}“.
          </p>
        </div>

        <div class="toolbar">
          <div class="head">
            <h2 tabindex="-1" data-focus="list">Angebote ({{ visible.length }})</h2>
            <p v-if="changes" class="changes">{{ changes }}</p>
          </div>
          <button
            type="button" class="link view-toggle" aria-controls="view" :aria-expanded="showView"
            @click="showView = !showView">
            Ansicht{{ viewState ? `: ${viewState}` : " ändern" }}
          </button>
          <div id="view" class="view" :class="{ open: showView }">
            <span class="segmented" role="group" aria-label="Zeitraum">
              <button :aria-pressed="ws.scope.value === 'active'" @click="ws.setScope('active')">Aktiv</button>
              <button :aria-pressed="ws.scope.value === 'all'" @click="ws.setScope('all')">Auch beendete</button>
            </span>
            <label class="check"><input v-model="onlyBelowMedian" type="checkbox"> Nur unter Median</label>
            <label class="sort"><span class="sr-only">Sortierung</span>
              <select v-model="sort">
                <option value="vsMedian">Unter Median zuerst</option>
                <option value="price">Preis aufsteigend</option>
                <option value="days">Zuletzt eingestellt</option>
                <option value="mileage">Kilometer</option>
                <option value="changes">Änderungen zuerst</option>
              </select>
            </label>
          </div>
        </div>

        <section id="inhalt" tabindex="-1" aria-label="Angebotsliste">
          <!--
            Only while there is nothing to show. Replacing a populated list with a
            loading line unmounts every row, and a collection run refreshes about
            once a second, so the page jumped back to the top each time.
          -->
          <p v-if="ws.loading.value && lines.length === 0" class="empty">Lädt …</p>
          <!-- A failed load is not an empty result: the error line above says what happened. -->
          <p v-else-if="lines.length === 0 && !ws.error.value" class="empty">
            <template v-if="enabled.length === 0">
              Keine Quelle ist aktiv.<template v-if="owner"> Oben unter „Quellen“ mindestens ein Portal einschalten.</template>
            </template>
            <template v-else-if="allFailed">
              Alle aktiven Quellen sind gestört, neue Inserate kommen nicht herein.<template v-if="owner"> „Quellen“ oben nennt den Grund.</template>
            </template>
            <template v-else-if="onlyBelowMedian && ws.results.value.length > 0">
              Kein Angebot dieser Liste liegt unter dem Median.
            </template>
            <template v-else>
              Keine Treffer. Entweder gibt es das Fahrzeug gerade nicht, oder die Filter sind zu eng.
            </template>
            <button type="button" class="link" aria-controls="criteria" :aria-expanded="showFilters" @click="changeFilters">
              Filter ändern
            </button>
            <button v-if="ws.scope.value === 'active'" type="button" class="link" @click="ws.setScope('all')">Auch beendete zeigen</button>
          </p>
          <div v-else-if="lines.length > 0" class="list">
            <template v-for="{ car, removed } in paged" :key="car.id">
              <p v-if="removed" class="undo" role="status">
                Entfernt: {{ [car.make, car.model, car.variant].filter(Boolean).join(" ") }} ({{ car.sources.map((s) => portalNames[s] ?? s).join(", ") }}).
                <button type="button" class="link" data-focus="undo-car" @click="undoHide">Rückgängig</button>
              </p>
              <ResultRow
                v-else :result="car" :comparison="comparison" :scale="scale" :owner="owner"
                :mark="changeMark(car, since)" :to="rowTarget(car.id)" :replace="wide"
                :selected="wide && car.id === shownId" :portals="portalNames"
                @remove="hide" />
            </template>
          </div>
          <nav v-if="pageCount > 1" class="pager" aria-label="Seiten">
            <button type="button" class="btn" :aria-disabled="page === 1" @click="turn(-1)">Zurück</button>
            <span>Seite {{ page }} von {{ pageCount }}</span>
            <button type="button" class="btn" :aria-disabled="page === pageCount" @click="turn(1)">Weiter</button>
          </nav>
        </section>
      </main>

      <aside v-if="wide" class="pane" aria-label="Gewähltes Fahrzeug">
        <VehicleBody v-if="shownId" :id="shownId" :key="shownId" :search-id="ws.resultsSearchId.value" :report="ws.market.value" :full="false" />
        <p v-else-if="!ws.loading.value" class="dim">Kein Fahrzeug gewählt. Die Liste ist leer.</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.shell { display: flex; flex-direction: column; min-height: 100dvh; }
.app {
  display: flex; align-items: center; gap: var(--s1) var(--s5); flex-wrap: wrap;
  min-height: var(--bar); padding: var(--s2) var(--s5); border-bottom: 1px solid var(--ink);
}
h1 { margin: 0; font: 700 var(--t4)/1.2 var(--serif); }
.brand { display: flex; align-items: baseline; gap: 0 var(--s4); }
.about { margin: 0; font-size: var(--t1); line-height: 1.3; color: var(--ink-2); max-width: 46ch; }
.status, .account, .progress, .notice { margin: 0; font-size: var(--t2); }
.status { text-align: right; }
.status.over { color: var(--over); }
.account { display: flex; flex-wrap: wrap; gap: 0 var(--s4); }
.err { margin: 0; padding: var(--s3) var(--s5); color: var(--over); font-weight: 600; }
.summary { padding: var(--s3) var(--s5) var(--s1); border-bottom: 1px solid var(--rule); }
.more { font-size: var(--t1); }
.left-out { padding: var(--s2) var(--s5); font-size: var(--t1); line-height: 1.4; color: var(--ink-2); border-bottom: 1px solid var(--rule); }
.left-out p { margin: 0; }
.toolbar {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4);
  padding: var(--s2) var(--s5); border-bottom: 1px solid var(--ink); background: var(--bg);
}
.view { display: contents; font-size: var(--t2); }
.view-toggle { display: none; }
.head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s3); margin-right: auto; }
h2 { margin: 0; font: 700 var(--t4)/1.2 var(--serif); }
.changes { margin: 0; font-size: var(--t2); font-weight: 600; }
.segmented { display: flex; border: 1px solid var(--edge); border-radius: var(--r); overflow: hidden; }
.segmented button { padding: 0 var(--s3); }
.segmented button[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); }
.check, .sort { display: inline-flex; align-items: center; gap: var(--s2); min-height: var(--target); }
.check input { accent-color: var(--ink); }
select { padding: 0 var(--s2); border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); max-width: 11rem; }
.undo { margin: 0; padding: var(--s4) var(--s5); border-bottom: 1px solid var(--rule); background: var(--sunk); }
.empty .link { margin-right: var(--s4); }
.pager { display: flex; justify-content: center; align-items: center; gap: var(--s4); padding: var(--s5) 0 var(--s6); }
.pane .dim { margin: 0; }

@media (min-width: 75rem) {
  .shell { height: 100dvh; }
  .work { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--list) minmax(0, 1fr); }
  /* Positioned, so that a visually hidden label inside scrolls with its column and never lengthens the page. */
  .left, .pane { position: relative; overflow: auto; }
  .left { border-right: 1px solid var(--rule); }
  .pane { padding: var(--s5) var(--s6) var(--s7); container-type: inline-size; }
  .toolbar { position: sticky; top: 0; z-index: 1; }
}
@media (max-width: 34rem) {
  .app, .summary, .toolbar, .left-out, .err, .undo { padding-left: var(--s4); padding-right: var(--s4); }
  .app { row-gap: 0; column-gap: var(--s3); }
  .status { order: 2; }
  .account { order: 5; margin-left: auto; }
  .brand { display: contents; }
  h1 { margin-right: auto; }
  .about { order: 6; flex-basis: 100%; max-width: none; padding-bottom: var(--s1); }
  /* Running text, so that two short notices share a line. */
  .left-out p { display: inline; margin-right: var(--s2); }
  .view-toggle { display: inline-flex; }
  /* The change count wraps under the heading, so the view toggle keeps its place beside both. */
  .head { flex: 1 1 0; min-width: 0; line-height: 1.3; }
  .changes { font-size: var(--t1); }
  .view { display: none; }
  .view.open { display: flex; flex-basis: 100%; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s5); }
}
</style>
