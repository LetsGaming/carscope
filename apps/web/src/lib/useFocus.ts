import { nextTick } from "vue";

/**
 * For after an action that removed the control holding the focus: moves it to
 * the first target that accepts it. A focus that is still somewhere stays.
 */
export const restoreFocus = (...selectors: string[]): Promise<void> => focusFirst(selectors, false);

/** For a route change, where the router decides the scroll position. */
export const restoreFocusInPlace = (...selectors: string[]): Promise<void> => focusFirst(selectors, true);

/** For a new page of a list: the reader starts at its top again. */
export async function showStart(selector: string): Promise<void> {
  await nextTick();
  const target = document.querySelector<HTMLElement>(selector);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

async function focusFirst(selectors: readonly string[], preventScroll: boolean): Promise<void> {
  await nextTick();
  if (document.activeElement !== null && document.activeElement !== document.body) return;
  for (const selector of selectors) {
    const target = document.querySelector<HTMLElement>(selector);
    target?.focus({ preventScroll });
    if (target !== null && document.activeElement === target) return;
  }
}

/** The item that took the place of the one acted on, else the last one left. */
export const sameItem = (list: string, index: number): string[] => [
  `${list} li:nth-child(${String(index + 1)}) button`,
  `${list} li:last-child button`,
];
