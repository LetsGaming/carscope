<script setup lang="ts">
defineProps<{ apiKey: string | null }>();
const emit = defineEmits<{ "update:apiKey": [value: string | null] }>();
</script>

<template>
  <div class="field">
    <label for="api-key">API-Schlüssel</label>
    <input
      id="api-key" type="password" autocomplete="off" spellcheck="false"
      placeholder="nur nötig, wenn der Server Schlüssel verlangt"
      :value="apiKey ?? ''"
      @change="emit('update:apiKey', ($event.target as HTMLInputElement).value || null)">
    <button v-if="apiKey" type="button" class="clear" @click="emit('update:apiKey', null)">
      Entfernen
    </button>
    <p class="hint">
      Bleibt nur in diesem Browser (localStorage), wird nirgends sonst gespeichert.
    </p>
  </div>
</template>

<style scoped>
.field { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); padding: var(--s3) 0 0; }
label { font-size: var(--t1); color: var(--ink-2); }
input {
  flex: 1; min-width: 12rem; padding: var(--s1) var(--s2);
  border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); color: var(--ink);
  font-size: var(--t1);
}
.clear { font-size: var(--t1); color: var(--ink-2); padding: var(--s1) var(--s2); }
.clear:hover { color: var(--signal); }
.hint { flex-basis: 100%; margin: 0; font-size: var(--t1); color: var(--ink-2); }
</style>
