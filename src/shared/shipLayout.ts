import type { StationType } from './types.ts';

/**
 * Unified real-world meter-scale ship geometry & deck layout (31.0 m length x 8.6 m beam).
 * Local coordinates:
 *   -Z = Bow (Haluan / Forward)
 *   +Z = Stern (Buritan / Aft)
 *   -X = Port (Kiri)
 *   +X = Starboard (Kanan)
 *   +Y = Up (0.0 = Design Waterline)
 */

export const SHIP_LENGTH = 31.0;
export const SHIP_HALF_LENGTH = 15.5;
export const SHIP_MAX_BEAM = 8.6;
export const SHIP_HALF_BEAM = 4.3;

export const DECK_Y = {
  BILGE: -1.65,
  MAIN: 1.15,
  FORECASTLE: 2.05,
  QUARTER: 2.45,
  CROWS_NEST: 11.4,
} as const;

export const CREW_EYE_HEIGHT = 1.7; // Meters above local deck surface (per PDF p.3)
export const CREW_RADIUS = 0.36;

export interface LocalPoint3 {
  x: number;
  y: number;
  z: number;
}

export interface StationDefinition {
  id: StationType;
  label: string;
  position: LocalPoint3;
  standPosition: LocalPoint3;
  standYaw: number;
  radius: number;
}

/**
 * Returns the hull half-beam (in meters) at longitudinal position z (-15.5 .. +15.5).
 * Smoothly tapers toward the pointed bow (-15.5) and gently narrows at the stern transom (+15.5).
 */
export function getShipHalfBeam(z: number): number {
  if (z < -SHIP_HALF_LENGTH || z > SHIP_HALF_LENGTH) return 0;
  // Normalize t from 0 (bow) to 1 (stern)
  const t = (z + SHIP_HALF_LENGTH) / SHIP_LENGTH;
  if (t < 0.28) {
    // Bow taper
    const u = t / 0.28;
    return SHIP_HALF_BEAM * Math.pow(Math.sin((u * Math.PI) / 2), 0.78);
  }
  if (t > 0.78) {
    // Stern gentle taper to broad transom
    const u = (t - 0.78) / 0.22;
    return SHIP_HALF_BEAM * (1 - 0.22 * u * u);
  }
  return SHIP_HALF_BEAM;
}

/**
 * 12 buoyancy sample points (6 port, 6 starboard) distributed along the 31m hull.
 */
export const BUOYANCY_POINTS: LocalPoint3[] = [
  { x: -1.6, y: -0.6, z: -12.8 },
  { x: 1.6, y: -0.6, z: -12.8 },
  { x: -3.2, y: -0.6, z: -7.6 },
  { x: 3.2, y: -0.6, z: -7.6 },
  { x: -3.8, y: -0.6, z: -2.5 },
  { x: 3.8, y: -0.6, z: -2.5 },
  { x: -3.8, y: -0.6, z: 2.8 },
  { x: 3.8, y: -0.6, z: 2.8 },
  { x: -3.5, y: -0.6, z: 8.2 },
  { x: 3.5, y: -0.6, z: 8.2 },
  { x: -2.8, y: -0.6, z: 13.0 },
  { x: 2.8, y: -0.6, z: 13.0 },
];

export const SHIP_STATIONS: StationDefinition[] = [
  {
    id: 'helm',
    label: 'Kemudi Kapal',
    position: { x: 0, y: DECK_Y.QUARTER + 1.0, z: 11.7 },
    standPosition: { x: 0, y: DECK_Y.QUARTER, z: 12.33 },
    standYaw: 0, // facing bow (-Z)
    radius: 2.2,
  },
  {
    id: 'sail',
    label: 'Tali & Layar Utama',
    position: { x: 0, y: DECK_Y.MAIN + 1.0, z: -0.7 },
    standPosition: { x: 0, y: DECK_Y.MAIN, z: 0.25 },
    standYaw: 0,
    radius: 2.3,
  },
  {
    id: 'pump',
    label: 'Pompa Bilge',
    position: { x: 0, y: DECK_Y.MAIN + 0.9, z: 2.5 },
    standPosition: { x: 0, y: DECK_Y.MAIN, z: 3.3 },
    standYaw: 0,
    radius: 2.2,
  },
  {
    id: 'crows_nest',
    label: 'Tiang Pengamat',
    position: { x: 0.85, y: DECK_Y.MAIN + 1.1, z: -1.7 },
    standPosition: { x: 0, y: DECK_Y.CROWS_NEST, z: -1.3 },
    standYaw: 0,
    radius: 2.2,
  },
  // Port cannons (0..2)
  {
    id: 'cannon_0',
    label: 'Meriam Kiri Depan',
    position: { x: -3.25, y: DECK_Y.MAIN + 0.8, z: -5.4 },
    standPosition: { x: -2.25, y: DECK_Y.MAIN, z: -5.4 },
    standYaw: Math.PI / 2, // facing -X (port)
    radius: 2.1,
  },
  {
    id: 'cannon_1',
    label: 'Meriam Kiri Tengah',
    position: { x: -3.45, y: DECK_Y.MAIN + 0.8, z: -1.4 },
    standPosition: { x: -2.45, y: DECK_Y.MAIN, z: -1.4 },
    standYaw: Math.PI / 2,
    radius: 2.1,
  },
  {
    id: 'cannon_2',
    label: 'Meriam Kiri Belakang',
    position: { x: -3.4, y: DECK_Y.MAIN + 0.8, z: 2.6 },
    standPosition: { x: -2.4, y: DECK_Y.MAIN, z: 2.6 },
    standYaw: Math.PI / 2,
    radius: 2.1,
  },
  // Starboard cannons (3..5)
  {
    id: 'cannon_3',
    label: 'Meriam Kanan Depan',
    position: { x: 3.25, y: DECK_Y.MAIN + 0.8, z: -5.4 },
    standPosition: { x: 2.25, y: DECK_Y.MAIN, z: -5.4 },
    standYaw: -Math.PI / 2, // facing +X (starboard)
    radius: 2.1,
  },
  {
    id: 'cannon_4',
    label: 'Meriam Kanan Tengah',
    position: { x: 3.45, y: DECK_Y.MAIN + 0.8, z: -1.4 },
    standPosition: { x: 2.45, y: DECK_Y.MAIN, z: -1.4 },
    standYaw: -Math.PI / 2,
    radius: 2.1,
  },
  {
    id: 'cannon_5',
    label: 'Meriam Kanan Belakang',
    position: { x: 3.4, y: DECK_Y.MAIN + 0.8, z: 2.6 },
    standPosition: { x: 2.4, y: DECK_Y.MAIN, z: 2.6 },
    standYaw: -Math.PI / 2,
    radius: 2.1,
  },
];

export const PLANK_RACKS: LocalPoint3[] = [
  { x: 3.34, y: DECK_Y.MAIN, z: 5.5 }, // Main deck beside hatch
  { x: -2.77, y: DECK_Y.BILGE, z: 3.5 }, // Inside bilge
];

export const RESCUE_LADDERS: LocalPoint3[] = [
  { x: -4.1, y: DECK_Y.MAIN, z: 4.5 },
  { x: 4.1, y: DECK_Y.MAIN, z: 4.5 },
  { x: -3.8, y: DECK_Y.MAIN, z: -4.0 },
  { x: 3.8, y: DECK_Y.MAIN, z: -4.0 },
];

export const CREW_SPAWN_POINTS: LocalPoint3[] = [
  { x: -1.35, y: DECK_Y.QUARTER, z: 12.8 }, // Arun / Tama (stern port)
  { x: 1.35, y: DECK_Y.QUARTER, z: 12.8 }, // Banyu / Sura (stern starboard)
  { x: -1.5, y: DECK_Y.MAIN, z: 0.8 }, // Damar / Nala (midship port)
  { x: 1.5, y: DECK_Y.MAIN, z: 3.6 }, // Raka / Bima (midship starboard near pump/hatch)
];

export const STATION_MAP: Record<string, StationDefinition> = Object.fromEntries(
  SHIP_STATIONS.map((s) => [s.id, s])
);

/**
 * Resolves the walkable deck floor height and horizontal bounds for a crew member in local ship coordinates.
 * Handles smooth wide stairs between:
 *  - Main Deck (y=1.15) <-> Quarterdeck (y=2.45) via twin side stairs at z=7.0..9.2, |x|>1.35
 *  - Main Deck (y=1.15) <-> Forecastle (y=2.05) via wide center ramp at z=-10.2..-11.6
 *  - Main Deck (y=1.15) <-> Bilge (y=-1.65) via wide central hatchway & stairs at |x|<1.25, z=4.2..7.8
 */
export function resolveShipDeckSurface(
  x: number,
  y: number,
  z: number
): { floorY: number; inBilge: boolean; maxHalfX: number; minZ: number; maxZ: number } {
  const isBelowMainDeck = y < 0.35;

  // Central bilge companionway stairs: |x| <= 1.25, z from 4.4 (bottom in bilge) to 7.6 (top on main deck)
  const onBilgeStairs = Math.abs(x) <= 1.25 && z >= 4.2 && z <= 7.8;

  if (onBilgeStairs) {
    // At z = 4.2 -> DECK_Y.BILGE (-1.65), at z = 7.8 -> DECK_Y.MAIN (1.15)
    const t = Math.max(0, Math.min(1, (z - 4.2) / 3.6));
    const stairY = DECK_Y.BILGE + t * (DECK_Y.MAIN - DECK_Y.BILGE);
    // If player is close to stair slope or coming from bilge/hatch
    if (isBelowMainDeck || y < DECK_Y.MAIN + 0.5) {
      return {
        floorY: stairY,
        inBilge: stairY < 0.2,
        maxHalfX: 2.85,
        minZ: -8.6,
        maxZ: 8.1,
      };
    }
  }

  if (isBelowMainDeck) {
    // Inside Bilge hold (lambung bawah)
    const bilgeBeam = Math.max(1.2, getShipHalfBeam(z) - 1.15);
    return {
      floorY: DECK_Y.BILGE,
      inBilge: true,
      maxHalfX: bilgeBeam,
      minZ: -8.6,
      maxZ: 7.9,
    };
  }

  // Above water/main decks
  const hullBeam = Math.max(0.9, getShipHalfBeam(z) - 0.55);

  // Quarterdeck & twin wide side stairs (z = 7.2..9.2, |x| >= 1.2)
  if (z >= 9.2) {
    return {
      floorY: DECK_Y.QUARTER,
      inBilge: false,
      maxHalfX: hullBeam,
      minZ: -14.2,
      maxZ: 14.5,
    };
  }
  if (z >= 7.0 && z < 9.2 && Math.abs(x) >= 1.15) {
    const t = (z - 7.0) / 2.2;
    return {
      floorY: DECK_Y.MAIN + t * (DECK_Y.QUARTER - DECK_Y.MAIN),
      inBilge: false,
      maxHalfX: hullBeam,
      minZ: -14.2,
      maxZ: 14.5,
    };
  }

  // Forecastle & wide bow ramp (z = -10.0..-11.6)
  if (z <= -11.6) {
    return {
      floorY: DECK_Y.FORECASTLE,
      inBilge: false,
      maxHalfX: hullBeam,
      minZ: -14.2,
      maxZ: 14.5,
    };
  }
  if (z < -10.0 && z > -11.6) {
    const t = (-10.0 - z) / 1.6;
    return {
      floorY: DECK_Y.MAIN + t * (DECK_Y.FORECASTLE - DECK_Y.MAIN),
      inBilge: false,
      maxHalfX: hullBeam,
      minZ: -14.2,
      maxZ: 14.5,
    };
  }

  return {
    floorY: DECK_Y.MAIN,
    inBilge: false,
    maxHalfX: hullBeam,
    minZ: -14.2,
    maxZ: 14.5,
  };
}

/**
 * Transforms a ship-local point to world space using ship position + YXZ Euler (yaw, pitch, roll).
 */
export function localToWorld(
  ship: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number },
  lx: number,
  ly: number,
  lz: number
): { x: number; y: number; z: number } {
  const cp = Math.cos(ship.pitch);
  const sp = Math.sin(ship.pitch);
  const cy = Math.cos(ship.yaw);
  const sy = Math.sin(ship.yaw);
  const cr = Math.cos(ship.roll);
  const sr = Math.sin(ship.roll);

  // Apply Roll (Z), then Pitch (X), then Yaw (Y) — matches Three.js Euler order 'YXZ'
  const x1 = lx * cr - ly * sr;
  const y1 = lx * sr + ly * cr;
  const z1 = lz;

  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  const wx = x2 * cy + z2 * sy + ship.x;
  const wy = y2 + ship.y;
  const wz = -x2 * sy + z2 * cy + ship.z;
  return { x: wx, y: wy, z: wz };
}

/**
 * Transforms a world-space point into ship-local coordinates (inverse of YXZ).
 */
export function worldToLocal(
  ship: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number },
  wx: number,
  wy: number,
  wz: number
): { x: number; y: number; z: number } {
  const dx = wx - ship.x;
  const dy = wy - ship.y;
  const dz = wz - ship.z;

  const cy = Math.cos(-ship.yaw);
  const sy = Math.sin(-ship.yaw);
  const x1 = dx * cy + dz * sy;
  const y1 = dy;
  const z1 = -dx * sy + dz * cy;

  const cp = Math.cos(-ship.pitch);
  const sp = Math.sin(-ship.pitch);
  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  const cr = Math.cos(-ship.roll);
  const sr = Math.sin(-ship.roll);
  const lx = x2 * cr - y2 * sr;
  const ly = x2 * sr + y2 * cr;
  const lz = z2;

  return { x: lx, y: ly, z: lz };
}
