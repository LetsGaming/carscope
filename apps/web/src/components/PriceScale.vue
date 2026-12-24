<script setup lang="ts">
import { computed } from "vue";
import type { Comparison } from "@carscope/core";
import { eur } from "../lib/format";
import { position, type PriceScale } from "../lib/priceScale";

const props = defineProps<{
  scale: PriceScale; comparison: Comparison;
  /** Without a price the scale shows the market alone. */
  price?: number | null;
  tone?: "under" | "over" | null;
  ended?: boolean;
  /** Prints the bounds and the median under the track. */
  ends?: boolean;
}>();

const HUNDRED = 100;
/** Left of this the median label would run out of the track, so it stands after the tick. */
const LABEL_AFTER_BELOW = 38;

const now = computed(() => (props.price === undefined || props.price === null ? null : position(props.scale, props.price)));
const median = computed(() => position(props.scale, props.comparison.p50).percent);
const half = computed(() => {
  const from = position(props.scale, props.comparison.p25).percent;
  return { left: `${String(from)}%`, width: `${String(position(props.scale, props.comparison.p75).percent - from)}%` };
});
/** The cheapest and the dearest car of the set, or the edge of the scale where an outlier lies beyond it. */
const bounds = computed(() => {
  const edge = (v: number): number => Math.round(v / HUNDRED) * HUNDRED;
  const { min, max } = props.comparison;
  return {
    from: min < props.scale.from ? `unter ${eur(edge(props.scale.from))}` : eur(min),
    to: max > props.scale.to ? `über ${eur(edge(props.scale.to))}` : eur(max),
  };
});

const label = computed(() => [
  props.price === undefined || props.price === null ? null : eur(props.price),
  `Median ${eur(props.comparison.p50)}`,
  `mittlere Hälfte ${eur(props.comparison.p25)} bis ${eur(props.comparison.p75)}`,
].filter((part) => part !== null).join(", "));
</script>

<template>
  <div class="scale" role="img" :aria-label="label">
    <div class="track">
      <span class="half" :style="half" />
      <span class="median" :style="{ left: `${median}%` }" />
      <span v-if="now" :class="['now', now.outside, tone, { ended }]" :style="{ left: `${now.percent}%` }" />
    </div>
    <p v-if="ends" class="ends" aria-hidden="true">
      <span>{{ bounds.from }}</span>
      <span :class="['m', { after: median < LABEL_AFTER_BELOW }]" :style="{ left: `${median}%` }">Median {{ eur(comparison.p50) }}</span>
      <span>{{ bounds.to }}</span>
    </p>
  </div>
</template>

<style scoped>
.scale { padding-top: var(--s2); }
.track { position: relative; height: var(--s2); border: 1px solid var(--rule); border-radius: var(--s1); background: var(--sunk); }
.track span { position: absolute; }
.half { top: 0; bottom: 0; background: var(--band); }
.median { top: calc(var(--s1) * -1); bottom: calc(var(--s1) * -1); width: 2px; transform: translateX(-50%); background: var(--ink); }
.scale:has(.ends) .median { bottom: calc(var(--s4) * -1); }
.now {
  top: 50%; width: var(--s4); height: var(--s4); border: 3px solid var(--bg); border-radius: 50%;
  transform: translate(-50%, -50%); background: var(--ink); outline: 2px solid var(--ink); outline-offset: 0;
}
.now.under { background: var(--under); outline-color: var(--under); }
.now.over { background: var(--over); outline-color: var(--over); }
.now.ended { background: var(--bg); outline-color: var(--ink-2); }
/* A price off the scale is an arrowhead at the edge, not a dot that claims a place. */
.now.above, .now.below { border: 0; outline: 0; border-radius: 0; clip-path: polygon(0 0, 100% 50%, 0 100%); }
.now.below { clip-path: polygon(100% 0, 0 50%, 100% 100%); }
.ends {
  position: relative; display: flex; justify-content: space-between; margin: var(--s1) 0 0;
  font-size: var(--t1); color: var(--ink-2); white-space: nowrap;
}
.m { position: absolute; transform: translateX(-100%); padding-right: var(--s2); color: var(--ink); }
.m.after { transform: none; padding: 0 0 0 var(--s2); }
</style>
