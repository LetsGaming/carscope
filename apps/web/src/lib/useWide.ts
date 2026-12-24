import { onMounted, onUnmounted, ref, type Ref } from "vue";

/** Width from which the list has a pane beside it. Matches the breakpoint in the styles. */
const PANE_FROM = "(min-width: 75rem)";

export function useWide(): Ref<boolean> {
  const query = window.matchMedia(PANE_FROM);
  const wide = ref(query.matches);
  const update = (): void => { wide.value = query.matches; };
  onMounted(() => query.addEventListener("change", update));
  onUnmounted(() => query.removeEventListener("change", update));
  return wide;
}
