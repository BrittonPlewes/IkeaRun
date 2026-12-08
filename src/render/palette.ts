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
  breakables: {
    vase: 0x118ab2,
    vaseRim: 0x073b4c,
    lampBase: 0x2b2d42,
    lampShade: 0xffd166,
    plate: 0xfdfcf8,
    plateRim: 0x8ecae6,
    glassA: 0xa8dadc,
    glassB: 0xef476f,
  },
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
};
