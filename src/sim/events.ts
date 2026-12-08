import type { BreakableKind } from './breakables';

/**
 * Things that happened during a sim step. Rendering, UI and audio react to
 * these; they never write back into sim state.
 */
export type SimEvent =
  | { type: 'zoneEntered'; zoneId: string }
  | { type: 'runStarted' }
  | { type: 'itemPicked'; itemId: string; shelf: number; onList: boolean }
  /** An extra put back on a display that keeps several of them. */
  | { type: 'itemReturned'; itemId: string; shelf: number }
  | { type: 'checkoutBlocked'; missing: string[] }
  /** seconds: raw clock; penalty: seconds added for breakages and extras; total: what counts against par. */
  | { type: 'runFinished'; seconds: number; penalty: number; total: number }
  /** Something fragile shattered (always the player's fault). */
  | { type: 'broke'; index: number; kind: BreakableKind; x: number; y: number; penalty: number }
  /** The player hit a shopper hard. Position is the shopper's. */
  | { type: 'bump'; strength: number; x: number; y: number }
  /** The player pushed into a disguise that turned out to be just furniture. */
  | { type: 'thud'; col: number; row: number }
  /** The player bumped a child; their group is crowding around. */
  | { type: 'swarm'; group: number };
