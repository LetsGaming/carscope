<script setup lang="ts">
import { computed, ref } from "vue";
import { eur, monthLabel } from "../lib/format";
import { useWidth } from "../lib/useWidth";
import type { MonthlyPoint } from "../lib/types";

const props = defineProps<{
  series: MonthlyPoint[];
  /** A small chart beside the median: values at both ends in place of an axis, and the cars per month. */
  compact?: boolean;
}>();

const H = props.compact ? 124 : 260, L = props.compact ? 34 : 80, R = props.compact ? 34 : 22;
const T = props.compact ? 22 : 12, B = props.compact ? 40 : 30;
const MONTH_LABELS = 5;
const MONTH_LABEL_ROOM = 72;

const box = ref<HTMLElement | null>(null);
const width = useWidth(box, 320);

const bounds = computed(() => {
  const values = props.series.flatMap((p) => [p.p10, p.p90]);
  const lo = Math.min(...values, Infinity);
  const hi = Math.max(...values, -Infinity);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1 };
  const pad = Math.max((hi - lo) * 0.12, 500);
  return { lo: Math.max(0, lo - pad), hi: hi + pad };
});

const x = (i: number): number =>
  L + (props.series.length < 2 ? 0.5 : i / (props.series.length - 1)) * (width.value - L - R);
const y = (v: number): number =>
  T + (1 - (v - bounds.value.lo) / (bounds.value.hi - bounds.value.lo)) * (H - T - B);

/** Only the numeric percentile bands can bound a ribbon, so the key type says so. */
type Percentile = "p10" | "p25" | "p50" | "p75" | "p90";

const ribbon = (lo: Percentile, hi: Percentile): string =>
  [
    ...props.series.map((p, i) => `${x(i)},${y(p[hi])}`),
    ...props.series.map((p, i) => `${x(i)},${y(p[lo])}`).reverse(),
  ].join(" ");

const medianPath = computed(() =>
  props.series.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)} ${y(p.p50)}`).join(" "));

/** Every thin month is veiled and ringed rather than hidden, so a line built on
 *  three cars never reads as a trend. */
const thin = computed(() => {
  const half = (width.value - L - R) / Math.max(1, props.series.length - 1) / 2;
  return props.series.flatMap((p, i) => {
    if (p.reliable) return [];
    const from = Math.max(L, x(i) - half);
    return [{ month: p.month, from, width: Math.min(width.value - R, x(i) + half) - from, cx: x(i), cy: y(p.p50) }];
  });
});

const gridLines = computed(() => {
  const { lo, hi } = bounds.value;
  const step = Math.max(1000, Math.round((hi - lo) / 4 / 1000) * 1000);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v);
  return out;
});

const monthTicks = computed(() => {
  const room = Math.max(2, Math.floor((width.value - L - R) / MONTH_LABEL_ROOM));
  const count = Math.min(MONTH_LABELS, room, props.series.length);
  return Array.from({ length: count }, (_, k) => {
    const i = Math.round((k / Math.max(1, count - 1)) * (props.series.length - 1));
    const point = props.series[i];
    return point ? { at: x(i), label: monthLabel(point.month), n: point.n } : null;
  }).filter((t) => t !== null);
});

const last = computed(() => props.series[props.series.length - 1] ?? null);
</script>

<template>
  <div ref="box">
    <svg :width="width" :height="H" :viewBox="`0 0 ${width} ${H}`" role="img"
         :aria-label="`Angebotspreise über ${series.length} Monate, die Werte stehen in der Tabelle darunter`">
      <g v-for="v in gridLines" :key="v">
        <line :x1="L" :y1="y(v)" :x2="width - R" :y2="y(v)" stroke="var(--rule)" />
        <text v-if="!compact" :x="L - 8" :y="y(v) + 4" text-anchor="end">{{ eur(v) }}</text>
      </g>

      <polygon v-if="series.length > 1 && !compact" :points="ribbon('p10', 'p90')" fill="var(--ink-2)" opacity=".15" />
      <polygon v-if="series.length > 1 && !compact" :points="ribbon('p25', 'p75')" fill="var(--ink-2)" opacity=".35" />
      <path :d="medianPath" fill="none" stroke="var(--ink)" stroke-width="2.25" />

      <rect v-for="t in thin" :key="t.month" :x="t.from" :y="T" :width="t.width" :height="H - T - B"
            fill="var(--bg)" opacity=".7" />
      <circle v-if="last?.reliable" :cx="x(series.length - 1)" :cy="y(last.p50)" r="4.5" fill="var(--ink)" />
      <circle v-for="t in thin" :key="t.month" :cx="t.cx" :cy="t.cy" r="3.5" fill="var(--bg)" stroke="var(--ink)" />

      <circle v-for="(p, i) in series" :key="p.month" :cx="x(i)" :cy="y(p.p50)" r="8" fill="transparent">
        <title>{{ monthLabel(p.month) }}: Median {{ eur(p.p50) }}, {{ p.n }} Fahrzeuge</title>
      </circle>

      <text v-for="t in monthTicks" :key="t.label" :x="t.at" :y="compact ? H - 22 : H - 6" text-anchor="middle">{{ t.label }}</text>
      <template v-if="compact">
        <text v-for="t in monthTicks" :key="t.label" :x="t.at" :y="H - 6" text-anchor="middle">{{ t.n }} {{ t.n === 1 ? "Auto" : "Autos" }}</text>
        <text v-for="(p, i) in [series[0], last]" :key="i" class="value" :x="x(i === 0 ? 0 : series.length - 1)" :y="y(p?.p50 ?? 0) - 10" text-anchor="middle">
          {{ eur(p?.p50 ?? 0) }}
        </text>
      </template>
    </svg>

    <details class="values">
      <summary>Monatswerte als Tabelle</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Monat</th><th scope="col">Median</th><th scope="col">Mittlere Hälfte</th>
            <th scope="col">Streubereich</th><th scope="col">Fahrzeuge</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in series" :key="p.month">
            <td>{{ monthLabel(p.month) }}</td>
            <td>{{ eur(p.p50) }}</td>
            <td>{{ eur(p.p25) }} bis {{ eur(p.p75) }}</td>
            <td>{{ eur(p.p10) }} bis {{ eur(p.p90) }}</td>
            <td>{{ p.n }}<template v-if="!p.reliable">, dünn</template></td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<style scoped>
svg { display: block; max-width: 100%; }
text { font-size: var(--t1); fill: var(--ink-2); }
.value { fill: var(--ink); font-weight: 600; }
</style>
