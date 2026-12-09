let ready: Promise<void> = Promise.resolve();

/** Call before the list loads. The returned function says that its rows are on screen. */
export function listLoading(): () => void {
  let done = (): void => undefined;
  ready = new Promise((resolve) => { done = resolve; });
  return done;
}

/** A scroll position can only be restored once the page is tall enough for it. */
export const listReady = (): Promise<void> => ready;
