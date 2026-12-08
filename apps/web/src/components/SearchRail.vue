<script setup lang="ts">
import type { SavedSearch } from "../lib/types";

import { nextTick, ref } from "vue";

const props = defineProps<{
  searches: SavedSearch[];
  activeId: string | null;
  /** The cars the open search holds now; fresher than the count that came with the list. */
  currentCount: number | null;
  savedName: string | null;
}>();
const emit = defineEmits<{ select: [id: string]; remove: [id: string]; create: []; save: [name: string] }>();

const naming = ref(false);
const draft = ref("");
const field = ref<HTMLInputElement | null>(null);

const countOf = (s: SavedSearch): number | undefined =>
  s.id === props.activeId && props.currentCount !== null ? props.currentCount : s.activeCount;

async function openNaming(): Promise<void> {
  draft.value = props.savedName ?? "";
  naming.value = true;
  await nextTick();
  field.value?.focus();
  field.value?.select();
}

function confirm(): void {
  if (draft.value.trim() === "") return;
  emit("save", draft.value.trim());
  naming.value = false;
}
</script>

<template>
  <aside class="rail">
    <h2>Gespeicherte Suchen</h2>
    <p v-if="searches.length === 0" class="none">
      Noch keine. Kriterien oben setzen und sichern.
    </p>
    <div class="list">
      <div v-for="s in searches" :key="s.id" class="item" :class="{ on: s.id === activeId }">
        <button class="pick" :aria-current="s.id === activeId" @click="emit('select', s.id)">
          <span class="nm">{{ s.name }}</span>
          <span v-if="countOf(s) !== undefined" class="mt">{{ countOf(s) }} aktuell</span>
        </button>
        <button class="del" :aria-label="`${s.name} löschen`" @click="emit('remove', s.id)">×</button>
      </div>
    </div>
    <div class="foot">
      <template v-if="naming">
        <input
          ref="field" v-model="draft" class="namefield" placeholder="Name der Suche"
          @keydown.enter.prevent="confirm()" @keydown.esc="naming = false">
        <span class="foot-actions">
          <button class="btn primary" :disabled="draft.trim() === ''" @click="confirm()">Sichern</button>
          <button class="btn" @click="naming = false">Abbrechen</button>
        </span>
      </template>
      <template v-else>
        <button class="btn" @click="openNaming()">
          {{ savedName === null ? "Aktuelle Suche sichern" : "Umbenennen" }}
        </button>
        <button v-if="savedName !== null" class="btn" @click="emit('create')">Neue Suche</button>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.rail { padding: var(--s4) 0 0; }
h2 { margin: 0 var(--s4) var(--s2); font-size: var(--t1); font-weight: 500; color: var(--ink-2); }
.none { margin: 0 var(--s4); font-size: var(--t1); color: var(--ink-2); }
.item { display: flex; align-items: stretch; border-left: 2px solid transparent; }
.item:hover { background: var(--bg); }
.item.on { background: var(--bg); border-left-color: var(--signal); }
.pick { flex: 1; text-align: left; padding: var(--s2) var(--s4); display: grid; gap: 0; }
.nm { font-size: var(--t2); }
.mt { font-size: var(--t1); color: var(--ink-2); }
.del { padding: 0 var(--s3); color: var(--ink-2); font-size: var(--t3); }
.del:hover { color: var(--signal); }
.foot { margin: var(--s3) var(--s4) var(--s3); display: grid; gap: var(--s2); }
.foot .btn { width: 100%; }
.foot-actions { display: flex; gap: var(--s2); }
.foot-actions .btn { flex: 1; }
.namefield {
  width: 100%; padding: var(--s2) var(--s2);
  border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg);
}

@media (max-width: 64rem) {
  .list { display: flex; overflow-x: auto; }
  .item { border-left: 0; border-bottom: 2px solid transparent; min-width: 11rem; }
  .item.on { border-left: 0; border-bottom-color: var(--signal); }
}
</style>
