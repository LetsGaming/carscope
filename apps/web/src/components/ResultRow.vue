<script setup lang="ts">
import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import type { Comparison } from "@carscope/core";
import PhotoFrame from "./PhotoFrame.vue";
import PriceScale from "./PriceScale.vue";
import { date, eur, num, registration, relativeTime, wattToPs } from "../lib/format";
import type { PriceScale as Scale } from "../lib/priceScale";
import type { ChangeMark } from "../lib/useLastVisit";
import type { Result } from "../lib/types";
import { verdict } from "../lib/verdict";

const props = defineProps<{
  result: Result; comparison: Comparison | null; scale: Scale | null; owner: boolean; mark: ChangeMark | null;
  /** Where the title leads: the pane beside the list, or the car's own page. */
  to: RouteLocationRaw;
  /** A choice for the pane replaces the address, so the way back leaves the list in one step. */
  replace: boolean;
  /** The pane shows this car. */
  selected: boolean;
  /** Portal names by source id. */
  portals: Readonly<Record<string, string>>;
}>();
const emit = defineEmits<{ remove: [id: string] }>();

const title = computed(() =>
  [props.result.make, props.result.model, props.result.variant].filter(Boolean).join(" "));
const priceId = computed(() => `price-${props.result.id}`);
const placeId = computed(() => `place-${props.result.id}`);
const described = computed(() => `${priceId.value} ${placeId.value}`);
const ended = computed(() => props.result.delistedAt !== null);
const say = computed(() => (props.comparison === null ? null : verdict(props.result.price, props.comparison)));

const change = computed(() => {
  const by = props.result.price - props.result.firstPrice;
  if (by === 0) return null;
  const when = props.result.priceChangedAt === null ? "" : ` am ${date(props.result.priceChangedAt)}`;
  return `${eur(Math.abs(by))} ${by < 0 ? "gesenkt" : "erhöht"}${when}`;
});

/** The figure is what the eye compares down the list; its unit stays quiet. */
const data = computed(() => [
  { lead: "EZ", figure: registration(props.result.firstRegistration), unit: "" },
  props.result.mileageKm === null
    ? { lead: "", figure: "", unit: "km nicht angegeben" }
    : { lead: "", figure: num(props.result.mileageKm), unit: "km" },
  props.result.powerW === null ? null : { lead: "", figure: String(wattToPs(props.result.powerW)), unit: "PS" },
  props.result.gearbox === null ? null : { lead: "", figure: props.result.gearbox === "manual" ? "Schaltung" : "Automatik", unit: "" },
].filter((part) => part !== null));

/**
 * How long the advert has been up, where the portal says so. Otherwise this is
 * only how long we have been watching, and it is labelled as such: a car
 * collected today has not been online for zero days.
 */
const age = computed(() => {
  if (props.result.delistedAt !== null) return `Inserat beendet ${relativeTime(props.result.delistedAt)}`;
  const days = props.result.daysListed;
  const since = `seit ${String(days)} ${days === 1 ? "Tag" : "Tagen"}`;
  if (props.result.daysListedExact) return days === 0 ? "heute eingestellt" : `${since} online`;
  return days === 0 ? "neu erfasst" : `${since} beobachtet`;
});
</script>

<template>
  <article :class="['row', { gone: ended, on: selected }]" :data-car="result.id">
    <RouterLink :to="to" :replace="replace" class="photo" tabindex="-1" aria-hidden="true">
      <PhotoFrame :src="result.thumbnail" :seed="result.id" />
      <span v-if="result.delistedAt" class="ended">Beendet am {{ date(result.delistedAt) }}</span>
    </RouterLink>

    <div class="car">
      <div class="head">
        <h3>
          <span v-if="mark" class="mark">{{ mark }}</span>
          <RouterLink :to="to" :replace="replace" :aria-current="selected ? 'true' : undefined" :aria-describedby="described">{{ title }}</RouterLink>
        </h3>
        <p :id="priceId" class="amount">{{ eur(result.price) }}</p>
      </div>
      <p v-if="say" class="verdict">
        <strong :class="ended ? null : say.tone">{{ ended ? `Zuletzt ${say.distance.replace("Am", "am")}` : say.distance }}</strong>, {{ say.zone }}
      </p>
      <p class="data">
        <span v-for="d in data" :key="d.lead + d.figure + d.unit">
          <i v-if="d.lead" class="lead">{{ d.lead }}</i><b v-if="d.figure">{{ d.figure }}</b><i v-if="d.unit" class="unit">{{ d.unit }}</i>
        </span>
      </p>
      <p :id="placeId" class="where">
        <span>{{ result.city ?? result.market }}</span>
        <span>{{ age }}</span>
        <span>{{ result.sources.map((s) => portals[s] ?? s).join(", ") }}</span>
      </p>
      <p v-if="change" class="change">{{ change }}</p>
      <div class="foot">
        <PriceScale
          v-if="scale && comparison" class="strip"
          :scale="scale" :comparison="comparison" :price="result.price" :tone="say?.tone ?? null" :ended="ended" />
        <button
          v-if="owner" type="button" class="link remove"
          :aria-label="`${title} entfernen`" :aria-describedby="described"
          title="Passt nicht? Aus der Liste entfernen. Bleibt auch nach einer neuen Abfrage entfernt."
          @click="emit('remove', result.id)">
          Entfernen
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.row {
  display: grid; grid-template-columns: var(--photo) minmax(0, 1fr); gap: var(--s5);
  padding: var(--s4) var(--s5); border-bottom: 1px solid var(--rule); border-left: 3px solid transparent;
}
.row.on { background: var(--sel); border-left-color: var(--ink); }
.photo { position: relative; display: block; align-self: start; }
.photo :deep(.frame) { aspect-ratio: 3 / 2; }
.ended {
  position: absolute; left: 0; bottom: 0; padding: var(--s1) var(--s2);
  background: var(--bg); font-size: var(--t1); font-weight: 600;
}
.row.gone .photo :deep(img), .row.gone .photo :deep(svg) { opacity: var(--ended); filter: grayscale(1); }
.row.gone .amount, .row.gone .verdict { color: var(--ink-2); }
.car { min-width: 0; }
.head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s4); }
h3 { margin: 0; font: 700 var(--t4)/1.2 var(--serif); overflow-wrap: anywhere; }
h3 a { display: inline-block; padding: var(--s1) 0; text-decoration: none; }
h3 a:hover { text-decoration: underline; }
.mark { margin-right: var(--s1); font: 600 var(--t2) var(--sans); }
p { margin: 0; }
.amount { font: 700 var(--t5)/1 var(--serif); white-space: nowrap; }
.verdict { margin-top: var(--s1); font-size: var(--t2); }
.data, .where { display: flex; flex-wrap: wrap; gap: 0 var(--s4); }
.data { margin-top: var(--s1); font-size: var(--t2); color: var(--ink-2); }
.data i { font-style: normal; }
.data .lead { margin-right: var(--s1); }
.data .unit { margin-left: var(--s1); }
.data b { color: var(--ink); font-weight: 600; }
.where, .change { font-size: var(--t1); color: var(--ink-2); }
.change { color: var(--ink); }
.foot { display: flex; align-items: center; gap: var(--s4); margin-top: var(--s1); }
.strip { flex: 1; max-width: 20rem; }
.remove { margin-left: auto; font-size: var(--t1); color: var(--ink-2); }

@media (max-width: 30rem) {
  .row { display: block; padding: var(--s4); }
  .photo { margin-bottom: var(--s3); }
  .head { flex-direction: column-reverse; gap: var(--s1); }
  .strip { max-width: none; }
}
</style>
