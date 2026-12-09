<script setup lang="ts">
import { computed } from "vue";
import { COMPARISON } from "@carscope/core";
import { eur } from "../lib/format";
import type { MarketReport } from "../lib/types";

const props = defineProps<{
  report: MarketReport;
  /** Names the portals whose data is old; null when none is. */
  warning: string | null;
}>();

const set = computed(() =>
  props.report.comparison.basis === COMPARISON.active
    ? `${String(props.report.comparison.n)} aktiven Angeboten dieser Suche`
    : `${String(props.report.comparison.n)} Fahrzeugen der letzten 12 Monate, weil weniger als 5 aktiv sind`);
</script>

<template>
  <p class="market">
    <template v-if="report.comparison.basis === COMPARISON.none">
      <span class="dim">Noch kein Median: weniger als 5 Fahrzeuge in den letzten 12 Monaten.</span>
    </template>
    <template v-else>
      <strong>Median {{ eur(report.comparison.p50) }}</strong>
      <span>mittlere Hälfte {{ eur(report.comparison.p25) }} bis {{ eur(report.comparison.p75) }}</span>
      <span class="dim">aus {{ set }}</span>
    </template>
    <span v-if="warning" class="over">{{ warning }}</span>
  </p>
</template>

<style scoped>
.market { margin: 0; display: flex; flex-wrap: wrap; gap: 0 var(--s4); align-items: baseline; }
strong { font-size: var(--t4); font-weight: 600; }
/* Running text on a narrow screen, so that what follows the line can share its last row. */
@media (max-width: 34rem) {
  .market { display: inline; margin-right: var(--s3); }
  strong { display: block; line-height: 1.3; }
  span { margin-right: var(--s2); }
}
</style>
