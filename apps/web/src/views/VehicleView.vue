<script setup lang="ts">
import { computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { COMPARISON, relativeToMedian } from "@carscope/core";
import MarketLine from "../components/MarketLine.vue";
import PhotoGallery from "../components/PhotoGallery.vue";
import PriceHistory from "../components/PriceHistory.vue";
import PriceStrip from "../components/PriceStrip.vue";
import { date, eur, mapsUrl, num, pct, registration, wattToKw, wattToPs } from "../lib/format";
import { portalRows } from "../lib/portalRows";
import { priceScale } from "../lib/priceScale";
import { useVehicle } from "../lib/useVehicle";

const route = useRoute();
const router = useRouter();
/** The list this page was opened from. Going back to it keeps its place. */
const from: unknown = window.history.state?.back;
const list = typeof from === "string" && router.resolve(from).name === "workspace" ? from : null;

function toList(event: MouseEvent): void {
  // A modified click opens a new tab.
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (list === null) void router.push("/");
  else router.back();
}
const search = route.query["suche"];
const { vehicle, history, market, marketNote, chosenSearch, warning, error } = useVehicle(
  String(route.params["id"]), typeof search === "string" && search !== "" ? search : null,
);

const title = computed(() =>
  vehicle.value === null
    ? ""
    : [vehicle.value.make, vehicle.value.model, vehicle.value.variant].filter(Boolean).join(" "));
watch(title, (name) => { if (name) document.title = `${name} | Fahrzeugmarkt`; });

const price = computed(() => vehicle.value?.currentPrice.baseAmount ?? 0);
const firstPrice = computed(() => vehicle.value?.firstPrice.baseAmount ?? 0);
const change = computed(() => price.value - firstPrice.value);
const rows = computed(() => portalRows(vehicle.value?.listings ?? []));

const comparison = computed(() => {
  const c = market.value?.comparison;
  return c === undefined || c.basis === COMPARISON.none ? null : c;
});
const scale = computed(() => (comparison.value === null ? null : priceScale(comparison.value)));
const vsMedian = computed(() =>
  comparison.value === null ? null : relativeToMedian(price.value, comparison.value.p50));
</script>

<template>
  <div>
    <header class="app">
      <a :href="list ?? '/'" class="link" @click="toList">Alle Angebote</a>
    </header>

    <main id="inhalt" tabindex="-1" class="detail">
      <h1 tabindex="-1">{{ vehicle ? title : "Fahrzeug" }}</h1>
      <p v-if="error" class="faint">{{ error }}</p>
      <p v-else-if="!vehicle" class="faint">Lädt …</p>

      <template v-else>
        <section aria-labelledby="preis">
          <h2 id="preis" class="sr-only">Preis</h2>
          <p v-if="vehicle.delistedAt" class="over">
            Inserat beendet am {{ date(vehicle.delistedAt) }}. Der Preis ist der letzte Angebotspreis.
          </p>
          <p class="price">
            <span class="amount">{{ eur(price) }}</span>
            <span v-if="vsMedian !== null" :class="vsMedian < 0 ? 'under' : 'over'">{{ pct(vsMedian) }} zum Median</span>
            <span v-if="change !== 0" class="dim">{{ eur(Math.abs(change)) }} {{ change < 0 ? "gesenkt" : "erhöht" }}</span>
          </p>
          <PriceStrip
            v-if="scale && comparison" class="strip"
            :scale="scale" :comparison="comparison" :price="price" :first-price="firstPrice" />
          <template v-if="market">
            <MarketLine :report="market" :warning="warning" />
            <p v-if="chosenSearch" class="dim chosen">Vergleich mit der gespeicherten Suche „{{ chosenSearch }}“.</p>
          </template>
          <p v-else class="dim">{{ marketNote }}</p>
        </section>

        <section class="panel" aria-labelledby="inserate">
          <h2 id="inserate">Inserate</h2>
          <ul class="adverts">
            <li v-for="row in rows" :key="row.sourceId">
              <span class="source">{{ row.sourceId }}</span>
              <span class="figure">{{ row.price === null ? "Preis nicht angegeben" : eur(row.price) }}</span>
              <span class="dim">
                <template v-if="row.endedAt === null && row.price !== null && row.price > price">
                  {{ eur(row.price - price) }} teurer,
                </template>
                erfasst am {{ date(row.firstSeenAt) }}<template v-if="row.endedAt">,
                  <span class="over">beendet am {{ date(row.endedAt) }}</span></template>
              </span>
              <span class="links">
                <a v-for="(url, i) in row.urls" :key="url" class="link" :href="url" target="_blank" rel="noopener">
                  {{ i === 0 ? "Inserat öffnen" : `Weiteres Inserat ${i + 1}` }}<span class="sr-only"> bei {{ row.sourceId }}</span>
                </a>
              </span>
            </li>
          </ul>
          <p v-if="rows.length > 1" class="dim">
            Als ein Fahrzeug zusammengefasst. Es zählt der günstigste Preis der noch laufenden Inserate.
          </p>
        </section>

        <section class="panel" aria-labelledby="verlauf">
          <h2 id="verlauf">Preisverlauf</h2>
          <PriceHistory :history="history" />
        </section>

        <section class="panel" aria-labelledby="fotos">
          <h2 id="fotos">Fotos</h2>
          <PhotoGallery :photos="vehicle.photos" :seed="vehicle.id" />
        </section>

        <section class="panel" aria-labelledby="daten">
          <h2 id="daten">Daten</h2>
          <dl class="facts">
            <dt>Erstzulassung</dt><dd>{{ registration(vehicle.firstRegistration) }}</dd>
            <dt>Kilometerstand</dt>
            <dd>{{ vehicle.mileageKm === null ? "nicht angegeben" : `${num(vehicle.mileageKm)} km` }}</dd>
            <dt>Leistung</dt>
            <dd>{{ vehicle.powerW === null ? "nicht angegeben" : `${wattToPs(vehicle.powerW)} PS, ${wattToKw(vehicle.powerW)} kW` }}</dd>
            <dt>Getriebe</dt>
            <dd>{{ vehicle.gearbox === null ? "nicht angegeben" : vehicle.gearbox === "manual" ? "Schaltung" : "Automatik" }}</dd>
            <dt>Standort</dt>
            <dd>
              {{ [vehicle.postalCode, vehicle.city].filter(Boolean).join(" ") || vehicle.market }}
              <a v-if="mapsUrl(vehicle)" class="link" :href="mapsUrl(vehicle) ?? '#'" target="_blank" rel="noopener">Karte</a>
            </dd>
            <dt>Anbieter</dt>
            <dd>{{ vehicle.sellerName ?? (vehicle.sellerType === "private" ? "Privat" : "nicht angegeben") }}</dd>
            <dt>{{ vehicle.firstListedAt ? "Online" : "Beobachtet" }}</dt>
            <dd>{{ vehicle.daysListed }} {{ vehicle.daysListed === 1 ? "Tag" : "Tage" }}</dd>
            <dt>Preisänderungen</dt><dd>{{ vehicle.priceChangeCount }}</dd>
          </dl>
        </section>

        <section v-if="vehicle.description" class="panel" aria-labelledby="beschreibung">
          <h2 id="beschreibung">Beschreibung des Anbieters</h2>
          <p class="description">{{ vehicle.description }}</p>
        </section>
      </template>
    </main>
  </div>
</template>

<style scoped>
.app { padding: var(--s2) var(--s5); border-bottom: 1px solid var(--edge); }
.detail { display: grid; gap: var(--s6); max-width: 64rem; padding: var(--s4) var(--s5) var(--s7); }
.detail > * { min-width: 0; }
h1 { margin: 0; font-size: var(--t4); font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
h2 { margin: 0 0 var(--s3); font-size: var(--t3); font-weight: 600; }
p { margin: 0; }
.price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s4); }
.amount { font-size: var(--t5); font-weight: 600; }
.strip { max-width: 30rem; }
.chosen { overflow-wrap: anywhere; }
.adverts { margin: 0; padding: 0; list-style: none; }
.adverts li {
  display: grid; grid-template-columns: 9rem 7rem minmax(0, 1fr) auto; align-items: center;
  gap: 0 var(--s4); padding: var(--s2) 0; border-bottom: 1px solid var(--rule);
}
.source { font-weight: 600; overflow-wrap: anywhere; }
.figure { font-family: var(--figures); font-size: var(--t3); }
.links { display: flex; flex-wrap: wrap; gap: 0 var(--s3); }
.adverts + p { margin-top: var(--s3); }
.facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--s2) var(--s5); margin: 0; }
.facts dt { color: var(--ink-2); }
.facts dd { margin: 0; overflow-wrap: anywhere; }
.facts .link { margin-left: var(--s3); }
.adverts li:last-child { border-bottom: 0; }
.description { max-width: 72ch; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 48rem) {
  .adverts li { grid-template-columns: minmax(0, 1fr) auto; }
  .adverts li > .dim, .links { grid-column: 1 / -1; }
}
@media (max-width: 34rem) {
  .app, .detail { padding-left: var(--s4); padding-right: var(--s4); }
}
</style>
