/** Personal bests per store, kept in the browser. */

const key = (levelId: string) => `ikearun.best.${levelId}`;

export function loadBest(levelId: string): number | undefined {
  try {
    const v = Number(localStorage.getItem(key(levelId)));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Saves `total` if it beats the stored best. Returns the previous best and whether this is a new record. */
export function recordRun(levelId: string, total: number): { previous: number | undefined; isNew: boolean } {
  const previous = loadBest(levelId);
  const isNew = previous === undefined || total < previous;
  if (isNew) {
    try {
      localStorage.setItem(key(levelId), total.toFixed(2));
    } catch {
      /* private mode: just don't remember */
    }
  }
  return { previous, isNew };
}
