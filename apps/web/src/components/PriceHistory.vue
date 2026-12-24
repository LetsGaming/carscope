<script setup lang="ts">
import { computed, ref } from "vue";
import { DAY_MS, PLACEHOLDER_PRICE_BELOW_EUR } from "@carscope/core";
import { date, eur } from "../lib/format";
import { useWidth } from "../lib/useWidth";
import { hasPriceLine } from "../lib/chartData";
import type { PriceSnapshot } from "../lib/api";

const props = defineProps<{ history: PriceSnapshot[]; portals: Readonly<Record<string, string>> }>();
const portal = (id: string): string => props.portals[id] ?? id;

const H = 210, L = 80, R = 10, T = 12, B = 28;
/** Portals differ by dash and by filled or open marker, not by colour. */
const DASHES = ["none", "7 4", "2 3", "9 3 2 3"];

const box = ref<HTMLElement | null>(null);
const width = useWidth(box, 320);

/** Placeholder rows count only for a car that has nothing else, as for its price. */
const points = computed(() => {
  const real = props.history.filter((p) => p.baseAmount >= PLACEHOLDER_PRICE_BELOW_EUR);
  return real.length > 0 ? real : props.history;
});

const drawn = computed(() => hasPriceLine(points.value));

const bounds = computed(() => {
  const values = points.value.map((p) => p.baseAmount);
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.25, 500);
  return { lo: Math.max(0, lo - pad), hi: hi + pad };
});

const span = computed(() => {
  const first = points.value[0], last = points.value.at(-1);
  if (!first || !last) return { from: 0, to: 1, first: "", last: "" };
  const from = Date.parse(first.observedAt), to = Date.parse(last.observedAt);
  return { from, to: to === from ? from + DAY_MS : to, first: first.observedAt, last: last.observedAt };
});

const x = (iso: string): number =>
  L + ((Date.parse(iso) - span.value.from) / (span.value.to - span.value.from)) * (width.value - L - R);
const y = (v: number): number =>
  T + (1 - (v - bounds.value.lo) / (bounds.value.hi - bounds.value.lo)) * (H - T - B);

/** One line per portal: two portals asking different amounts are not a price change. */
const lines = computed(() => [...new Set(points.value.map((p) => p.sourceId))].map((sourceId, index) => {
  const own = points.value.filter((p) => p.sourceId === sourceId);
  // Asking prices hold then step, so a step path is the truthful shape.
  const d = own.map((p, i) => {
    const before = own[i - 1];
    return before === undefined
      ? `M${x(p.observedAt)} ${y(p.baseAmount)}`
      : `L${x(p.observedAt)} ${y(before.baseAmount)} L${x(p.observedAt)} ${y(p.baseAmount)}`;
  }).join(" ");
  return { sourceId, own, d, dash: DASHES[index % DASHES.length], marker: index % 2 === 0 ? "var(--ink)" : "var(--bg)" };
}));

const gridLines = computed(() => {
  const { lo, hi } = bounds.value;
  const step = Math.max(500, Math.round((hi - lo) / 3 / 500) * 500);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v);
  return out;
});
</script>

<template>
  <div ref="box">
    <p v-if="points.length === 0" class="faint">Noch kein Preis erfasst.</p>
    <template v-else>
      <svg v-if="drawn" :width="width" :height="H" :viewBox="`0 0 ${width} ${H}`" role="img"
           aria-label="Preisverlauf dieses Fahrzeugs, die Werte stehen in der Tabelle darunter">
        <g v-for="v in gridLines" :key="v">
          <line :x1="L" :y1="y(v)" :x2="width - R" :y2="y(v)" stroke="var(--rule)" />
          <text :x="L - 8" :y="y(v) + 4" text-anchor="end">{{ eur(v) }}</text>
        </g>
        <g v-for="line in lines" :key="line.sourceId">
          <path :d="line.d" fill="none" stroke="var(--ink)" stroke-width="2" :stroke-dasharray="line.dash" />
          <circle v-for="p in line.own" :key="p.observedAt" :cx="x(p.observedAt)" :cy="y(p.baseAmount)"
                  r="4" :fill="line.marker" stroke="var(--ink)" stroke-width="2">
            <title>{{ date(p.observedAt) }}, {{ portal(p.sourceId) }}: {{ eur(p.baseAmount) }}</title>
          </circle>
        </g>
        <text :x="L" :y="H - 6">{{ date(span.first) }}</text>
        <text v-if="span.last !== span.first" :x="width - R" :y="H - 6" text-anchor="end">{{ date(span.last) }}</text>
      </svg>
      <p v-if="drawn && lines.length > 1" class="legend">
        <span v-for="line in lines" :key="line.sourceId">
          <svg width="28" height="10" viewBox="0 -1 28 10" aria-hidden="true">
            <line x1="0" y1="4" x2="28" y2="4" stroke="var(--ink)" stroke-width="2" :stroke-dasharray="line.dash" />
            <circle cx="14" cy="4" r="3" :fill="line.marker" stroke="var(--ink)" stroke-width="2" />
          </svg>
          {{ portal(line.sourceId) }}
        </span>
      </p>
      <details class="values" :open="!drawn">
        <summary>Preise als Tabelle</summary>
        <table>
          <thead><tr><th scope="col">Datum</th><th scope="col">Portal</th><th scope="col">Preis</th></tr></thead>
          <tbody>
            <tr v-for="p in points" :key="`${p.sourceId} ${p.observedAt}`">
              <td>{{ date(p.observedAt) }}</td><td>{{ portal(p.sourceId) }}</td><td>{{ eur(p.baseAmount) }}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </template>
  </div>
</template>

<style scoped>
svg { display: block; max-width: 100%; }
text { font-size: var(--t1); fill: var(--ink-2); }
.legend { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); margin: var(--s2) 0 0; font-size: var(--t1); color: var(--ink-2); }
.legend span { display: inline-flex; align-items: center; gap: var(--s2); }
</style>
