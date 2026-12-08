import { onMounted, onUnmounted, ref, type Ref } from "vue";

/** The width of an element in CSS pixels, so a chart can draw 1:1 and never scale its text. */
export function useWidth(element: Ref<HTMLElement | null>, fallback: number): Ref<number> {
  const width = ref(fallback);
  let observer: ResizeObserver | undefined;
  onMounted(() => {
    if (element.value === null) return;
    observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) width.value = entry.contentRect.width;
    });
    observer.observe(element.value);
  });
  onUnmounted(() => observer?.disconnect());
  return width;
}
