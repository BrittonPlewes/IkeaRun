/** Seconds added to the clock, and the rules that decide them. */
export const PENALTY_TUNING = {
  /** Seconds added at checkout per item in the basket that wasn't on the list. */
  extra: 2,
  /** Seconds added at checkout per floor item smashed with a cart. */
  broken: 3,
  /** Seconds you must keep touching something before it gives you an item you don't need. */
  extraGrace: 0.2,
  /** A display takes back an extra only if it started the run holding at least this many of that item. */
  returnMinStock: 2,
} as const;
