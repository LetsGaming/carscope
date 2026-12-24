<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { restoreFocus } from "../lib/useFocus";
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
/** Only a narrow screen hides the list behind the toggle. */
const open = ref(false);
const toggle = ref<HTMLButtonElement | null>(null);
const active = computed(() => props.searches.find((s) => s.id === props.activeId) ?? null);

const countOf = (s: SavedSearch): number | undefined =>
  s.id === props.activeId && props.currentCount !== null ? props.currentCount : s.activeCount;

async function pick(id: string): Promise<void> {
  emit("select", id);
  open.value = false;
  await nextTick();
  toggle.value?.focus();
}

async function openNaming(): Promise<void> {
  draft.value = props.savedName ?? "";
  naming.value = true;
  await nextTick();
  field.value?.focus();
  field.value?.select();
}

function closeNaming(): void {
  naming.value = false;
  void restoreFocus('[data-focus="naming"]');
}

function confirm(): void {
  if (draft.value.trim() === "") return;
  emit("save", draft.value.trim());
  closeNaming();
}

/** The undo line comes with a delete and goes with the undo or when its time is over. */
watch(() => props.deletedName, (name) => {
  void restoreFocus(...name !== null ? ['[data-focus="undo-search"]'] : [
    '.pick[aria-current="true"]', '[data-focus="searches"]', '[data-focus="naming"]',
  ]);
}, { flush: "post" });
</script>

<template>
  <nav class="searches" aria-labelledby="searches-title">
    <h2 id="searches-title" class="sr-only">Gespeicherte Suchen</h2>
    <button
      ref="toggle" type="button" class="link toggle" data-focus="searches" aria-controls="searches-body" :aria-expanded="open"
      @click="open = !open">
      <template v-if="active">Suche: {{ active.name }}<template v-if="countOf(active) !== undefined"> ({{ countOf(active) }})</template></template>
      <template v-else>Gespeicherte Suchen ({{ searches.length }})</template>
    </button>
    <div id="searches-body" class="body" :class="{ open }">
      <ul v-if="searches.length > 0">
        <li v-for="s in searches" :key="s.id" :class="{ on: s.id === activeId }">
          <button class="pick" :aria-current="s.id === activeId" @click="pick(s.id)">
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
          @keydown.enter.prevent="confirm()" @keydown.esc="closeNaming()">
        <button class="btn" :disabled="draft.trim() === ''" @click="confirm()">
          {{ owner ? "Sichern" : "Zur Prüfung senden" }}
        </button>
        <button class="link" @click="closeNaming()">Abbrechen</button>
      </span>
      <span v-else class="actions">
        <button class="link" data-focus="naming" @click="openNaming()">
          {{ !owner ? "Zur Prüfung senden" : savedName === null ? "Suche sichern" : "Umbenennen" }}
        </button>
        <template v-if="activeId !== null">
          <button class="link" @click="emit('create')">Neue Suche</button>
          <button v-if="owner" class="link" @click="emit('remove', activeId)">Löschen</button>
        </template>
      </span>
    </div>

    <p v-if="sent" class="sent" role="status">Gesendet. Die Suche erscheint nach der Freigabe.</p>

    <p v-if="deletedName !== null" class="undo" role="status">
      Suche „{{ deletedName }}“ gelöscht.
      <button class="link" data-focus="undo-search" @click="emit('undo')">Rückgängig</button>
    </p>
  </nav>
</template>

<style scoped>
/* The basis is the room the tabs need: with less left in the header row, the rail takes a row of its own. */
.searches { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--s5); flex: 1 1 28rem; min-width: 0; align-self: stretch; }
.toggle { display: none; }
.body { display: flex; align-items: center; gap: var(--s5); flex: 1; min-width: 0; align-self: stretch; }
ul { display: flex; flex: 1 1 0; flex-wrap: wrap; align-self: stretch; gap: 0 var(--s5); margin: 0; padding: 0; list-style: none; min-width: 0; }
/* Three or more searches get a row of their own, so none is cut off. */
.searches:has(li:nth-child(3)) { flex-basis: 100%; order: 4; }
li { display: flex; }
.pick {
  display: inline-flex; align-items: center; gap: var(--s2); max-width: 18rem; white-space: nowrap;
  border-bottom: 3px solid transparent; color: var(--ink-2);
}
.pick[aria-current="true"] { border-bottom-color: var(--ink); color: var(--ink); font-weight: 600; }
.name { overflow: hidden; text-overflow: ellipsis; }
.count { font-weight: 400; color: var(--ink-2); }
.actions { display: flex; align-items: center; gap: var(--s1) var(--s4); margin-left: auto; font-size: var(--t2); white-space: nowrap; }
.actions input { padding: var(--s1) var(--s2); border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); }
p { margin: 0; font-size: var(--t2); }
.sent, .undo { flex-basis: 100%; }
@media (max-width: 74.99rem) {
  .searches { flex-basis: 100%; order: 4; }
}
@media (max-width: 34rem) {
  .searches { flex: 1 1 60%; min-width: 0; }
  .toggle { display: inline-flex; max-width: 100%; overflow-wrap: anywhere; text-align: left; }
  .body { display: none; }
  .body.open { display: block; flex-basis: 100%; padding-bottom: var(--s2); }
  ul { display: block; }
  .pick { max-width: none; white-space: normal; text-align: left; border-bottom: 0; }
  .name { overflow: visible; overflow-wrap: anywhere; }
  .actions { margin: 0; flex-wrap: wrap; white-space: normal; }
}
</style>
