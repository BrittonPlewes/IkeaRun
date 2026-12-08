/** Multiset helpers for the shopping list vs. what's in the basket. */

const counts = (ids: readonly string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
};

/** List entries not yet covered by the basket (with repeats). */
export function missingItems(list: readonly string[], basket: readonly string[]): string[] {
  const have = counts(basket);
  const out: string[] = [];
  for (const id of list) {
    const n = have.get(id) ?? 0;
    if (n > 0) have.set(id, n - 1);
    else out.push(id);
  }
  return out;
}

/** Basket entries beyond what the list asked for (with repeats). */
export const extraItems = (list: readonly string[], basket: readonly string[]): string[] => missingItems(basket, list);

export function isStillNeeded(list: readonly string[], basket: readonly string[], id: string): boolean {
  return missingItems(list, basket).includes(id);
}
