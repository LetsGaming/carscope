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
router.afterEach((to, from) => {
  if (from !== START_LOCATION && to.path !== from.path) void restoreFocusInPlace("h1");
});
