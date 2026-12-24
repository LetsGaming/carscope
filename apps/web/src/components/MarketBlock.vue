<script setup lang="ts">
import { computed } from "vue";
import { COMPARISON } from "@carscope/core";
import PriceChart from "./PriceChart.vue";
import PriceScale from "./PriceScale.vue";
import { historyGap } from "../lib/chartData";
import { eur, monthLabel } from "../lib/format";
import type { PriceScale as Scale } from "../lib/priceScale";
import type { MarketReport } from "../lib/types";
import { comparisonSet } from "../lib/verdict";

const props = defineProps<{
  report: MarketReport;
  scale: Scale | null;
  /** Names the portals whose data is old; null when none is. */
  warning: string | null;
}>();

const gap = computed(() => historyGap(props.report.series));
/** The change from the first to the last month in words, so the chart does not have to be read for it. */
const moved = computed(() => {
  // A month with too few cars says nothing about a trend.
  const sound = props.report.series.filter((p) => p.reliable);
  const first = sound[0], last = sound.at(-1);
  if (first === undefined || last === undefined || first === last) return null;
  const by = last.p50 - first.p50;
  return by === 0 ? "Seit dem ersten Monat unverändert." : `Seit ${monthLabel(first.month)} um ${eur(Math.abs(by))} ${by > 0 ? "gestiegen" : "gefallen"}.`;
});
</script>

<template>
  <div class="market">
    <div class="now">
      <p v-if="report.comparison.basis === COMPARISON.none || scale === null" class="dim">
        Noch kein Median: weniger als 5 Fahrzeuge in den letzten 12 Monaten.
      </p>
      <template v-else>
        <p class="median"><span class="dim">Median</span> <strong>{{ eur(report.comparison.p50) }}</strong></p>
        <PriceScale :scale="scale" :comparison="report.comparison" ends />
        <p class="legend"><i class="sw" />Mittlere Hälfte: {{ eur(report.comparison.p25) }} bis {{ eur(report.comparison.p75) }}</p>
        <p class="dim">Aus {{ comparisonSet(report.comparison, report.activeCount) }}.</p>
      </template>
      <p v-if="warning" class="over">{{ warning }}</p>
    </div>
    <div class="months">
      <h2>Monatsmedian der jeweils laufenden Angebote</h2>
      <p v-if="gap" class="dim">{{ gap }}</p>
      <template v-else>
        <PriceChart :series="report.series" compact />
        <p v-if="moved" class="dim moved">{{ moved }}</p>
      </template>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.market { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--s5); }
p { margin: 0; }
.median { display: flex; flex-direction: column; }
.median strong { font: 700 var(--t6)/1.1 var(--serif); }
.dim, .legend, .over { font-size: var(--t1); }
.legend { margin-top: var(--s5); }
.months { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s4); }
.months > :deep(div), h2 { flex-basis: 100%; }
.months :deep(.values) { margin-top: 0; }
.sw { display: inline-block; width: var(--s5); height: var(--s2); margin-right: var(--s2); border-radius: var(--r); background: var(--band); }
h2 { margin: 0 0 var(--s1); font: 400 var(--t1)/1.3 var(--sans); color: var(--ink-2); }
@media (max-width: 34rem) {
  .market { display: block; }
  .median { flex-direction: row; align-items: baseline; gap: var(--s2); }
  .median strong { font-size: var(--t5); }
  .months { margin-top: var(--s2); }
  /* A phone keeps the list near the top: the chart is in the market details there. */
  .months h2, .months > :deep(div), .moved { display: none; }
  .legend { margin-top: var(--s4); }
}
</style>
