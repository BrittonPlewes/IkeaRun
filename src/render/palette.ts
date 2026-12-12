import type { ZonePalette } from '../level/schema';

/** The whole game draws from this limited palette. */
export const COLORS = {
  background: 0x2b2d42,
  wall: 0xf4efe6,
  wallTop: 0xffffff,
  arrow: 0xffffff,
  exit: 0x06d6a0,
  curtain: 0x9b5de5,
  curtainRod: 0x5c5470,
  curtainFold: 0x8a4fd6,
  playerBody: 0xef476f,
  playerHead: 0xffe0c2,
  playerFeet: 0x2b2d42,
  shadowTint: 0x6d6a8f,
  staffShirt: 0x22223b,
  staffVest: 0xff8c42,
  staffSkin: 0xf1c27d,
  alert: 0xd62246,
  cardboard: 0xd4a373,
  cardboardDark: 0xb98a5a,
  rackUpright: 0x3d5a80,
  rackBeam: 0xff8c42,
  pallet: 0xc8a27a,
  cartFrame: 0xb8c0cc,
  cartHandle: 0x3d5a80,
  cartWheel: 0x2b2d42,
  shard: 0xfdfcf8,
} as const;

export interface ZoneColors {
  floorA: number;
  floorB: number;
  shelf: number;
}

export const ZONE_COLORS: Record<ZonePalette, ZoneColors> = {
  warm: { floorA: 0xf6c9a0, floorB: 0xefbd92, shelf: 0xe07a5f },
  cool: { floorA: 0xbfcaf0, floorB: 0xb2bee8, shelf: 0x5b6abf },
  fresh: { floorA: 0xc4e6c2, floorB: 0xb6dcb4, shelf: 0x3d9a6a },
  sunny: { floorA: 0xfbe5a0, floorB: 0xf5da8c, shelf: 0xf4a259 },
  neutral: { floorA: 0xe6e1d8, floorB: 0xdcd6cb, shelf: 0x8d99ae },
  asphalt: { floorA: 0x7d8597, floorB: 0x7a8294, shelf: 0x3d4a66 },
};

/**
 * Showroom furniture picks from these, seeded by where it stands, so no two
 * room sets look alike. Still a limited palette: muted fabrics, a few woods,
 * a few cabinet paints.
 */
export const FURNITURE = {
  fabric: [0xe9c46a, 0x2a9d8f, 0xe76f51, 0x8ab17d, 0x3d5a80, 0xb5838d, 0x9b5de5, 0x264653, 0xf28482, 0x5e60ce, 0xf4a259, 0x8ecae6],
  wood: [0xe8d2a6, 0xc8a27a, 0x9c6b43, 0xfffaf2, 0x3a3a48],
  paint: [0xfffaf2, 0x8ab17d, 0x3d5a80, 0xf4a259, 0xa8dadc, 0x264653, 0xe76f51],
} as const;
