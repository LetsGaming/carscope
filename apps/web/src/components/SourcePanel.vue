<script setup lang="ts">
import { computed } from "vue";
import { relativeTime } from "../lib/format";
import { sourceState, STATE_LABELS, type SourceState } from "../lib/sourceState";
import type { Source } from "../lib/types";

const props = defineProps<{ sources: Source[]; owner: boolean }>();
const emit = defineEmits<{ toggle: [id: string, enabled: boolean] }>();

const rows = computed(() => props.sources.map((source) => ({ source, state: sourceState(source) })));

const TONE: Readonly<Record<SourceState, string>> = {
  fresh: "under", empty: "dim", stale: "over", failed: "over", never: "dim", off: "dim",
};

function onToggle(id: string, event: Event): void {
  if (event.target instanceof HTMLInputElement) emit("toggle", id, event.target.checked);
}
</script>

<template>
  <section class="sources" aria-label="Quellen">
    <p class="dim">
      Abgefragte Portale. Die Länder bestimmt die Länderauswahl der Suche, nicht diese Liste.
    </p>
    <ul>
      <li v-for="{ source, state } in rows" :key="source.id">
        <component :is="owner ? 'label' : 'p'" class="name">
          <input v-if="owner" type="checkbox" :checked="source.enabled" @change="onToggle(source.id, $event)">
          <span>{{ source.label }} <span class="dim">{{ source.markets.join(" ") }}</span></span>
        </component>
        <p :class="['state', TONE[state]]">
          {{ STATE_LABELS[state] }}
          <template v-if="state === 'failed'">
            ({{ source.lastOkAt === null ? "noch nie erfolgreich" : `zuletzt erfolgreich ${relativeTime(source.lastOkAt)}` }})
          </template>
          <template v-else-if="source.enabled && source.finishedAt">({{ relativeTime(source.finishedAt) }})</template>
        </p>
        <p v-if="owner && state === 'failed' && source.note" class="dim note">{{ source.note }}</p>
      </li>
    </ul>
    <p v-if="sources.every((s) => !s.enabled)" class="over">
      Keine Quelle aktiv. Eine Suche findet nur, was schon gespeichert ist.
    </p>
  </section>
</template>

<style scoped>
.sources { padding: var(--s4) var(--s5); background: var(--sunk); font-size: var(--t1); }
p { margin: 0; max-width: 70ch; }
ul {
  list-style: none; margin: var(--s3) 0 0; padding: 0;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(16rem, 100%), 1fr)); gap: var(--s3) var(--s5);
}
.name { display: flex; align-items: center; gap: var(--s2); min-height: var(--target); font-size: var(--t2); }
label.name { cursor: pointer; }
input { accent-color: var(--signal); }
label ~ .state, label ~ .note { padding-left: var(--s5); }
</style>
