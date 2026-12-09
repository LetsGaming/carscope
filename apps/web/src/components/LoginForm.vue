<script setup lang="ts">
import { onMounted, ref } from "vue";

defineProps<{ error: string | null; invalid: boolean }>();
const emit = defineEmits<{ login: [password: string] }>();

const password = ref("");
const field = ref<HTMLInputElement | null>(null);
onMounted(() => field.value?.focus());
</script>

<template>
  <form class="login" aria-label="Anmeldung" @submit.prevent="emit('login', password)">
    <label for="password">Passwort</label>
    <input
      id="password" ref="field" v-model="password" type="password"
      autocomplete="current-password" maxlength="200" required
      :aria-invalid="invalid" :aria-describedby="error ? 'password-error' : undefined">
    <button type="submit" class="btn">Anmelden</button>
    <p v-if="error" id="password-error" class="over" role="alert">{{ error }}</p>
  </form>
</template>

<style scoped>
.login { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); padding: var(--s3) var(--s5); background: var(--sunk); }
input {
  min-height: var(--target); min-width: 0; padding: var(--s1) var(--s2);
  border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg);
}
p { flex-basis: 100%; margin: 0; }
@media (max-width: 34rem) { .login { padding-left: var(--s4); padding-right: var(--s4); } }
</style>
