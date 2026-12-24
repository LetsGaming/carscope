let ready: Promise<void> = Promise.resolve();

/** Call before the list loads. The returned function says that its rows are on screen. */
export function listLoading(): () => void {
  let done = (): void => undefined;
  ready = new Promise((resolve) => { done = resolve; });
  return done;
}

/** A scroll position can only be restored once the page is tall enough for it. */
export const listReady = (): Promise<void> => ready;

let keptTop = 0;
/** Where the list column stood when a car page was opened from it. */
export const keepListTop = (top: number): void => { keptTop = top; };
export const listTop = (): number => keptTop;
