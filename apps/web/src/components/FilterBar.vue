<script setup lang="ts">
import { computed } from "vue";
import { MARKET, MARKETS, type Market } from "@carscope/core";
import { criteriaSummary, FUEL_LABELS, GEARBOX_LABELS, SELLER_LABELS } from "../lib/criteriaSummary";
import type { EditableCriteria } from "../lib/types";

/**
 * The criteria are owned by the workspace, so they arrive as a model rather than
 * a prop the component writes through.
 */
const criteria = defineModel<EditableCriteria>({ required: true });

const CURRENT_YEAR = new Date().getFullYear();

const props = defineProps<{ loading: boolean; collecting: boolean }>();
const emit = defineEmits<{ search: [] }>();

const open = defineModel<boolean>("open", { required: true });

/** The button stays enabled, so that it keeps the focus; a repeat does nothing. */
function submit(): void {
  if (!props.loading && !props.collecting) emit("search");
}
const summary = computed(() => criteriaSummary(criteria.value));

const COUNTRY_LABELS: Readonly<Record<Market, string>> = {
  [MARKET.de]: "Deutschland",
  [MARKET.at]: "Österreich",
  [MARKET.nl]: "Niederlande",
  [MARKET.be]: "Belgien",
  [MARKET.lu]: "Luxemburg",
  [MARKET.it]: "Italien",
  [MARKET.es]: "Spanien",
  [MARKET.fr]: "Frankreich",
  [MARKET.se]: "Schweden",
  [MARKET.ch]: "Schweiz",
  [MARKET.pl]: "Polen",
};

/** The bounds the API declares, so the form cannot ask for something it will refuse. */
const RANGES = [
  { key: "priceEur", label: "Preis in €", min: 0, max: 10_000_000 },
  { key: "mileageKm", label: "Kilometer", min: 0, max: 2_000_000 },
  { key: "registrationYear", label: "Erstzulassung", min: 1900, max: CURRENT_YEAR + 1 },
  { key: "powerPs", label: "Leistung in PS", min: 0, max: 2_000 },
] as const;

const RADIUS_OPTIONS = [
  { label: "ohne Umkreis", value: null },
  { label: "50 km", value: 50 },
  { label: "100 km", value: 100 },
  { label: "200 km", value: 200 },
  { label: "500 km", value: 500 },
];

function toggleCountry(code: Market): void {
  const markets = criteria.value.markets;
  criteria.value = {
    ...criteria.value,
    markets: markets.includes(code) ? markets.filter((m) => m !== code) : [...markets, code],
  };
}
</script>

<template>
  <form :class="['filters', { open }]" @submit.prevent="submit">
    <div class="search">
      <input v-model="criteria.text" data-focus="query" placeholder="Marke, Modell oder Stichwort" aria-label="Marke, Modell oder Stichwort">
      <button class="btn primary" type="submit" :aria-disabled="loading || collecting">
        {{ collecting ? "Fragt Quellen ab" : "Suchen" }}
      </button>
    </div>

    <p class="summary">
      <button type="button" class="link" aria-controls="criteria" :aria-expanded="open" @click="open = !open">
        {{ open ? "Filter schließen" : "Filter ändern" }}
      </button>
      <span class="dim"><span v-if="criteria.text" class="q">{{ criteria.text }}, </span>{{ summary }}</span>
    </p>

    <div v-show="open" id="criteria" class="criteria">
      <fieldset v-for="r in RANGES" :key="r.key">
        <legend>{{ r.label }}</legend>
        <span class="pair">
          <input
            v-model.number="criteria[r.key].min" type="number" inputmode="numeric"
            :min="r.min" :max="r.max" :aria-label="`${r.label} von`" placeholder="von">
          <input
            v-model.number="criteria[r.key].max" type="number" inputmode="numeric"
            :min="r.min" :max="r.max" :aria-label="`${r.label} bis`" placeholder="bis">
        </span>
      </fieldset>
      <label class="field">Kraftstoff
        <select v-model="criteria.fuel">
          <option :value="null">egal</option>
          <option v-for="(label, value) in FUEL_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label class="field">Getriebe
        <select v-model="criteria.gearbox">
          <option :value="null">egal</option>
          <option v-for="(label, value) in GEARBOX_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label class="field">Anbieter
        <select v-model="criteria.sellerType">
          <option :value="null">egal</option>
          <option v-for="(label, value) in SELLER_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <fieldset>
        <legend>Umkreis um PLZ</legend>
        <span class="pair">
          <input v-model="criteria.postalCode" inputmode="numeric" maxlength="10" placeholder="PLZ" aria-label="Postleitzahl">
          <select v-model="criteria.radiusKm" aria-label="Radius">
            <option v-for="r in RADIUS_OPTIONS" :key="String(r.value)" :value="r.value">{{ r.label }}</option>
          </select>
        </span>
      </fieldset>
      <fieldset class="countries">
        <legend>Länder</legend>
        <label v-for="code in MARKETS" :key="code">
          <input type="checkbox" :checked="criteria.markets.includes(code)" @change="toggleCountry(code)">
          {{ COUNTRY_LABELS[code] }}
        </label>
        <span v-if="criteria.markets.length === 0" class="over">Ohne Auswahl alle Länder, deutlich langsamer.</span>
      </fieldset>
    </div>
  </form>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s4); padding: var(--s3) var(--s5); border-bottom: 1px solid var(--rule); }
.search { display: flex; flex: 0 1 22rem; gap: var(--s2); }
input, select { padding: var(--s2) var(--s3); border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); }
.search input { flex: 1; min-width: 0; }
.summary { display: flex; flex: 1 1 14rem; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s3); margin: 0; font-size: var(--t2); }
.q { display: none; }
.criteria { flex-basis: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: var(--s3) var(--s4); padding: var(--s2) 0; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend, .field { padding: 0; font-size: var(--t1); color: var(--ink-2); }
.field { display: flex; flex-direction: column; }
.field select { font-size: var(--t3); color: var(--ink); }
.pair { display: flex; gap: var(--s2); }
.pair input, .pair select { flex: 1; min-width: 0; }
.pair select { flex: 2; }
.countries { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 0 var(--s4); }
.countries label { display: inline-flex; align-items: center; gap: var(--s2); min-height: var(--target); }
.countries input { accent-color: var(--ink); }
@media (max-width: 34rem) {
  .filters { padding: var(--s2) var(--s4); }
  /* The search field belongs to the form that "Filter ändern" opens, so the list starts sooner. */
  .search { display: none; }
  .filters.open .search { display: flex; flex-basis: 100%; }
  .summary { display: block; }
  .summary .link { float: right; margin-left: var(--s3); }
  .q { display: inline; color: var(--ink); }
}
</style>
