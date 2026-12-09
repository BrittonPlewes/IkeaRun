/** How a finished run is rated. */
export const SCORE_TUNING = {
  /** Two stars for finishing within this multiple of par; three for par or better; one for finishing at all. */
  twoStarPar: 1.25,
} as const;

export function starsFor(total: number, par: number): 1 | 2 | 3 {
  if (total <= par) return 3;
  if (total <= par * SCORE_TUNING.twoStarPar) return 2;
  return 1;
}
