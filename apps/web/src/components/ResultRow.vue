<script setup lang="ts">
import { computed } from "vue";
import type { Comparison } from "@carscope/core";
import PhotoFrame from "./PhotoFrame.vue";
import PriceStrip from "./PriceStrip.vue";
import { eur, num, pct, registration, relativeTime, wattToPs } from "../lib/format";
import type { PriceScale } from "../lib/priceScale";
import type { ChangeMark } from "../lib/useLastVisit";
import type { Result } from "../lib/types";

const props = defineProps<{
  result: Result; comparison: Comparison | null; scale: PriceScale | null; owner: boolean; mark: ChangeMark | null;
  /** The saved search the list shows, so the car page compares with the same set. */
  searchId: string | null;
}>();
const emit = defineEmits<{ remove: [id: string] }>();

const title = computed(() =>
  [props.result.make, props.result.model, props.result.variant].filter(Boolean).join(" "));
const page = computed(() => ({
  path: `/fahrzeug/${props.result.id}`,
  query: props.searchId === null ? {} : { suche: props.searchId },
}));
const priceId = computed(() => `price-${props.result.id}`);
const placeId = computed(() => `place-${props.result.id}`);
const described = computed(() => `${priceId.value} ${placeId.value}`);
const change = computed(() => props.result.price - props.result.firstPrice);

const data = computed(() => [
  registration(props.result.firstRegistration),
  props.result.mileageKm === null ? "km nicht angegeben" : `${num(props.result.mileageKm)} km`,
  props.result.powerW === null ? null : `${String(wattToPs(props.result.powerW))} PS`,
  props.result.gearbox === null ? null : props.result.gearbox === "manual" ? "Schaltung" : "Automatik",
].filter((part): part is string => part !== null));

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
  <article :class="['row', { gone: result.delistedAt !== null, owned: owner }]" :data-car="result.id">
    <RouterLink :to="page" class="photo" tabindex="-1" aria-hidden="true">
      <PhotoFrame :src="result.thumbnail" :seed="result.id" />
    </RouterLink>

    <div class="car">
      <h3><span v-if="mark" class="mark">{{ mark }}</span> <RouterLink :to="page" :aria-describedby="described">{{ title }}</RouterLink></h3>
      <p class="data"><span v-for="d in data" :key="d">{{ d }}</span></p>
      <p :id="placeId" class="where">
        <span>{{ result.city ?? result.market }}</span>
        <span :class="{ over: result.delistedAt !== null }">{{ age }}</span>
        <span>{{ result.sources.join(" und ") }}</span>
      </p>
    </div>

    <div class="scale">
      <PriceStrip
        v-if="scale && comparison"
        :scale="scale" :comparison="comparison" :price="result.price" :first-price="result.firstPrice" />
    </div>

    <p class="price">
      <span :id="priceId" class="amount">{{ eur(result.price) }}</span>
      <span v-if="result.vsMedian !== null" class="deviation" :class="result.vsMedian < 0 ? 'under' : 'over'">
        {{ pct(result.vsMedian) }} zum Median
      </span>
      <span v-if="change !== 0" class="dim">
        {{ eur(Math.abs(change)) }} {{ change < 0 ? "gesenkt" : "erhöht" }}
      </span>
    </p>

    <button
      v-if="owner" type="button" class="link remove"
      :aria-label="`${title} entfernen`" :aria-describedby="described"
      title="Passt nicht? Aus der Liste entfernen. Bleibt auch nach einer neuen Abfrage entfernt."
      @click="emit('remove', result.id)">
      Entfernen
    </button>
  </article>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1.4fr) minmax(10rem, 1fr) 10rem;
  grid-template-areas: "photo car scale price";
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) 0;
  border-bottom: 1px solid var(--rule);
}
.row.owned {
  grid-template-columns: 7.5rem minmax(0, 1.4fr) minmax(10rem, 1fr) 10rem 5.5rem;
  grid-template-areas: "photo car scale price remove";
}
.photo { grid-area: photo; }
.car { grid-area: car; min-width: 0; }
.scale { grid-area: scale; }
.price { grid-area: price; }
.remove { grid-area: remove; justify-self: end; font-size: var(--t1); color: var(--ink-2); }
.row.gone .photo { opacity: .6; }

h3 { margin: 0; font-size: var(--t3); font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
h3 a { display: inline-block; padding: var(--s1) 0; text-decoration: none; }
h3 a:hover { text-decoration: underline; }
.mark { margin-right: var(--s1); font-size: var(--t2); color: var(--signal); }
p { margin: 0; }
.data, .where { display: flex; flex-wrap: wrap; gap: 0 var(--s3); font-family: var(--figures); }
.where { font-size: var(--t1); color: var(--ink-2); }
.price { display: grid; justify-items: end; font-family: var(--figures); font-size: var(--t1); }
.amount { font-size: var(--t4); font-weight: 600; line-height: 1.2; }
.deviation { font-size: var(--t2); }

@media (max-width: 64rem) {
  .row {
    grid-template-columns: 7.5rem minmax(0, 1fr) 9rem;
    grid-template-areas: "photo car price" "photo scale scale";
  }
  .row.owned {
    grid-template-columns: 7.5rem minmax(0, 1fr) 9rem;
    grid-template-areas: "photo car price" "photo scale remove";
  }
}
@media (max-width: 34rem) {
  .row, .row.owned {
    grid-template-columns: 6rem minmax(0, 1fr) auto;
    grid-template-areas: "photo price price" "title title title" "data data data" "where where where" "scale scale scale";
    gap: 0 var(--s3);
  }
  /* "Entfernen" shares the line of place and portal, so the car's lines join the row's grid. */
  .row.owned { grid-template-areas: "photo price price" "title title title" "data data data" "where where remove" "scale scale scale"; }
  .car { display: contents; }
  h3 { grid-area: title; margin-top: var(--s2); }
  .data { grid-area: data; }
  .where { grid-area: where; min-width: 0; align-self: center; }
  .scale { margin-top: var(--s2); }
  .remove { align-self: center; }
}
</style>
