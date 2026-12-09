import { nextTick } from "vue";
import { createRouter, createWebHistory, START_LOCATION } from "vue-router";
import { restoreFocusInPlace } from "./lib/useFocus";
import { listReady } from "./lib/listReady";
import WorkspaceView from "./views/WorkspaceView.vue";
import VehicleView from "./views/VehicleView.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "workspace", component: WorkspaceView },
    { path: "/fahrzeug/:id", name: "vehicle", component: VehicleView },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  scrollBehavior(to, from, saved) {
    // The list writes its state into the address; that moves nothing.
    if (to.path === from.path) return false;
    if (saved === null) return { top: 0 };
    return to.name === "workspace" ? listReady().then(() => saved) : saved;
  },
});

/** The car page replaces this with the car once it has loaded. */
router.afterEach((to) => {
  document.title = to.name === "vehicle" ? "Fahrzeug | Fahrzeugmarkt" : "Angebote | Fahrzeugmarkt";
});

// Not on the first load, where the first Tab belongs to the skip link.
router.afterEach(async (to, from) => {
  if (from === START_LOCATION || to.path === from.path) return;
  // Only a step back restores the scroll position, so only then is the car's row where the reader is.
  const wentBack = from.name === "vehicle" && to.name === "workspace" && window.history.state?.forward === from.fullPath;
  if (!wentBack) {
    await restoreFocusInPlace("h1");
    return;
  }
  // The list registers its loading while it is set up, which is after this hook.
  await nextTick();
  await listReady();
  await restoreFocusInPlace(`[data-car="${CSS.escape(String(from.params["id"]))}"] h3 a`, "h1");
});
