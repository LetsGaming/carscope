<script setup lang="ts">
import { criteriaSummary } from "../lib/criteriaSummary";
import type { SavedSearch } from "../lib/types";

defineProps<{ submissions: SavedSearch[]; error: string | null; busy: boolean }>();
const emit = defineEmits<{ accept: [id: string]; reject: [id: string] }>();

const describe = ({ criteria }: SavedSearch): string => {
  const words = [criteria.make, criteria.model, criteria.text].filter(Boolean).join(" ");
  return [words, criteriaSummary(criteria)].filter(Boolean).join(", ");
};
</script>

<template>
  <section class="queue" aria-label="Zur Prüfung">
    <p v-if="error" class="over" role="alert">{{ error }}</p>
    <p v-if="submissions.length === 0 && !error" class="dim">Keine Vorschläge offen.</p>
    <ul v-if="submissions.length > 0">
      <li v-for="s in submissions" :key="s.id">
        <span class="what"><strong>{{ s.name }}</strong> <span class="dim">{{ describe(s) }}</span></span>
        <button type="button" class="btn" :aria-disabled="busy" :aria-label="`${s.name} annehmen`" @click="emit('accept', s.id)">Annehmen</button>
        <button type="button" class="btn" :aria-disabled="busy" :aria-label="`${s.name} ablehnen`" @click="emit('reject', s.id)">Ablehnen</button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.queue { padding: var(--s3) var(--s5); background: var(--sunk); }
p { margin: 0; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s3); max-width: 60rem; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); }
.what { flex: 1 1 16rem; min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 34rem) { .queue { padding-left: var(--s4); padding-right: var(--s4); } }
</style>
