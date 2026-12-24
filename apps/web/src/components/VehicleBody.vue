<script setup lang="ts">
import { computed, watch } from "vue";
import { COMPARISON } from "@carscope/core";
import PhotoGallery from "./PhotoGallery.vue";
import PriceHistory from "./PriceHistory.vue";
import PriceScale from "./PriceScale.vue";
import { carFigures } from "../lib/carFigures";
import { date, eur, mapsUrl, num, registration, wattToKw, wattToPs } from "../lib/format";
import { portalRows } from "../lib/portalRows";
import { lastChangeAt } from "../lib/priceChange";
import { priceScale } from "../lib/priceScale";
import type { MarketReport } from "../lib/types";
import { useVehicle } from "../lib/useVehicle";
import { comparisonSet, verdict } from "../lib/verdict";

const props = defineProps<{
  id: string;
  /** The saved search the list shows, so the car is compared with the same set. */
  searchId: string | null;
  /** The car's own page: with the data table and the seller's text, and as the page heading. */
  full: boolean;
  /** The market the list beside the pane shows, so both judge the car against the same set. */
  report?: MarketReport | null;
}>();

const { vehicle, history, market: own, marketNote, chosenSearch, warning, portals, error } = useVehicle(props.id, props.searchId);
const market = computed(() => props.report ?? own.value);

const title = computed(() =>
  vehicle.value === null
    ? ""
    : [vehicle.value.make, vehicle.value.model, vehicle.value.variant].filter(Boolean).join(" "));
watch(title, (name) => { if (name && props.full) document.title = `${name} | Fahrzeugmarkt`; });

const price = computed(() => vehicle.value?.currentPrice.baseAmount ?? 0);
const firstPrice = computed(() => vehicle.value?.firstPrice.baseAmount ?? 0);
const changedAt = computed(() => lastChangeAt(history.value));
const rows = computed(() => portalRows(vehicle.value?.listings ?? []));
const portal = (id: string): string => portals.value[id] ?? id;

const comparison = computed(() => {
  const c = market.value?.comparison;
  return c === undefined || c.basis === COMPARISON.none ? null : c;
});
const scale = computed(() => (comparison.value === null ? null : priceScale(comparison.value)));
const ended = computed(() => vehicle.value !== null && vehicle.value.delistedAt !== null);
const say = computed(() => (comparison.value === null ? null : verdict(price.value, comparison.value, ended.value)));

const data = computed(() => (vehicle.value === null ? [] : carFigures(vehicle.value)));

/** The portal's own date where it states one; otherwise only how long this app has seen the advert. */
const age = computed(() => {
  const v = vehicle.value;
  if (v === null) return "";
  if (v.daysListed === 0) return v.firstListedAt ? "heute eingestellt" : "neu erfasst";
  const days = `${String(v.daysListed)} ${v.daysListed === 1 ? "Tag" : "Tagen"}`;
  return v.firstListedAt ? `seit ${days} online laut Portal` : `seit ${days} beobachtet`;
});
const seller = computed(() => {
  const v = vehicle.value;
  if (v === null) return null;
  return v.sellerName ?? (v.sellerType === "private" ? "von privat" : v.sellerType === "dealer" ? "vom Händler" : null);
});
const watchedSince = computed(() => history.value.map((p) => p.observedAt).sort()[0] ?? null);
const page = computed(() => ({ path: `/fahrzeug/${props.id}`, query: props.searchId === null ? {} : { suche: props.searchId } }));
</script>

<template>
  <div :class="['body', { full }]">
    <PhotoGallery v-if="vehicle" class="photos" aria-label="Fotos" :photos="vehicle.photos" :seed="vehicle.id" />

    <div class="side">
      <section class="sum" aria-label="Preis">
        <!-- One element through loading and after it, so a focus placed on it stays. -->
        <component :is="full ? 'h1' : 'h2'" class="title" tabindex="-1">{{ vehicle ? title : "Fahrzeug" }}</component>
        <p v-if="error" class="dim state">{{ error }}</p>
        <p v-else-if="!vehicle" class="dim state">Lädt …</p>
        <template v-else>
        <p v-if="vehicle.delistedAt" class="notice">
          Inserat beendet am {{ date(vehicle.delistedAt) }}. Der Preis ist der letzte Angebotspreis, zuletzt gesehen am
          {{ date(vehicle.currentPrice.observedAt) }} bei {{ portal(vehicle.currentPrice.sourceId) }}.
        </p>
        <p class="amount">{{ eur(price) }}</p>
        <p v-if="say" class="verdict">
          <strong :class="ended ? null : say.tone">{{ say.distance }}</strong>, {{ say.zone }}
        </p>
        <p v-if="price !== firstPrice" class="change">
          {{ price < firstPrice ? "Gesenkt" : "Erhöht" }} von {{ eur(firstPrice) }} auf {{ eur(price) }}<template v-if="changedAt">, zuletzt am {{ date(changedAt) }}</template>
        </p>
        <template v-if="market">
          <template v-if="scale && comparison">
            <PriceScale class="strip" :scale="scale" :comparison="comparison" :price="price" :tone="say?.tone ?? null" :ended="ended" ends />
            <!-- Beside the list its market block already says both. -->
            <template v-if="full">
              <p class="legend"><i class="sw" />Mittlere Hälfte: {{ eur(comparison.p25) }} bis {{ eur(comparison.p75) }}</p>
              <p class="dim">Verglichen mit {{ comparisonSet(comparison, market.activeCount) }}.</p>
            </template>
          </template>
          <p v-else class="dim">Noch kein Median: weniger als 5 Fahrzeuge in den letzten 12 Monaten.</p>
          <p v-if="chosenSearch && !report" class="dim chosen">Vergleich mit der gespeicherten Suche „{{ chosenSearch }}“.</p>
          <p v-if="warning && full" class="over">{{ warning }}</p>
        </template>
        <p v-else class="dim">{{ marketNote }}</p>
        <p class="data">
          <span v-for="d in data" :key="d.lead + d.figure + d.unit">
            <i v-if="d.lead" class="lead">{{ d.lead }}</i><b v-if="d.figure">{{ d.figure }}</b><i v-if="d.unit" class="unit">{{ d.unit }}</i>
          </span>
        </p>
        <p class="where dim">
          <span>{{ vehicle.city ?? vehicle.market }}</span>
          <span v-if="!vehicle.delistedAt">{{ age }}</span>
          <span v-if="seller">{{ seller }}</span>
        </p>
        <RouterLink v-if="!full" class="link" :to="page">Daten und Beschreibung ansehen</RouterLink>
        </template>
      </section>

      <section v-if="vehicle" class="ads" aria-label="Inserate">
        <component :is="full ? 'h2' : 'h3'" class="sub">Inserate</component>
        <ul class="adverts">
          <li v-for="row in rows" :key="row.sourceId">
            <span class="source">{{ portal(row.sourceId) }}</span>
            <span class="figure">{{ row.price === null ? "ohne Preis" : eur(row.price) }}</span>
            <span class="dim">
              <template v-if="row.endedAt === null && row.price !== null && row.price > price">
                {{ eur(row.price - price) }} teurer,
              </template>
              erfasst am {{ date(row.firstSeenAt) }}<template v-if="row.endedAt">, beendet am {{ date(row.endedAt) }}</template>
            </span>
            <span class="links">
              <a v-for="(url, i) in row.urls" :key="url" class="link" :href="url" target="_blank" rel="noopener">
                {{ row.urls.length === 1 ? "Inserat öffnen" : `„${row.titles[i] ?? ""}“ öffnen` }}<span class="sr-only"> bei {{ portal(row.sourceId) }}</span>
              </a>
            </span>
          </li>
        </ul>
        <p class="dim">
          <template v-if="rows.length > 1">Als ein Fahrzeug zusammengefasst. </template>
          {{ ended ? "Es zählt der letzte Angebotspreis." : "Es zählt der günstigste Preis der laufenden Inserate." }}
        </p>
      </section>
    </div>

    <section v-if="vehicle" class="hist" aria-label="Preisverlauf">
      <component :is="full ? 'h2' : 'h3'" class="sub">Preisverlauf</component>
      <p class="facts">
        <span v-if="watchedSince">beobachtet seit <b>{{ date(watchedSince) }}</b></span>
        <span><b>{{ vehicle.priceChangeCount }}</b> {{ vehicle.priceChangeCount === 1 ? "Preisänderung" : "Preisänderungen" }}</span>
      </p>
      <PriceHistory :history="history" :portals="portals" />
    </section>

    <template v-if="full && vehicle">
      <section class="facts-table" aria-labelledby="daten">
        <h2 id="daten" class="sub">Daten</h2>
        <dl>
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
          <dt>{{ vehicle.firstListedAt ? "Online laut Portal" : "Beobachtet" }}</dt>
          <dd>{{ vehicle.daysListed }} {{ vehicle.daysListed === 1 ? "Tag" : "Tage" }}</dd>
        </dl>
      </section>

      <section v-if="vehicle.description" class="text" aria-labelledby="beschreibung">
        <h2 id="beschreibung" class="sub">Beschreibung des Anbieters</h2>
        <p class="description">{{ vehicle.description }}</p>
        <p class="dim">Der Text kann gekürzt sein.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
p { margin: 0; }
.state { padding: var(--s5) 0; }
.body > * { min-width: 0; }
.photos { max-width: none; }
.side { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: var(--s6); margin-top: var(--s5); }
.title { margin: 0 0 var(--s2); font: 700 var(--t5)/1.15 var(--serif); overflow-wrap: anywhere; }
.notice { margin-bottom: var(--s2); font-size: var(--t2); color: var(--ink-2); }
.amount { font: 700 var(--t6)/1.1 var(--serif); }
.verdict { margin-top: var(--s2); }
.change { font-size: var(--t2); }
.strip { margin: var(--s3) 0 var(--s5); }
.legend { font-size: var(--t1); }
.sw { display: inline-block; width: var(--s5); height: var(--s2); margin-right: var(--s2); border-radius: var(--r); background: var(--band); }
.dim, p.over { font-size: var(--t1); }
.chosen { overflow-wrap: anywhere; }
.data, .where, .facts { display: flex; flex-wrap: wrap; gap: 0 var(--s4); }
.data { margin-top: var(--s4); font-size: var(--t2); color: var(--ink-2); }
.data i { font-style: normal; }
.data .lead { margin-right: var(--s1); }
.data .unit { margin-left: var(--s1); }
.data b, .facts b { color: var(--ink); font-weight: 600; }
.sub { margin: 0 0 var(--s2); font: 700 var(--t4)/1.2 var(--serif); }
.adverts { margin: 0; padding: 0; list-style: none; }
.adverts li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline;
  gap: 0 var(--s4); padding: var(--s2) 0; border-bottom: 1px solid var(--rule);
}
.source { font-weight: 600; overflow-wrap: anywhere; }
.figure { font-weight: 700; text-align: right; }
.adverts .dim, .links { grid-column: 1 / -1; }
.links { display: flex; flex-wrap: wrap; gap: 0 var(--s4); min-width: 0; overflow-wrap: anywhere; }
.adverts + p { margin-top: var(--s2); }
.hist, .facts-table, .text { margin-top: var(--s5); padding-top: var(--s5); border-top: 1px solid var(--rule); }
.facts { margin-bottom: var(--s2); font-size: var(--t2); color: var(--ink-2); }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--s2) var(--s6); margin: 0; }
dt { color: var(--ink-2); }
dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
dd .link { margin-left: var(--s3); font-weight: 400; }
.description { max-width: 68ch; white-space: pre-wrap; overflow-wrap: anywhere; }

@media (min-width: 62.5rem) {
  .body.full { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); column-gap: var(--s7); align-items: start; }
  .body.full > * { grid-column: 1; }
  .body.full .side { display: block; grid-column: 2; grid-row: 1 / span 4; position: sticky; top: var(--s5); margin-top: 0; }
  .body.full .ads { margin-top: var(--s5); padding-top: var(--s5); border-top: 1px solid var(--rule); }
}
@media (max-width: 62.49rem) {
  .side { display: block; }
  .ads { margin-top: var(--s5); padding-top: var(--s5); border-top: 1px solid var(--rule); }
}
/* A narrow pane stacks price and adverts, as the phone does. */
@container (max-width: 34rem) {
  .side { display: block; }
  .ads { margin-top: var(--s5); padding-top: var(--s5); border-top: 1px solid var(--rule); }
}
</style>
