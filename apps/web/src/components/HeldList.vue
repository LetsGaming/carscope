<script setup lang="ts">
import { eur } from "../lib/format";
import type { Result } from "../lib/types";

defineProps<{ results: Result[] }>();
const emit = defineEmits<{ release: [id: string] }>();

const title = (r: Result): string => [r.make, r.model, r.variant].filter(Boolean).join(" ");

const REASON: Readonly<Record<string, string>> = {
  wanted: "Gesuch",
  placeholder_price: "Preis fehlt oder Platzhalter",
};
</script>

<template>
  <ul class="held">
    <li v-for="r in results" :key="r.id">
      <span class="reason">{{ REASON[r.heldReason ?? ""] ?? "zurückgehalten" }}</span>
      <a :href="r.url" target="_blank" rel="noopener">{{ title(r) }}</a>
      <span class="price">{{ eur(r.price) }}</span>
      <button
        type="button" :aria-label="`Freigeben: ${title(r)}, ${eur(r.price)}, ${r.city ?? r.market}`"
        @click="emit('release', r.id)">
        Freigeben
      </button>
    </li>
  </ul>
</template>

<style scoped>
.held { list-style: none; margin: 0; padding: var(--s2) 0; display: grid; gap: var(--s2); }
.held li { flex-wrap: wrap; display: flex; gap: var(--s3); align-items: baseline; font-size: var(--t2); color: var(--ink-2); }
.reason { font-size: var(--t1); border: 1px solid var(--edge); border-radius: var(--r); padding: 0 var(--s2); color: var(--ink-2); }
.price { margin-left: auto; color: var(--ink-2); }
.held a, .held button { display: inline-flex; align-items: center; min-height: var(--target); }
.held button { color: var(--signal); text-decoration: underline; }
</style>
