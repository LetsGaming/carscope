<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import VehicleBody from "../components/VehicleBody.vue";

const route = useRoute();
const router = useRouter();
/** The list this page was opened from. Going back to it keeps its place. */
const from: unknown = window.history.state?.back;
const list = typeof from === "string" && router.resolve(from).name === "workspace" ? from : null;

function toList(event: MouseEvent): void {
  // A modified click opens a new tab.
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (list === null) void router.push("/");
  else router.back();
}
const search = route.query["suche"];
</script>

<template>
  <div>
    <header class="app">
      <a href="/" class="name">Fahrzeugmarkt</a>
      <a :href="list ?? '/'" class="link" @click="toList">Alle Angebote</a>
    </header>

    <main id="inhalt" tabindex="-1" class="detail">
      <VehicleBody :id="String(route.params['id'])" :search-id="typeof search === 'string' && search !== '' ? search : null" full />
    </main>
  </div>
</template>

<style scoped>
.app { display: flex; align-items: baseline; gap: var(--s5); padding: var(--s3) var(--s6); border-bottom: 1px solid var(--ink); }
.name { font: 700 var(--t4)/1.2 var(--serif); text-decoration: none; }
.detail { max-width: 80rem; margin: 0 auto; padding: var(--s5) var(--s6) var(--s7); }
@media (max-width: 34rem) {
  .app, .detail { padding-left: var(--s4); padding-right: var(--s4); }
}
</style>
