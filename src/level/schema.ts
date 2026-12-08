/** Raw level file format (JSON). See levels/*.json. */

import type { DisguiseLook } from './props';

export type ZonePalette = 'warm' | 'cool' | 'fresh' | 'sunny' | 'neutral';

export interface ZoneDef {
  name: string;
  palette: ZonePalette;
  /** How secret passages and decoys in this zone are dressed. Default: curtain. */
  disguise?: DisguiseLook;
}

export type LevelObject =
  /**
   * A stocked display on a shelving tile "=". display: pedestal | shelf | bin | floor;
   * defaults by item size (large → floor, medium → pedestal, small → bin).
   */
  | { type: 'shelf'; x: number; y: number; stock: string[]; display?: string }
  | { type: 'npcGroup'; x: number; y: number; count: number; speed?: number; kinds?: ('child' | 'adult' | 'elder')[] }
  /** Fragile floor decoration; tucks itself against an adjacent wall or shelf. kind: vase | lamp | plates | tower. */
  | { type: 'breakable'; x: number; y: number; kind: string }
  /**
   * Room furniture covering w×h tiles from (x, y). Solid kinds go on shelving tiles "=",
   * flat ones (rugs) on floor. facing: the side that faces the aisle (default s).
   */
  | { type: 'prop'; x: number; y: number; kind: string; w?: number; h?: number; facing?: string }
  /** Override the zone's disguise for one secret "s" or decoy "d" tile. */
  | { type: 'disguise'; x: number; y: number; look: string };

export interface LevelData {
  id: string;
  name: string;
  /** Structure layer, one character per tile. See TILE_LEGEND. */
  tiles: string[];
  /** Zone layer, same size as tiles. Each character is a key in zoneDefs. */
  zones: string[];
  zoneDefs: Record<string, ZoneDef>;
  objects: LevelObject[];
  shoppingList: string[];
  /** Seconds. */
  parTime: number;
}

/**
 *   #  wall          .  floor         =  shelving / furniture (solid)
 *   >  <  ^  v       one-way floor arrow (walkable)
 *   s  secret passage (walkable, disguised)
 *   d  decoy: looks exactly like a secret passage, but solid
 *   P  player spawn  E  exit
 */
export const TILE_LEGEND = '#.=><^vsdPE';
export const PALETTES: readonly ZonePalette[] = ['warm', 'cool', 'fresh', 'sunny', 'neutral'];
export const OBJECT_TYPES: readonly LevelObject['type'][] = ['shelf', 'npcGroup', 'breakable', 'prop', 'disguise'];
