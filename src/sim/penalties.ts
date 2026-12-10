/** Seconds added to the clock (smashing things), and the rules for extras: buying them by accident, putting them back. */
export const PENALTY_TUNING = {
  /** Seconds added at checkout per floor item smashed with a cart. */
  broken: 3,
  /** Seconds you must keep touching something before it gives you an item you don't need. */
  extraGrace: 0.2,
  /** A display takes back an extra if it started the run holding at least this many of that item (and has room). */
} as const;
