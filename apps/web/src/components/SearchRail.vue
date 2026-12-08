<script setup lang="ts">
import { nextTick, ref } from "vue";
import type { SavedSearch } from "../lib/types";

const props = defineProps<{
  searches: SavedSearch[];
  activeId: string | null;
  /** The cars the open search holds now; fresher than the count that came with the list. */
  currentCount: number | null;
  savedName: string | null;
  /** Name of a search that was just deleted and can still be brought back. */
  deletedName: string | null;
  owner: boolean;
  /** The search on screen was just proposed for review. */
  sent: boolean;
}>();
const emit = defineEmits<{
  select: [id: string]; remove: [id: string]; create: []; save: [name: string]; undo: [];
}>();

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
  <nav class="searches" aria-labelledby="searches-title">
    <h2 id="searches-title" class="sr-only">Gespeicherte Suchen</h2>
    <ul v-if="searches.length > 0">
      <li v-for="s in searches" :key="s.id" :class="{ on: s.id === activeId }">
        <button class="pick" :aria-current="s.id === activeId" @click="emit('select', s.id)">
          <span class="name">{{ s.name }}</span>
          <span v-if="countOf(s) !== undefined" class="count">
            {{ countOf(s) }}<span class="sr-only"> aktuelle Angebote</span>
          </span>
        </button>
      </li>
    </ul>
    <p v-else class="dim">Noch keine gespeicherte Suche.</p>

    <span v-if="naming" class="actions">
      <input
        ref="field" v-model="draft" aria-label="Name der Suche" placeholder="Name der Suche" maxlength="80"
        @keydown.enter.prevent="confirm()" @keydown.esc="naming = false">
      <button class="btn" :disabled="draft.trim() === ''" @click="confirm()">
        {{ owner ? "Sichern" : "Zur Prüfung senden" }}
      </button>
      <button class="link" @click="naming = false">Abbrechen</button>
    </span>
    <span v-else class="actions">
      <button class="link" @click="openNaming()">
        {{ !owner ? "Zur Prüfung senden" : savedName === null ? "Suche sichern" : "Umbenennen" }}
      </button>
      <template v-if="activeId !== null">
        <button class="link" @click="emit('create')">Neue Suche</button>
        <button v-if="owner" class="link" @click="emit('remove', activeId)">Löschen</button>
      </template>
    </span>

    <p v-if="sent" class="sent" role="status">Gesendet. Die Suche erscheint nach der Freigabe.</p>

    <p v-if="deletedName !== null" class="undo" role="status">
      Suche „{{ deletedName }}“ gelöscht.
      <button class="link" @click="emit('undo')">Rückgängig</button>
    </p>
  </nav>
</template>

<style scoped>
.searches {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s5);
  padding: var(--s2) var(--s5); border-bottom: 1px solid var(--rule);
}
ul { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); list-style: none; margin: 0; padding: 0; min-width: 0; }
li { border-bottom: 2px solid transparent; min-width: 0; }
li.on { border-bottom-color: var(--signal); font-weight: 600; }
.pick { display: flex; gap: var(--s2); align-items: baseline; padding: var(--s1) 0; text-align: left; }
.count { color: var(--ink-2); font-weight: 400; }
.actions { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); align-items: center; margin-left: auto; }
.actions input { padding: var(--s1) var(--s2); border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); }
.sent, .undo { flex-basis: 100%; margin: 0; }
p { margin: 0; }
@media (max-width: 34rem) {
  .searches { padding-left: var(--s4); padding-right: var(--s4); }
  .actions { margin-left: 0; }
}
</style>
