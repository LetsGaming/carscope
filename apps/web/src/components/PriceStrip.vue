<script setup lang="ts">
import { computed } from "vue";
import type { Comparison } from "@carscope/core";
import { eur } from "../lib/format";
import { position, type PriceScale } from "../lib/priceScale";

const props = defineProps<{ scale: PriceScale; comparison: Comparison; price: number; firstPrice: number }>();

const now = computed(() => position(props.scale, props.price));
const first = computed(() =>
  props.firstPrice === props.price ? null : position(props.scale, props.firstPrice));
const median = computed(() => position(props.scale, props.comparison.p50).percent);
const half = computed(() => {
  const from = position(props.scale, props.comparison.p25).percent;
  return { left: `${String(from)}%`, width: `${String(position(props.scale, props.comparison.p75).percent - from)}%` };
});

const label = computed(() => [
  `${eur(props.price)} bei einem Median von ${eur(props.comparison.p50)}`,
  first.value === null ? "" : `zuerst ${eur(props.firstPrice)}`,
].filter(Boolean).join(", "));
</script>

<template>
  <div class="strip" role="img" :aria-label="label">
    <span class="track" />
    <span class="half" :style="half" />
    <span class="median" :style="{ left: `${median}%` }" />
    <span v-if="first" class="first" :style="{ left: `${first.percent}%` }" />
    <span :class="['now', now.outside]" :style="{ left: `${now.percent}%` }" />
  </div>
</template>

<style scoped>
.strip { position: relative; height: 1.5rem; margin: 0 var(--s2); }
.strip span { position: absolute; top: 50%; transform: translate(-50%, -50%); }
.strip .track { left: 0; width: 100%; height: 1px; transform: none; background: var(--edge); }
.strip .half { height: .625rem; transform: translateY(-50%); background: var(--rule); }
.median { width: 2px; height: 1.125rem; background: var(--ink-2); }
.first { width: .625rem; height: .625rem; border: 2px solid var(--signal); border-radius: 50%; background: var(--bg); }
.now { width: .75rem; height: .75rem; border-radius: 50%; background: var(--signal); }
/* A price off the scale is an arrowhead at the edge, not a dot that claims a place. */
.now.above, .now.below { border-radius: 0; clip-path: polygon(0 0, 100% 50%, 0 100%); }
.now.below { clip-path: polygon(100% 0, 0 50%, 100% 100%); }
</style>
