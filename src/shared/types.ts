export type TeamId = 'A' | 'B';
export type ShipId = 'shipA' | 'shipB';
export type CrewLocation = ShipId | 'sea';
export type RoomMode = 'match' | 'practice';
export type MatchPhase = 'lobby' | 'playing' | 'ended';
export type WeatherMode = 'dynamic' | 'clear' | 'overcast' | 'storm';
export type ShipSinkState = 'floating' | 'warning' | 'critical' | 'sinking' | 'sunk';

export type StationType =
  | 'none'
  | 'helm'
  | 'sail'
  | 'pump'
  | 'cannon_0'
  | 'cannon_1'
  | 'cannon_2'
  | 'cannon_3'
  | 'cannon_4'
  | 'cannon_5'
  | 'crows_nest';

export type DirectorCameraMode =
  | 'tactical'
  | 'shipA'
  | 'shipB'
  | 'crewPOV'
  | 'bilgeCutaway' | 'follow' | 'overhead' | 'free' | 'hold';

export interface CrewArchetype {
  slotIndex: number; // 0..3
  name: string;
  roleTitle: string;
  hatStyle: 'beanie' | 'bandana' | 'tricorne' | 'cap';
  skinTone: string;
  beardStyle: 'none' | 'stubble' | 'full' | 'mustache';
  vestTone: string;
  heightScale: number;
}

export const TEAM_A_ARCHETYPES: CrewArchetype[] = [
  {
    slotIndex: 0,
    name: 'Arun',
    roleTitle: 'Juru Mudi',
    hatStyle: 'beanie',
    skinTone: '#d49d76',
    beardStyle: 'stubble',
    vestTone: '#5a3825',
    heightScale: 1.0,
  },
  {
    slotIndex: 1,
    name: 'Banyu',
    roleTitle: 'Awak Layar',
    hatStyle: 'bandana',
    skinTone: '#c38862',
    beardStyle: 'none',
    vestTone: '#49362c',
    heightScale: 0.97,
  },
  {
    slotIndex: 2,
    name: 'Damar',
    roleTitle: 'Penembak Meriam',
    hatStyle: 'tricorne',
    skinTone: '#dfb08c',
    beardStyle: 'full',
    vestTone: '#3c2c24',
    heightScale: 1.03,
  },
  {
    slotIndex: 3,
    name: 'Raka',
    roleTitle: 'Tukang Lambung',
    hatStyle: 'cap',
    skinTone: '#b87a54',
    beardStyle: 'mustache',
    vestTone: '#61422c',
    heightScale: 0.99,
  },
];

export const TEAM_B_ARCHETYPES: CrewArchetype[] = [
  {
    slotIndex: 0,
    name: 'Tama',
    roleTitle: 'Juru Mudi',
    hatStyle: 'beanie',
    skinTone: '#d9a47e',
    beardStyle: 'full',
    vestTone: '#2f3d4d',
    heightScale: 1.01,
  },
  {
    slotIndex: 1,
    name: 'Sura',
    roleTitle: 'Awak Layar',
    hatStyle: 'bandana',
    skinTone: '#bf855d',
    beardStyle: 'stubble',
    vestTone: '#253342',
    heightScale: 0.98,
  },
  {
    slotIndex: 2,
    name: 'Nala',
    roleTitle: 'Penembak Meriam',
    hatStyle: 'tricorne',
    skinTone: '#cfa07b',
    beardStyle: 'none',
    vestTone: '#384654',
    heightScale: 0.96,
  },
  {
    slotIndex: 3,
    name: 'Bima',
    roleTitle: 'Tukang Lambung',
    hatStyle: 'cap',
    skinTone: '#ad724e',
    beardStyle: 'mustache',
    vestTone: '#2d3740',
    heightScale: 1.03,
  },
];

export interface LeakPoint {
  id: string;
  localX: number;
  localY: number;
  localZ: number;
  side: 'port' | 'starboard' | 'bow';
  severity: number; // 0.5 .. 1.6
  repairProgress: number; // 0 .. 1
  repaired: boolean;
}

export interface CannonState {
  index: number; // 0..5 (0..2 port, 3..5 starboard)
  side: 'port' | 'starboard';
  aimYaw: number; // -0.45 .. 0.45 rad relative to broadside normal
  aimPitch: number; // -0.08 .. 0.32 rad
  cooldown: number; // seconds remaining
  occupantId: string | null;
}

export interface ShipState {
  id: ShipId;
  team: TeamId;
  name: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  yawRate: number;
  speedKnots: number;
  rudderAngle: number; // -1 .. 1
  wheelSpin: number; // cumulative wheel radians
  sailHeight: number; // 0 .. 1
  sailAngle: number; // -1 .. 1
  pumpPhase: number; // radians for animated pump lever
  bilgeWater: number; // 0 .. 75 tons
  bilgeWaterLevelY: number; // local Y inside bilge (-1.65 .. +0.35)
  sinkState: ShipSinkState;
  sinkProgress: number; // 0 .. 1 after buoyancy collapse
  leaks: LeakPoint[];
  cannons: CannonState[];
  plankStock: number;
  stores: ReturnType<typeof import('./boarding.ts').supplies>;
  helmOccupantId: string | null;
  sailOccupantId: string | null;
  pumpOccupantId: string | null;
  crowsNestOccupantId: string | null;
}

export interface CrewState extends ReturnType<typeof import('./boarding.ts').freshCrew> {
  id: string;
  team: TeamId;
  slotIndex: number; // 0..3
  name: string;

  playerName: string | null;
  location: CrewLocation;
  x: number; // local ship X if on ship, world X if in sea
  y: number; // local ship Y if on ship, world Y if in sea
  z: number; // local ship Z if on ship, world Z if in sea
  vx: number;
  vy: number;
  vz: number;
  yaw: number; // local ship yaw if on ship, world yaw if in sea
  pitch: number; // camera pitch -1.2 .. 1.2
  station: StationType;
  carryingPlank: boolean;
  isSprinting: boolean;
  stamina:number;
  tired:boolean;
  isGrounded: boolean;
  walkPhase: number;
  walkSpeed: number;
  actionAnim: 'idle' | 'walk' | 'sprint' | 'helm' | 'sail' | 'pump' | 'cannon' | 'repair' | 'swim' | 'sabotage';
  actionProgress: number;
  boardingTargetShip: ShipId | null;
}

export interface ProjectileState {
  id: string;
  sourceShip: ShipId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

export interface TeamMessage {
  id: string;
  team: TeamId;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface SoundEvent {
  id: string;
  kind: 'cannon' | 'hit' | 'splash' | 'pump' | 'repair' | 'ram' | 'bell' | 'sabotage';
  x: number;
  y: number;
  z: number;
  intensity: number;
}

export interface MatchStats {
  teamACannonHits: number;
  teamBCannonHits: number;
  teamAWaterPumped: number;
  teamBWaterPumped: number;
  teamALeaksRepaired: number;
  teamBLeaksRepaired: number;
  rammingCollisions: number;
}

export interface RoomSnapshot {
  roomId: string;
  mode: RoomMode;
  phase: MatchPhase;
  countdown: number | null;
  paused: boolean;
  simTime: number;
  matchElapsed: number;
  weatherMode: WeatherMode;
  stormIntensity: number; // 0 (clear) .. 1 (stormy fog)
  windDirection: number; // radians
  windSpeed: number; // m/s (5 .. 16)
  practiceRollEnabled: boolean;
  winner: TeamId | 'draw' | null;
  endReason: string | null;
  ships: {
    shipA: ShipState;
    shipB: ShipState;
  };
  crew: CrewState[];
  projectiles: ProjectileState[];
  teamMessages: TeamMessage[];
  soundEvents: SoundEvent[];
  stats: MatchStats;
  connectedPlayers: number;
  directorConnected: boolean;
  hasAdmin?: boolean;
}

export interface ClientInputPacket {
  seq: number;
  moveForward: number; // -1 .. 1 (W/S)
  moveRight: number; // -1 .. 1 (D/A)
  sprint: boolean;
  jump: boolean;
  actionHold: boolean; // Space/Hold for pumping, repairing, firing
  yaw: number;
  pitch: number;
}

export interface RoomSummary {
  roomId: string;
  mode: RoomMode;
  phase: MatchPhase;
  occupied: { A:number[]; B:number[] };
  players: number;
  directorConnected: boolean;
  hasAdmin?: boolean;
}

export const QUICK_COMMS_ID: string[] = [
  'Butuh Pompa Bilge!',
  'Tambal Lambung Sekarang!',
  'Ambil Alih Kemudi!',
  'Atur Layar Ikuti Angin!',
  'Siap Tembak Broadside!',
  'Ada Penyusup Boarding!',
];

export type ClientToServerMessage =
  | {type:"ping";at:number}
  | {
      type: 'join';
      host?: boolean;
      roomId: string;
      mode: RoomMode;
      role: 'crew' | 'director';
      team?: TeamId;
      slotIndex?: number;
      playerName: string;
    }
  | { type: 'input'; input: ClientInputPacket }
  | { type: 'interact' } // Press E: claim/release station, grab plank, board/climb, patch leak
  | {type:'brawl'; move:'strike'|'guard'}
  | {type:'pass_plank'; recipient:string}
  | { type: 'release_station' } // Press Esc or explicit release
  | { type: 'fire_or_pump' } // Pulse Space/Click
  | { type: 'quick_comm'; index: number } // Press Q 1..6 (strictly team-scoped)
  | { type: 'switch_practice_crew'; slotIndex: number } // Practice mode only: 1..4
  | { type: 'practice_action'; action: 'tour' | 'board' | 'toggle_roll' | 'spawn_leak' | 'reset_ship' | 'cycle_weather' }
  | { type: 'director_action'; action: 'set_weather' | 'reset_match' | 'start_match'; weather?: WeatherMode };

export type ServerToClientMessage =
  | {type:"pong";at:number}
  | {
      type: 'joined';
      admin?: boolean;
      clientId: string;
      roomId: string;
      mode: RoomMode;
      role: 'crew' | 'director';
      crewId: string | null;
      team: TeamId | null;
    }
  | { type: 'snapshot'; snapshot: RoomSnapshot }
  | { type: 'error'; message: string };
