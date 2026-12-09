<script setup lang="ts">
import { computed } from "vue";
import { BODY, GEARBOX, LOW_MILEAGE_KM, SELLER } from "@carscope/core";
import PriceChart from "./PriceChart.vue";
import { bandLabel, historyGap } from "../lib/chartData";
import { eur, num, pct } from "../lib/format";
import type { MarketReport } from "../lib/types";

const props = defineProps<{ report: MarketReport }>();

/** Keyed by what the report emits; the mileage threshold is the server's, not a copy. */
const FACTOR_LABELS: Record<string, string> = {
  [BODY.coupe]: "Coupé statt Limousine",
  lowMileage: `Unter ${num(LOW_MILEAGE_KM)} km`,
  [SELLER.dealer]: "Händler statt privat",
  [GEARBOX.manual]: "Schaltung statt Automatik",
};

const gap = computed(() => historyGap(props.report.series));
const maxBand = computed(() => Math.max(1, ...props.report.bands.map((b) => b.count)));
</script>

<template>
  <div class="mkt">
    <p class="facts">
      <span v-if="report.timeOnMarket.medianDays !== null">
        Die Hälfte der Inserate endet nach {{ report.timeOnMarket.medianDays }} Tagen.
      </span>
      <span v-else>Wie lange Inserate stehen, ist noch nicht berechenbar.</span>
      <span v-if="report.timeOnMarket.total > 0" class="dim">{{ report.timeOnMarket.ended }} von {{ report.timeOnMarket.total }} sind beendet. Beendet heißt nicht verkauft.</span>
      <span v-if="report.changeYearPct !== null">
        Gegenüber dem Vorjahr {{ pct(report.changeYearPct) }}, auf Basis der Monatsmediane.
      </span>
    </p>

    <section class="panel">
      <header class="chart-head">
        <h2>Preisentwicklung</h2>
        <p v-if="!gap" class="legend">
          <span><i class="sw ink" />Median</span>
          <span><i class="sw mid" />mittlere Hälfte</span>
          <span><i class="sw soft" />Streubereich</span>
          <span><i class="sw ring" />dünner Monat</span>
        </p>
      </header>

      <p v-if="gap" class="faint">{{ gap }}</p>
      <template v-else>
        <PriceChart :series="report.series" />
        <p class="caveat">
          Beruht auf {{ report.observationCount }} Fahrzeugen, je Fahrzeug und Monat ein Preis. Monate mit weniger als fünf
          Fahrzeugen sind blass hinterlegt und mit einem Ring markiert, weil einzelne Ausreißer sie stark ziehen.
        </p>
      </template>
    </section>

    <div class="two">
      <section v-if="report.bands.length" class="panel">
        <h2>Was gerade angeboten wird</h2>
        <div v-for="b in report.bands" :key="bandLabel(b)" class="band">
          <span class="r">{{ bandLabel(b) }}</span>
          <span class="bar"><i :style="{ width: `${(b.count / maxBand) * 100}%` }" /></span>
          <span class="c">{{ b.count }}</span>
        </div>
      </section>

      <section class="panel">
        <h2>Was den Preis treibt</h2>
        <dl v-if="report.factors.length" class="kv">
          <template v-for="f in report.factors" :key="f.key">
            <dt>{{ FACTOR_LABELS[f.key] ?? f.key }}</dt>
            <dd :class="f.deltaEur < 0 ? 'under' : ''">{{ f.deltaEur > 0 ? "+" : "−" }}{{ eur(Math.abs(f.deltaEur)) }}</dd>
          </template>
        </dl>
        <p v-else class="faint">
          Noch zu wenige Fahrzeuge je Gruppe. Sobald beide Seiten eines Merkmals mindestens
          15 Fahrzeuge haben, erscheint der Median-Unterschied hier.
        </p>
        <p v-if="report.factors.length" class="caveat">
          Unbereinigte Median-Differenz zwischen den Gruppen. Hinweise, keine belastbaren Aufschläge.
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.mkt { padding: var(--s4) 0; display: grid; gap: var(--s5); }
.facts { margin: 0; display: flex; flex-wrap: wrap; gap: var(--s1) var(--s3); max-width: 90ch; }

.chart-head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--s4); flex-wrap: wrap; margin-bottom: var(--s4); }
.chart-head h2 { margin: 0; font-size: var(--t3); font-weight: 600; }
.legend { margin: 0; display: flex; gap: var(--s4); flex-wrap: wrap; font-size: var(--t1); color: var(--ink-2); }
.legend span { display: inline-flex; align-items: center; gap: var(--s2); }
.sw { width: 16px; height: 8px; border-radius: var(--r); }
.sw.ink { background: var(--ink); }
.sw.ring { width: 8px; border: 1px solid var(--ink); border-radius: 50%; }
.sw.mid { background: var(--ink-2); opacity: .55; }
.sw.soft { background: var(--ink-2); opacity: .25; }

.caveat { font-size: var(--t1); color: var(--ink-2); margin: var(--s3) 0 0; max-width: 62ch; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s5); }
.panel h2 { margin: 0 0 var(--s4); font-size: var(--t3); font-weight: 600; }
.band { display: grid; grid-template-columns: 7rem 1fr 1.75rem; gap: var(--s3); align-items: center; margin-bottom: var(--s2); font-size: var(--t2); }
.band .r { text-align: right; color: var(--ink-2); }
.band .bar { height: 15px; border-radius: var(--r); background: var(--sunk); }
.band .bar i { display: block; height: 100%; border-radius: var(--r); background: var(--ink-2); }
.band .c { color: var(--ink-2); font-size: var(--t1); }
.kv { display: grid; grid-template-columns: 1fr auto; gap: var(--s2) var(--s4); font-size: var(--t2); margin: 0; }
.kv dt { color: var(--ink-2); }
.kv dd { margin: 0; font-weight: 500; }

@media (max-width: 64rem) {
  .two { grid-template-columns: 1fr; }
}
</style>
