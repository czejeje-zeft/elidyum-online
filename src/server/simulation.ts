import {atDrop,freshCrew,supplies,cabins,stationAt,beside,byFlag,cargo} from '../shared/boarding.ts';
import {plankRecipient} from '../shared/crewWork.ts';
import { sampleWaveHeight } from '../shared/ocean.ts';
import {
  BUOYANCY_POINTS,
  CREW_RADIUS,
  CREW_SPAWN_POINTS,
  DECK_Y,
  PLANK_RACKS,
  SHIP_HALF_BEAM,
  SHIP_HALF_LENGTH,
  SHIP_STATIONS,
  STATION_MAP,
  getShipHalfBeam,
  localToWorld,
  resolveShipDeckSurface,
  worldToLocal,
} from '../shared/shipLayout.ts';
import {
  QUICK_COMMS_ID,
  TEAM_A_ARCHETYPES,
  TEAM_B_ARCHETYPES,
} from '../shared/types.ts';
import type {
  CannonState,
  ClientInputPacket,
  CrewState,
  LeakPoint,
  MatchPhase,
  MatchStats,
  ProjectileState,
  RoomMode,
  RoomSnapshot,
  ShipId,
  ShipState,
  SoundEvent,
  StationType,
  TeamId,
  TeamMessage,
  WeatherMode,
} from '../shared/types.ts';

const TICK_RATE = 30;
export const TICK_DT = 1 / TICK_RATE;
const GRAVITY = 13.5;
const BILGE_COLLAPSE_TONS = 65.0;
const BILGE_MAX_TONS = 75.0;

interface CrewInputState {
  moveForward: number;
  moveRight: number;
  sprint: boolean;
  jump: boolean;
  actionHold: boolean;
  yaw: number;
  pitch: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function createInitialShip(id: ShipId, team: TeamId, startX: number, startZ: number, startYaw: number): ShipState {
  const cannons: CannonState[] = [];
  for (let i = 0; i < 6; i++) {
    cannons.push({
      index: i,
      side: i < 3 ? 'port' : 'starboard',
      aimYaw: 0,
      aimPitch: 0.08,
      cooldown: 0,
      occupantId: null,
    });
  }

  return {
    id,
    team,
    name: team === 'A' ? 'KRI Garuda Merah' : 'KRI Layar Biru',
    x: startX,
    y: 0,
    z: startZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: startYaw,
    pitch: 0,
    roll: 0,
    yawRate: 0,
    speedKnots: 0,
    rudderAngle: 0,
    wheelSpin: 0,
    sailHeight: 0.65,
    sailAngle: 0,
    pumpPhase: 0,
    bilgeWater: 0,
    bilgeWaterLevelY: DECK_Y.BILGE,
    sinkState: 'floating',
    sinkProgress: 0,
    leaks: [],
    cannons,
    plankStock: 12, stores:supplies(),
    helmOccupantId: null,
    sailOccupantId: null,
    pumpOccupantId: null,
    crowsNestOccupantId: null,
  };
}

function createInitialCrew(): CrewState[] {
  const list: CrewState[] = [];
  const teams: Array<{ team: TeamId; ship: ShipId; archetypes: typeof TEAM_A_ARCHETYPES }> = [
    { team: 'A', ship: 'shipA', archetypes: TEAM_A_ARCHETYPES },
    { team: 'B', ship: 'shipB', archetypes: TEAM_B_ARCHETYPES },
  ];

  for (const t of teams) {
    for (let i = 0; i < 4; i++) {
      const arch = t.archetypes[i];
      const sp = CREW_SPAWN_POINTS[i];
      list.push({
        id: `${t.team}_${i}`,
        team: t.team,
        slotIndex: i,
        name: arch.name,
        playerName: null,
        location: t.ship,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0,
        pitch: 0,
        station: 'none',
        carryingPlank: false, ...freshCrew(),
        isSprinting: false, stamina:100, tired:false,
        isGrounded: true,
        walkPhase: i * 1.3,
        walkSpeed: 0,
        actionAnim: 'idle',
        actionProgress: 0,
        boardingTargetShip: null,
      });
    }
  }
  return list;
}

export class RoomSimulation {
  public readonly roomId: string;
  public readonly mode: RoomMode;
  public phase: MatchPhase = 'playing';
  public simTime = 0;
  public matchElapsed = 0;
  public weatherMode: WeatherMode = 'dynamic';
  public stormIntensity = 0.14;
  public windDirection = 0.45;
  public windSpeed = 8.5;
  public practiceRollEnabled = true;
  public winner: TeamId | 'draw' | null = null;
  public endReason: string | null = null;

  public ships: { shipA: ShipState; shipB: ShipState };
  public crew: CrewState[];
  public projectiles: ProjectileState[] = [];
  public teamMessages: TeamMessage[] = [];
  public stats: MatchStats;

  private pendingSounds: SoundEvent[] = [];
  private heldJump = new Set<string>();
  private crewInputs = new Map<string, CrewInputState>();
  private adminId: string | null = null;
  public hasAdmin() {return this.adminId !== null}
  public isAdmin(id:string) {return this.adminId === id}
  private clientRoles = new Map<string, { role: 'crew' | 'director'; crewId: string | null; team: TeamId | null; playerName: string }>();
  private nextIdCounter = 1;
  private lastCollisionCooldown = 0;

  constructor(roomId: string, mode: RoomMode) {
    this.roomId = roomId;
    this.mode = mode;
    this.ships = {
      shipA: createInitialShip('shipA', 'A', -34, 18, -0.18),
      shipB: createInitialShip('shipB', 'B', 34, -18, Math.PI - 0.18),
    };
    this.crew = [];
    this.syncPhase();
    this.stats = this.createEmptyStats();

    if (mode === 'practice') {
      // Practice ship A starts steady with gentle swells; ship B is unmanned with sails down
      this.ships.shipA = createInitialShip('shipA', 'A', 0, 0, 0);
      this.ships.shipA.sailHeight = 0.35;
      this.ships.shipA.plankStock = 30;
      this.ships.shipB = createInitialShip('shipB', 'B', 52, -10, 0.15);
      this.ships.shipB.sailHeight = 0;
      this.weatherMode = 'clear';
      this.stormIntensity = 0.1;
    }
  }

  private createEmptyStats(): MatchStats {
    return {
      teamACannonHits: 0,
      teamBCannonHits: 0,
      teamAWaterPumped: 0,
      teamBWaterPumped: 0,
      teamALeaksRepaired: 0,
      teamBLeaksRepaired: 0,
      rammingCollisions: 0,
    };
  }

  private started = false;
  private countdown: number | null = null;

  private teamsReady(): boolean {
    return this.crew.some(c => c.team === 'A') && this.crew.some(c => c.team === 'B');
  }

  private syncPhase(): void {
    if (this.phase === 'ended') return;
    if (this.mode === 'practice') {
      this.phase = 'playing';
      return;
    }
    const ready = this.teamsReady();
    if (!ready) {
      this.countdown = null;
      if (this.phase === 'playing') {
        this.crewInputs.clear();
        this.heldJump.clear();
        this.pendingSounds = [];
      }
    } else if (!this.started && !this.hasAdmin() && this.countdown === null) {
      this.countdown = 10;
    }
    this.phase = this.started && ready ? 'playing' : 'lobby';
  }

  public resetMatch(): void {
    this.started = false;
    this.countdown = null;
    this.phase = 'lobby';
    this.matchElapsed = 0;
    this.winner = null;
    this.endReason = null;
    this.heldJump.clear();
    this.lastCollisionCooldown = 0;
    this.teamMessages = [];
    this.projectiles = [];
    this.pendingSounds = [];
    this.stats = this.createEmptyStats();

    if (this.mode === 'practice') {
      this.ships.shipA = createInitialShip('shipA', 'A', 0, 0, 0);
      this.ships.shipA.sailHeight = 0.35;
      this.ships.shipA.plankStock = 30;
      this.ships.shipB = createInitialShip('shipB', 'B', 52, -10, 0.15);
      this.ships.shipB.sailHeight = 0;
    } else {
      this.ships.shipA = createInitialShip('shipA', 'A', -34, 18, -0.18);
      this.ships.shipB = createInitialShip('shipB', 'B', 34, -18, Math.PI - 0.18);
      if (this.weatherMode === 'dynamic') {
        this.stormIntensity = 0.12;
      }
    }

    // Reset crew positions while preserving human player ownership
    const fresh = createInitialCrew();
    this.crew = this.crew.map(c => ({...fresh.find(f => f.id === c.id)!, playerName:c.playerName}));
    this.crewInputs.clear();
    this.syncPhase();
    this.emitSound('bell', 0, 5, 0, 1.0);
  }

  public getClientCount(): number {
    return this.clientRoles.size;
  }

  public isDirectorConnected(): boolean {
    for (const r of this.clientRoles.values()) {
      if (r.role === 'director') return true;
    }
    return false;
  }

  public joinClient(
    clientId: string,
    role: 'crew' | 'director',
    playerName: string,
    preferredTeam?: TeamId,
    preferredSlot?: number,
    host = false
  ): { role: 'crew' | 'director'; crewId: string | null; team: TeamId | null } {
    // Idempotent cleanup if reconnecting
    this.leaveClient(clientId);

    const safeName =
      String(playerName || 'Pelaut')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 18) || 'Pelaut';

    if (role === 'director') {
      if (host && !this.adminId && this.mode === 'match') {
        this.adminId = clientId;
        // A newly hosted lobby switches from automatic to manual start.
        if (!this.started) this.countdown = null;
      }
      this.clientRoles.set(clientId, {
        role: 'director',
        crewId: null,
        team: null,
        playerName: safeName,
      });
      return { role: 'director', crewId: null, team: null };
    }

    const team: TeamId = preferredTeam === 'B' && this.mode === 'match' ? 'B' : 'A';
    const free = createInitialCrew().filter(slot => !this.crew.some(c => c.id === slot.id));
    const targetCrew = free.find(c => c.team === team && c.slotIndex === preferredSlot)
      ?? free.find(c => c.team === team) ?? (this.mode === 'match' ? free[0] : undefined);
    if (!targetCrew) {
      // Room full of 8 human crew -> join as Director observer
      this.clientRoles.set(clientId, {
        role: 'director',
        crewId: null,
        team: null,
        playerName: safeName,
      });
      return { role: 'director', crewId: null, team: null };
    }

    targetCrew.playerName = safeName;
    this.crew.push(targetCrew);
    this.syncPhase();
    this.crewInputs.set(targetCrew.id, {
      moveForward: 0,
      moveRight: 0,
      sprint: false,
      jump: false,
      actionHold: false,
      yaw: targetCrew.yaw,
      pitch: targetCrew.pitch,
    });
    this.clientRoles.set(clientId, {
      role: 'crew',
      crewId: targetCrew.id,
      team: targetCrew.team,
      playerName: safeName,
    });

    return { role: 'crew', crewId: targetCrew.id, team: targetCrew.team };
  }

  public leaveClient(clientId: string): void {
    const info = this.clientRoles.get(clientId);
    if (!info) return;
    if (info.crewId) {
      const crew = this.crew.find((c) => c.id === info.crewId);
      if (crew) {
        this.releaseStationForCrew(crew);
        if(crew.crate&&crew.location!=='sea')this.ships[crew.location].stores.reserve++;
        if (crew.carryingPlank && crew.location !== 'sea') this.ships[crew.location].plankStock++;
        this.crew = this.crew.filter(c => c.id !== crew.id);
      }
      this.heldJump.delete(info.crewId);
      this.crewInputs.delete(info.crewId);
    }
    if (this.adminId === clientId) this.adminId = null;
    this.clientRoles.delete(clientId);
    this.syncPhase();
  }

  public getClientInfo(clientId: string) {
    return this.clientRoles.get(clientId) ?? null;
  }

  public switchPracticeCrew(clientId: string, slotIndex: number): string | null {
    if (this.mode !== 'practice') return null;
    const info = this.clientRoles.get(clientId);
    if (!info || info.role !== 'crew') return null;
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) return null;
    if (info.crewId === 'A_' + slotIndex) return info.crewId;
    if (this.crew.some(c => c.slotIndex === slotIndex)) return null;
    return this.joinClient(clientId, 'crew', info.playerName, 'A', slotIndex).crewId;
  }

  public handlePracticeAction(
    clientId: string,
    action: 'tour' | 'board' | 'toggle_roll' | 'spawn_leak' | 'reset_ship' | 'cycle_weather'
  ): void {
    if (this.mode !== 'practice') return;
    if (!this.clientRoles.has(clientId)) return;

    if(action==='tour'||action==='board'){
      this.resetMatch();
      const c=this.crew.find(c=>c.id===this.clientRoles.get(clientId)?.crewId);
      if(!c)return;
      this.ships.shipA.sailHeight=0;
      if(action==='tour'){
        Object.assign(c,{x:0,y:DECK_Y.BILGE,z:3.65,stamina:100,hp:50});
      }else{
        Object.assign(this.ships.shipB,{x:9.25,yaw:0,z:0});
        Object.assign(c,{x:3.69,y:DECK_Y.MAIN,z:1.2});
      }
      return;
    }
    if (action === 'toggle_roll') {
      this.practiceRollEnabled = !this.practiceRollEnabled;
    } else if (action === 'spawn_leak') {
      const side = Math.random() < 0.5 ? 'port' : 'starboard';
      const localZ = -4.5 + Math.random() * 7.5;
      this.addLeakToShip(this.ships.shipA, side, localZ, 1.0);
      this.ships.shipA.bilgeWater = Math.min(BILGE_MAX_TONS, this.ships.shipA.bilgeWater + 8);
      this.emitSound('hit', this.ships.shipA.x, this.ships.shipA.y, this.ships.shipA.z, 0.9);
    } else if (action === 'reset_ship') {
      this.resetMatch();
    } else if (action === 'cycle_weather') {
      const order: WeatherMode[] = ['clear', 'overcast', 'storm', 'dynamic'];
      const next = order[(order.indexOf(this.weatherMode) + 1) % order.length];
      this.weatherMode = next;
    }
  }

  public handleDirectorAction(
    clientId: string,
    action: 'set_weather' | 'reset_match' | 'start_match',
    weather?: WeatherMode
  ): void {
    const info = this.clientRoles.get(clientId);
    if (!info) return;
    const isAuthorized =
      this.isAdmin(clientId) || this.mode === 'practice' ||
      (!this.hasAdmin() && info.role === 'crew' && action === 'reset_match' && this.phase === 'ended');
    if (!isAuthorized) return;

    if (action === 'set_weather' && weather && (weather === 'clear' || weather === 'overcast' || weather === 'storm' || weather === 'dynamic')) {
      this.weatherMode = weather;
    } else if (action === 'reset_match') {
      this.resetMatch();
    } else if (action === 'start_match' && this.isAdmin(clientId) &&
               this.phase === 'lobby' && !this.started && this.teamsReady() && this.countdown === null) {
      this.countdown = 10;
    }
  }

  public handleInput(clientId: string, packet: ClientInputPacket): void {
    if (this.phase === 'ended' || (this.phase === 'lobby' && this.started)) return;
    const info = this.clientRoles.get(clientId);
    if (!info || !info.crewId) return;
    const rawFwd = Number.isFinite(packet.moveForward) ? packet.moveForward : 0;
    const rawRight = Number.isFinite(packet.moveRight) ? packet.moveRight : 0;
    const jump = Boolean(packet.jump) && !this.heldJump.has(info.crewId);
    if (packet.jump) this.heldJump.add(info.crewId);
    else this.heldJump.delete(info.crewId);
    this.crewInputs.set(info.crewId, {
      moveForward: clamp(rawFwd, -1, 1),
      moveRight: clamp(rawRight, -1, 1),
      sprint: Boolean(packet.sprint),
      jump: jump || Boolean(this.crewInputs.get(info.crewId)?.jump),
      actionHold: this.phase === 'playing' && Boolean(packet.actionHold),
      yaw: Number.isFinite(packet.yaw) ? normalizeAngle(packet.yaw) : 0,
      pitch: Number.isFinite(packet.pitch) ? clamp(packet.pitch, -1.25, 1.25) : 0,
    });
  }

  public handleQuickComm(clientId: string, index: number): void {
    const info = this.clientRoles.get(clientId);
    if (!info || !info.team || !info.crewId) return;
    const crew = this.crew.find((c) => c.id === info.crewId);
    if (!crew) return;
    const text = QUICK_COMMS_ID[index];
    if (!text) return;

    this.teamMessages.push({
      id: `msg_${this.nextIdCounter++}`,
      team: info.team,
      senderName: `${crew.name} (${info.playerName})`,
      text,
      timestamp: Date.now(),
    });
    if (this.teamMessages.length > 24) {
      this.teamMessages.shift();
    }
  }

  public handleReleaseStation(clientId: string): void {
    if (this.phase !== 'playing') return;
    const info = this.clientRoles.get(clientId);
    if (!info || !info.crewId) return;
    const crew = this.crew.find((c) => c.id === info.crewId);
    if (!crew) return;
    this.releaseStationForCrew(crew);
  }

  public handleFireOrPump(clientId: string): void {
    if (this.phase !== 'playing') return;
    const info = this.clientRoles.get(clientId);
    if (!info || !info.crewId) return;
    const crew = this.crew.find((c) => c.id === info.crewId);
    if (!crew) return;
    if (crew.location === 'sea'||crew.down) return;

    const ship = this.ships[crew.location];
    if (crew.station === 'pump') {
      this.pulsePump(ship, crew, 1.35);
    } else if (crew.station.startsWith('cannon_')) {
      const idx = Number(crew.station.split('_')[1]);
      this.tryFireCannon(ship, idx, crew);
    }
  }

  private tell(c:CrewState,notice:string){
    c.notice=notice;c.noticeTime=2.2;
  }
  public brawl(clientId:string,move:'strike'|'guard'){
    const c=this.crew.find(x=>x.id===this.clientRoles.get(clientId)?.crewId);
    if(!c||this.phase!=='playing'||c.location==='sea'||c.down||c.station!=='none'||c.crate||c.carryingPlank||
       c.reloadHand||c.guard||c.hit>.24||c.stamina<15)return;
    c.work=0;c.stamina-=15;c.grace=0;
    if(move==='guard'){c.guard=.72;c.reloadHand=1.05;return}
    c.reach=.43;c.reloadHand=.76;
    const distance=(b:CrewState)=>Math.hypot(c.x-b.x,c.z-b.z);
    const b=this.crew.filter(b=>b.team!==c.team&&!b.down&&!b.grace&&beside(c,b,1.95)&&
      (c.x-b.x)*Math.sin(c.yaw)+(c.z-b.z)*Math.cos(c.yaw)>=distance(b)*.3)
      .sort((a,b)=>distance(a)-distance(b))[0];
    if(!b){this.tell(c,'Di luar jangkauan');return}
    if(b.guard){this.tell(c,'Ditangkis');this.tell(b,'Tangkisan berhasil');c.hit=.48;return}
    b.hp=Math.max(0,b.hp-25);b.hit=.42;b.work=0;
    this.tell(c,(b.playerName||b.name)+' · '+b.hp+' HP');
    if(!b.hp){
      this.releaseStationForCrew(b);
      b.down=14;b.walkSpeed=b.vx=b.vz=0;b.isSprinting=false;
      this.tell(c,'Lawan tumbang');
    }
  }
  private updateBoarding(dt:number){
    for(const c of this.crew){
      for(const k of ['guard','hit','reach','grace','reloadHand','rest','noticeTime'] as const)
        c[k]=Math.max(0,c[k]-dt);
      if(c.down){
        c.down=Math.max(0,c.down-dt);
        if(!c.down){
          if(c.crate&&c.location!=='sea')this.ships[c.location].stores.reserve++;
          if(c.carryingPlank&&c.location!=='sea')this.ships[c.location].plankStock++;
          Object.assign(c,createInitialCrew().find(v=>v.id===c.id),{playerName:c.playerName,grace:2});
        }
      }
      if(c.location==='sea'){c.boardingTargetShip=null;c.work=0;continue}
      const ship=this.ships[c.location];
      if(c.work>0){
        if(c.y>-.95||c.down||ship.team===c.team||c.walkSpeed>.4){c.work=0;continue}
        c.work=Math.max(0,c.work-dt);
        if(!c.work&&ship.leaks.filter(l=>!l.repaired).length<8){
          this.addLeakToShip(ship,c.x<0?'port':'starboard',clamp(c.z,-7,5.5),1.15);
          c.rest=12;this.tell(c,'Sabotase selesai');
          const p=localToWorld(ship,c.x,c.y,c.z);this.emitSound('sabotage',p.x,p.y,p.z,.95);
        }
      }
    }
    for(const ship of Object.values(this.ships)){
      const v=ship.stores;
      v.light=Math.max(0,v.light-dt);
      if(ship.bilgeWater>28&&v.reserve>0){
        v.soaked+=dt;
        if(v.soaked>=20){v.reserve--;v.soaked=0}
      }else v.soaked=0;
      const nearby=this.crew.filter(c=>byFlag(c,ship));
      if(this.mode==='practice'&&v.claim>=10)continue;
      const attacker=nearby.some(c=>c.team!==ship.team&&!c.grace);
      const defended=nearby.some(c=>c.team===ship.team);
      v.claim=clamp(v.claim+dt*(attacker?(defended?0:1):-2),0,10);
    }
  }

  public passPlank(clientId:string,recipient:string){
    if(this.phase!=='playing')return;
    const source=this.crew.find(c=>c.id===this.clientRoles.get(clientId)?.crewId);
    if(!source)return;
    const target=plankRecipient(source,this.crew);
    if(!target||target.id!==recipient)return;
    const crate=source.crate;
    target.crate=crate;target.carryingPlank=!crate;
    source.crate=source.carryingPlank=false;
    this.teamMessages.push({id:'handoff_'+this.nextIdCounter++,team:source.team,
      senderName:source.playerName||source.name,text:(crate?'Peti':'Papan')+' diserahkan ke '+(target.playerName||target.name),timestamp:Date.now()});
    if(this.teamMessages.length>24)this.teamMessages.shift();
  }

  public handleInteract(clientId: string): void {
    if (this.phase !== 'playing') return;
    const info = this.clientRoles.get(clientId);
    if (!info || !info.crewId) return;
    const crew = this.crew.find((c) => c.id === info.crewId);
    if (!crew) return;
    if(!crew.down)this.performInteract(crew);
  }

  private performInteract(crew: CrewState): void {
    // 1. If already on a station, release it cleanly
    if (crew.station !== 'none') {
      if (crew.station === 'crows_nest') {
        // Descend back to main deck safely near mast
        crew.x = 0.85;
        crew.y = DECK_Y.MAIN;
        crew.z = -1.7;
      }
      this.releaseStationForCrew(crew);
      return;
    }

    // 2. If in the sea, check proximity to either ship to climb aboard (rescue or boarding!)
    if (crew.location === 'sea') {
      for (const shipId of ['shipA', 'shipB'] as ShipId[]) {
        const ship = this.ships[shipId];
        if (ship.sinkState === 'sunk') continue;
        const local = worldToLocal(ship, crew.x, crew.y, crew.z);
        const beam = getShipHalfBeam(clamp(local.z, -14, 14));
        if (Math.abs(local.z) <= SHIP_HALF_LENGTH + 1.5 && Math.abs(local.x) <= beam + 3.2) {
          crew.location = shipId;
          const sideSign = local.x < 0 ? -1 : 1;
          crew.x = sideSign * Math.max(1.2, beam - 1.0);
          crew.y = DECK_Y.MAIN;
          crew.z = clamp(local.z, -10.0, 7.5);
          crew.vx = 0;
          crew.vy = 0;
          crew.vz = 0;
          crew.yaw = sideSign < 0 ? -Math.PI / 2 : Math.PI / 2;
          crew.boardingTargetShip = ship.team !== crew.team ? shipId : null;
          this.emitSound('splash', ship.x, ship.y + 1, ship.z, 0.7);
          return;
        }
      }
      return;
    }

    const ship = this.ships[crew.location];

    const fallen=this.crew.find(b=>b.team===crew.team&&b.down&&beside(crew,b));
    if(fallen){
      const bag=this.ships[crew.team==='A'?'shipA':'shipB'].stores;
      if(!bag.medicine){this.tell(crew,'Obat habis');return}
      bag.medicine--;fallen.down=0;fallen.hp=50;fallen.grace=1.5;
      this.tell(crew,'Rekan kembali berdiri');return;
    }
    if(ship.team!==crew.team){
      if(crew.y<-.95 && !crew.rest && !crew.work && !crew.hit &&
         ship.leaks.filter(l=>!l.repaired).length<8){crew.work=4;crew.grace=0}
      return;
    }
    if(crew.crate){
      if(atDrop(crew)){
        const bag=ship.stores;
        bag.powder+=8;bag.rounds+=8;bag.medicine++;ship.plankStock+=3;
        crew.crate=false;this.tell(crew,'+3 papan · +1 obat · +8 pasang amunisi');
      }else if(stationAt(crew)?.key==='reserve'){
        ship.stores.reserve++;crew.crate=false;this.tell(crew,'Peti dikembalikan');
      }else this.tell(crew,'Ke rak Bekal di pagar kiri dekat palka');
      return;
    }
    const spot=stationAt(crew);
    if(spot){
      const bag=ship.stores;
      if(!bag[spot.key]){this.tell(crew,'Stok habis');return}
      switch(spot.key){
        case 'medicine':
          if(crew.hp>=100){this.tell(crew,'Kondisi prima');return}
          crew.hp=Math.min(100,crew.hp+50);this.tell(crew,'Luka dirawat');break;
        case 'oil':
          if(bag.light>180){this.tell(crew,'Lentera masih penuh');return}
          bag.light+=180;this.tell(crew,'Lentera +3 menit');break;
        case 'reserve':
          crew.crate=true;this.tell(crew,'Peti diangkat');break;
      }
      bag[spot.key]--;return;
    }

    // 4. Check patching nearby hull leak if carrying a plank
    if (crew.carryingPlank) {
      let nearestLeak: LeakPoint | null = null;
      let bestDist = 2.6;
      for (const leak of ship.leaks) {
        if (leak.repaired) continue;
        const d = Math.hypot(crew.x - leak.localX, crew.y - leak.localY, crew.z - leak.localZ);
        if (d < bestDist) {
          bestDist = d;
          nearestLeak = leak;
        }
      }
      if (nearestLeak) {
        nearestLeak.repairProgress = Math.min(1, nearestLeak.repairProgress + 0.52);
        crew.actionAnim = 'repair';
        crew.actionProgress = nearestLeak.repairProgress;
        const wp = localToWorld(ship, nearestLeak.localX, nearestLeak.localY, nearestLeak.localZ);
        this.emitSound('repair', wp.x, wp.y, wp.z, 0.85);
        if (nearestLeak.repairProgress >= 1) {
          nearestLeak.repaired = true;
          crew.carryingPlank = false;
          if (crew.team === 'A') this.stats.teamALeaksRepaired++;
          else this.stats.teamBLeaksRepaired++;
        }
        return;
      }
    }

    // 5. Check plank supply racks (pick up plank)
    if (!crew.carryingPlank && ship.plankStock > 0) {
      for (const rack of PLANK_RACKS) {
        const d = Math.hypot(crew.x - rack.x, crew.y - rack.y, crew.z - rack.z);
        if (d < (rack.y<0?1.58:2.2)) {
          crew.carryingPlank = true;
          ship.plankStock = Math.max(0, ship.plankStock - 1);
          const wp = localToWorld(ship, rack.x, rack.y, rack.z);
          this.emitSound('repair', wp.x, wp.y, wp.z, 0.45);
          return;
        }
      }
    }

    // 6. Check interactive ship stations (helm, sail, pump, cannons, crows nest)
    let bestStation: StationType = 'none';
    let bestDist = Infinity;

    for (const st of SHIP_STATIONS) {
      const d = Math.hypot(
        crew.x - st.standPosition.x,
        crew.y - st.standPosition.y,
        crew.z - st.standPosition.z
      );
      const dPos = Math.hypot(
        crew.x - st.position.x,
        crew.y - st.position.y,
        crew.z - st.position.z
      );
      const dist = Math.min(d, dPos);
      if (dist <= st.radius && dist < bestDist) {
        if (this.isStationAvailable(ship, st.id)) {
          bestDist = dist;
          bestStation = st.id;
        }
      }
    }

    if (bestStation !== 'none') {
      this.claimStationForCrew(ship, crew, bestStation);
    }
  }

  private isStationAvailable(ship: ShipState, station: StationType): boolean {
    if (station === 'helm') return ship.helmOccupantId === null;
    if (station === 'sail') return ship.sailOccupantId === null;
    if (station === 'pump') return ship.pumpOccupantId === null;
    if (station === 'crows_nest') return ship.crowsNestOccupantId === null;
    if (station.startsWith('cannon_')) {
      const idx = Number(station.split('_')[1]);
      return ship.cannons[idx]?.occupantId === null;
    }
    return false;
  }

  private claimStationForCrew(ship: ShipState, crew: CrewState, station: StationType): void {
    const def = STATION_MAP[station];
    if (!def) return;

    crew.station = station;
    crew.x = def.standPosition.x;
    crew.y = def.standPosition.y;
    crew.z = def.standPosition.z;
    crew.vx = 0;
    crew.vy = 0;
    crew.vz = 0;
    crew.yaw = def.standYaw;

    // Sync human input yaw so camera doesn't snap back immediately
    const inp = this.crewInputs.get(crew.id);
    if (inp) {
      inp.yaw = def.standYaw;
    }

    if (station === 'helm') ship.helmOccupantId = crew.id;
    else if (station === 'sail') ship.sailOccupantId = crew.id;
    else if (station === 'pump') ship.pumpOccupantId = crew.id;
    else if (station === 'crows_nest') ship.crowsNestOccupantId = crew.id;
    else if (station.startsWith('cannon_')) {
      const idx = Number(station.split('_')[1]);
      if (ship.cannons[idx]) ship.cannons[idx].occupantId = crew.id;
    }
  }

  private releaseStationForCrew(crew: CrewState): void {
    if (crew.station === 'none') return;
    const st = crew.station;
    if (st === 'crows_nest') {
      crew.x = 0.85;
      crew.y = DECK_Y.MAIN;
      crew.z = -1.7;
    }
    crew.station = 'none';
    for (const ship of [this.ships.shipA, this.ships.shipB]) {
      if (st === 'helm' && ship.helmOccupantId === crew.id) ship.helmOccupantId = null;
      if (st === 'sail' && ship.sailOccupantId === crew.id) ship.sailOccupantId = null;
      if (st === 'pump' && ship.pumpOccupantId === crew.id) ship.pumpOccupantId = null;
      if (st === 'crows_nest' && ship.crowsNestOccupantId === crew.id) ship.crowsNestOccupantId = null;
      if (st.startsWith('cannon_')) {
        const idx = Number(st.split('_')[1]);
        if (ship.cannons[idx]?.occupantId === crew.id) {
          ship.cannons[idx].occupantId = null;
        }
      }
    }
  }

  private addLeakToShip(ship: ShipState, side: 'port' | 'starboard' | 'bow', localZ: number, severity: number): void {
    if (ship.leaks.filter(l=>!l.repaired).length >= 14) return;
    const zClamped = clamp(localZ, -6.3, 6.2);
    const beam = Math.max(1.4, getShipHalfBeam(zClamped) - 1.15);
    const localX = side === 'bow' ? (Math.random() - 0.5) * 1.4 : side === 'port' ? -beam : beam;
    const localY = DECK_Y.BILGE + 0.55 + Math.random() * 0.45;
    ship.leaks.push({
      id: `leak_${this.nextIdCounter++}`,
      localX,
      localY,
      localZ: side === 'bow' ? -6.3 : zClamped,
      side,
      severity,
      repairProgress: 0,
      repaired: false,
    });
    // Cap leak array length to prevent unbounded growth (keep active ones)
    if (ship.leaks.length > 14) {
      const idx = ship.leaks.findIndex((l) => l.repaired);
      if (idx >= 0) ship.leaks.splice(idx, 1);
    }
  }

  private pulsePump(ship: ShipState, crew: CrewState, amountTons: number): void {
    ship.pumpPhase += 1.5;
    if (ship.bilgeWater > 0.05 && ship.sinkState !== 'sinking' && ship.sinkState !== 'sunk') {
      const removed = Math.min(ship.bilgeWater, amountTons);
      ship.bilgeWater -= removed;
      if (crew.team === 'A') this.stats.teamAWaterPumped += removed;
      else this.stats.teamBWaterPumped += removed;
      const wp = localToWorld(ship, 0, DECK_Y.MAIN + 1, 2.5);
      this.emitSound('pump', wp.x, wp.y, wp.z, 0.7);
    }
  }

  private tryFireCannon(ship: ShipState, cannonIndex: number, crew: CrewState): void {
    const cannon = ship.cannons[cannonIndex];
    if (!cannon || cannon.cooldown > 0) return;

    const def = STATION_MAP[`cannon_${cannonIndex}`];
    if (!def) return;

    if(ship.stores.rounds<1||ship.stores.powder<1){this.tell(crew,'Stok habis · buka peti di gudang');return}
    ship.stores.rounds--;ship.stores.powder--;
    cannon.cooldown = 3.8;

    // Broadside local direction: port (-X) or starboard (+X), offset by aimYaw & aimPitch
    const baseSideAngle = cannon.side === 'port' ? Math.PI / 2 : -Math.PI / 2;
    const localAimYaw = baseSideAngle + cannon.aimYaw;
    const cosP = Math.cos(cannon.aimPitch);
    const sinP = Math.sin(cannon.aimPitch);
    const localDirX = -Math.sin(localAimYaw) * cosP;
    const localDirY = sinP;
    const localDirZ = -Math.cos(localAimYaw) * cosP;

    const muzzleLocalX = def.position.x + localDirX * 1.3;
    const muzzleLocalY = def.position.y + 0.35 + localDirY * 0.6;
    const muzzleLocalZ = def.position.z + localDirZ * 1.3;

    const muzzleWorld = localToWorld(ship, muzzleLocalX, muzzleLocalY, muzzleLocalZ);
    const tipWorld = localToWorld(
      ship,
      muzzleLocalX + localDirX * 1.0,
      muzzleLocalY + localDirY * 1.0,
      muzzleLocalZ + localDirZ * 1.0
    );

    const dirX = tipWorld.x - muzzleWorld.x;
    const dirY = tipWorld.y - muzzleWorld.y;
    const dirZ = tipWorld.z - muzzleWorld.z;
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const muzzleSpeed = 48.0;

    this.projectiles.push({
      id: `proj_${this.nextIdCounter++}`,
      sourceShip: ship.id,
      x: muzzleWorld.x,
      y: muzzleWorld.y,
      z: muzzleWorld.z,
      vx: (dirX / len) * muzzleSpeed + ship.vx * 0.7,
      vy: (dirY / len) * muzzleSpeed + ship.vy * 0.4,
      vz: (dirZ / len) * muzzleSpeed + ship.vz * 0.7,
      age: 0,
    });

    // Slight cannon recoil roll on ship
    ship.roll += cannon.side === 'port' ? 0.014 : -0.014;
    crew.actionAnim = 'cannon';
    this.emitSound('cannon', muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, 1.0);
  }

  private emitSound(
    kind: SoundEvent['kind'],
    x: number,
    y: number,
    z: number,
    intensity: number
  ): void {
    this.pendingSounds.push({
      id: `snd_${this.nextIdCounter++}`,
      kind,
      x,
      y,
      z,
      intensity,
    });
  }

  private moveCrew(dt: number): void {
    for (const c of this.crew) {
      const input = this.crewInputs.get(c.id);
      if (input && !c.down) {
        this.applyCrewControl(c, input, dt);
        input.jump = false;
      }
    }

    // 5. Resolve crew-to-crew gentle separation so two sailors pass smoothly on stairs/decks
    this.resolveCrewSeparation();
  }

  public step(dt: number = TICK_DT): void {
    if (this.phase === 'lobby' && !this.started) {
      // Only deck movement runs before the match. A paused round stays frozen.
      this.moveCrew(dt);
      if (this.countdown !== null) {
        this.countdown -= dt;
        if (this.countdown <= 1e-8) {
          this.countdown = null;
          this.started = true;
          this.syncPhase();
          for (const c of this.crew) {
            c.stamina = 100;
            c.tired = false;
          }
          this.emitSound('bell', 0, 5, 0, 1);
        }
      }
      return;
    }
    if (this.phase !== 'playing') return;
    this.simTime += dt;
    if (this.phase === 'playing') {
      this.matchElapsed += dt;
    }

    this.updateBoarding(dt);
    // 1. Dynamic weather & wind evolution
    this.updateWeather(dt);

    // 2. Ship buoyancy, sail propulsion, rudder steering & bilge flooding
    this.updateShipPhysics(this.ships.shipA, dt);
    this.updateShipPhysics(this.ships.shipB, dt);

    // 3. Ship-to-ship ramming & momentum transfer
    this.resolveShipCollision(dt);

    this.moveCrew(dt);

    // 6. Ballistic cannon projectiles & hull hit detection
    this.updateProjectiles(dt);

    // 7. Simultaneous victory / defeat / draw evaluation
    if (this.mode === 'match' && this.phase === 'playing') {
      this.checkMatchOutcome();
    }
  }

  private updateWeather(dt: number): void {
    let targetStorm = 0.14;
    if (this.weatherMode === 'clear') {
      targetStorm = 0.08;
    } else if (this.weatherMode === 'overcast') {
      targetStorm = 0.48;
    } else if (this.weatherMode === 'storm') {
      targetStorm = 0.94;
    } else {
      // Dynamic daylight -> gathering clouds -> foggy storm cycle (~210s full progression)
      const cycle = Math.sin(this.matchElapsed * 0.015 - 0.5) * 0.5 + 0.5;
      targetStorm = clamp(0.1 + cycle * 0.85, 0.08, 0.96);
    }

    this.stormIntensity += (targetStorm - this.stormIntensity) * Math.min(1, dt * 0.45);
    this.windDirection = normalizeAngle(this.windDirection + Math.sin(this.simTime * 0.07) * dt * 0.018);
    this.windSpeed = 6.5 + this.stormIntensity * 9.5;
  }

  private updateShipPhysics(ship: ShipState, dt: number): void {
    // Cooldowns on cannons
    for (const c of ship.cannons) {
      if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);
    }

    // Bilge flooding from active leaks
    let leakInflowTonsPerSec = 0;
    let leakRollBias = 0;

    for (const leak of ship.leaks) {
      if (leak.repaired) continue;
      const worldLeak = localToWorld(ship, leak.localX, leak.localY, leak.localZ);
      const seaY = sampleWaveHeight(worldLeak.x, worldLeak.z, this.simTime, this.stormIntensity);
      const submergence = clamp(seaY - worldLeak.y + 0.75, 0.25, 3.5);
      const inflow = leak.severity * (0.48 + submergence * 0.42);
      leakInflowTonsPerSec += inflow;
      leakRollBias += (leak.localX < 0 ? 1 : -1) * leak.severity;
    }

    if (ship.sinkState !== 'sunk') {
      ship.bilgeWater = clamp(ship.bilgeWater + leakInflowTonsPerSec * dt, 0, BILGE_MAX_TONS);
    }

    // Update readable sink state & bilge water surface height
    if (ship.sinkState !== 'sinking' && ship.sinkState !== 'sunk') {
      if (ship.bilgeWater >= BILGE_COLLAPSE_TONS) {
        ship.sinkState = 'sinking';
        this.emitSound('bell', ship.x, ship.y + 3, ship.z, 1.0);
      } else if (ship.bilgeWater >= 45) {
        ship.sinkState = 'critical';
      } else if (ship.bilgeWater >= 18) {
        ship.sinkState = 'warning';
      } else {
        ship.sinkState = 'floating';
      }
    }

    if (ship.sinkState === 'sinking') {
      ship.sinkProgress = Math.min(1, ship.sinkProgress + dt / 7.5);
      ship.bilgeWater = Math.min(BILGE_MAX_TONS, ship.bilgeWater + dt * 2.5);
      if (ship.sinkProgress >= 1) {
        ship.sinkState = 'sunk';
      }
    }

    // Map 0..65 tons directly into visible interior bilge water level (-1.65m floor -> +0.55m near hatch)
    const fillRatio = clamp(ship.bilgeWater / BILGE_COLLAPSE_TONS, 0, 1.15);
    ship.bilgeWaterLevelY = DECK_Y.BILGE + fillRatio * 2.15;

    // 12-point buoyancy sampling
    const rollScale = this.mode === 'practice' && !this.practiceRollEnabled ? 0.0 : 1.0;
    let avgSeaY = 0;
    let pitchMoment = 0;
    let rollMoment = 0;

    for (let i = 0; i < BUOYANCY_POINTS.length; i++) {
      const bp = BUOYANCY_POINTS[i];
      const wp = localToWorld(ship, bp.x, bp.y, bp.z);
      const wy = sampleWaveHeight(wp.x, wp.z, this.simTime, this.stormIntensity) * rollScale;
      avgSeaY += wy;
      // Bow is -Z, Stern is +Z: higher wave at bow pitches nose up (+pitch)
      pitchMoment += wy * (-bp.z / SHIP_HALF_LENGTH);
      // Port is -X, Starboard is +X: higher wave on starboard rolls ship to port (+roll)
      rollMoment += wy * (bp.x / SHIP_HALF_BEAM);
    }

    avgSeaY /= BUOYANCY_POINTS.length;
    const wavePitch = clamp((pitchMoment / BUOYANCY_POINTS.length) * 0.28, -0.22, 0.22) * rollScale;
    const waveRoll = clamp((rollMoment / BUOYANCY_POINTS.length) * 0.42, -0.32, 0.32) * rollScale;

    // Coupled buoyancy draft drop + center-of-gravity heel from bilge water!
    const draftDrop = (cargo(ship)+this.crew.filter(c=>c.location===ship.id&&c.crate).length*95)/15000 + (ship.bilgeWater / BILGE_COLLAPSE_TONS) * 1.45;
    const sinkDrop = ship.sinkProgress * ship.sinkProgress * 9.5;
    const targetY = avgSeaY - draftDrop - sinkDrop;

    const waterListRoll =
      clamp(leakRollBias * 0.045, -0.22, 0.22) * clamp(ship.bilgeWater / 30, 0.15, 1.2) +
      ship.sinkProgress * 0.88 * (leakRollBias >= 0 ? 1 : -1);
    const sinkPitch = ship.sinkProgress * -0.32;

    // Wind & Sail Propulsion
    const fwdX = -Math.sin(ship.yaw);
    const fwdZ = -Math.cos(ship.yaw);
    const windX = Math.sin(this.windDirection);
    const windZ = Math.cos(this.windDirection);

    // Sail normal rotates with sailAngle (-1..1 -> +/- 45 deg)
    const sailNormalAngle = ship.yaw + ship.sailAngle * 0.78;
    const sailNormX = -Math.sin(sailNormalAngle);
    const sailNormZ = -Math.cos(sailNormalAngle);
    const windCapture = clamp(0.32 + Math.max(0, sailNormX * windX + sailNormZ * windZ) * 0.92, 0.22, 1.25);

    const waterSlowdown = clamp(1 - (ship.bilgeWater / BILGE_COLLAPSE_TONS) * 0.55 - ship.sinkProgress, 0, 1);
    const thrust = ship.sailHeight * windCapture * (this.windSpeed * 0.52) * waterSlowdown;

    if (ship.sinkState !== 'sinking' && ship.sinkState !== 'sunk') {
      ship.vx += fwdX * thrust * dt;
      ship.vz += fwdZ * thrust * dt;
    }

    // Hydrodynamic drag (higher lateral keel resistance than longitudinal drag)
    const forwardSpeed = ship.vx * fwdX + ship.vz * fwdZ;
    const rightX = Math.cos(ship.yaw);
    const rightZ = -Math.sin(ship.yaw);
    const lateralSpeed = ship.vx * rightX + ship.vz * rightZ;

    const dampedFwd = forwardSpeed * Math.exp(-0.55 * dt);
    const dampedLat = lateralSpeed * Math.exp(-2.8 * dt);
    ship.vx = fwdX * dampedFwd + rightX * dampedLat;
    ship.vz = fwdZ * dampedFwd + rightZ * dampedLat;

    // Rudder steering torque (scales with water flow over rudder, minimum steerageway)
    const steerEffectiveness = clamp(Math.abs(dampedFwd) * 0.16 + 0.16, 0.16, 1.0) * waterSlowdown;
    const targetYawRate = -ship.rudderAngle * 0.34 * steerEffectiveness * (dampedFwd >= -0.4 ? 1 : -1);
    ship.yawRate += (targetYawRate - ship.yawRate) * Math.min(1, dt * 2.8);
    ship.yaw = normalizeAngle(ship.yaw + ship.yawRate * dt);

    // Subtle wind heel on sails + turn heel
    const turnHeel = -ship.yawRate * 0.24 * rollScale;
    // Approximate the heeling moment of people and carried timber on a 95 t hull.
    let crossMoment=0, trimMoment=0;
    for(const c of this.crew)if(c.location===ship.id){
      const mass=c.crate?173:c.carryingPlank?91:78;
      crossMoment+=c.x*mass;
      trimMoment+=c.z*mass;
    }
    const windHeel=Math.sin(this.windDirection-ship.yaw-ship.sailAngle*.78)*ship.sailHeight*this.windSpeed*.0031;
    const targetPitch = wavePitch + sinkPitch + rollScale*trimMoment/(95000*8);
    const targetRoll = waveRoll + waterListRoll + turnHeel + rollScale*(windHeel-crossMoment/(95000*1.15));

    // Smooth vertical heave & angular spring damping
    const ySpring = (targetY - ship.y) * 5.2 - ship.vy * 3.1;
    ship.vy += ySpring * dt;
    ship.y += ship.vy * dt;

    ship.pitch += (targetPitch - ship.pitch) * Math.min(1, dt * 3.2);
    ship.roll += (targetRoll - ship.roll) * Math.min(1, dt * 3.0);

    ship.x += ship.vx * dt;
    ship.z += ship.vz * dt;
    ship.speedKnots = Math.hypot(ship.vx, ship.vz) * 1.94384;

    // Gentle open-sea soft return only beyond 1800m (far beyond legacy 700m limit)
    const distFromOrigin = Math.hypot(ship.x, ship.z);
    if (distFromOrigin > 1800) {
      const pull = (distFromOrigin - 1800) * 0.02 * dt;
      ship.vx -= (ship.x / distFromOrigin) * pull;
      ship.vz -= (ship.z / distFromOrigin) * pull;
    }
  }

  private resolveShipCollision(dt: number): void {
    if (this.lastCollisionCooldown > 0) this.lastCollisionCooldown = Math.max(0, this.lastCollisionCooldown - dt);
    const a = this.ships.shipA;
    const b = this.ships.shipB;
    if (a.sinkState === 'sunk' || b.sinkState === 'sunk') return;

    // Approximate each 31m x 8.6m hull with 3 overlapping circles along centerline (bow, mid, stern)
    const offsets = [-10.0, 0, 10.0];
    const radii = [3.5, 4.3, 3.8];

    let maxPen = 0;
    let hitNX = 0;
    let hitNZ = 0;
    let hitLocalA = 0;
    let hitLocalB = 0;
    let midX = 0;
    let midZ = 0;

    for (let i = 0; i < 3; i++) {
      const pa = localToWorld(a, 0, 0, offsets[i]);
      for (let j = 0; j < 3; j++) {
        const pb = localToWorld(b, 0, 0, offsets[j]);
        const dx = pb.x - pa.x;
        const dz = pb.z - pa.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        const minDist = radii[i] + radii[j];
        if (dist < minDist) {
          const pen = minDist - dist;
          if (pen > maxPen) {
            maxPen = pen;
            hitNX = dx / dist;
            hitNZ = dz / dist;
            hitLocalA = offsets[i];
            hitLocalB = offsets[j];
            midX = (pa.x + pb.x) * 0.5;
            midZ = (pa.z + pb.z) * 0.5;
          }
        }
      }
    }

    if (maxPen > 0) {
      // Separate hulls equally
      const push = maxPen * 0.52;
      a.x -= hitNX * push;
      a.z -= hitNZ * push;
      b.x += hitNX * push;
      b.z += hitNZ * push;

      // Relative closing velocity along contact normal
      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const closing = -(rvx * hitNX + rvz * hitNZ);

      if (closing > 0) {
        const impulse = closing * 0.72;
        a.vx -= hitNX * impulse;
        a.vz -= hitNZ * impulse;
        b.vx += hitNX * impulse;
        b.vz += hitNZ * impulse;

        // Angular torque from off-center ramming
        a.yawRate += clamp((hitLocalA / 15) * closing * 0.045, -0.25, 0.25);
        b.yawRate -= clamp((hitLocalB / 15) * closing * 0.045, -0.25, 0.25);

        if (closing > 1.8 && this.lastCollisionCooldown <= 0) {
          this.lastCollisionCooldown = 2.2;
          this.stats.rammingCollisions++;
          this.emitSound('ram', midX, 1.5, midZ, clamp(closing / 4.5, 0.5, 1.0));

          // Ramming hull breaches!
          const localHitOnA = worldToLocal(a, midX, 0, midZ);
          const localHitOnB = worldToLocal(b, midX, 0, midZ);
          const sideA = localHitOnA.z < -8 ? 'bow' : localHitOnA.x < 0 ? 'port' : 'starboard';
          const sideB = localHitOnB.z < -8 ? 'bow' : localHitOnB.x < 0 ? 'port' : 'starboard';

          // Ship struck broadside takes heavier damage than ramming bow
          if (sideB !== 'bow' || closing > 3.2) {
            this.addLeakToShip(b, sideB, localHitOnB.z, clamp(closing * 0.35, 0.85, 1.5));
          }
          if (sideA !== 'bow' || closing > 3.2) {
            this.addLeakToShip(a, sideA, localHitOnA.z, clamp(closing * 0.35, 0.85, 1.5));
          }
        }
      }
    }
  }

  private applyCrewControl(crew: CrewState, inp: CrewInputState, dt: number): void {
    crew.pitch = inp.pitch;
    crew.isSprinting = !crew.tired && !crew.crate && !crew.carryingPlank && crew.station==='none' && inp.sprint && inp.moveForward > .2;
    crew.stamina=clamp(crew.stamina+dt*(crew.isSprinting?-12:8),0,100);
    if(crew.stamina<=0)crew.tired=true;
    else if(crew.stamina>=30)crew.tired=false;

    if (crew.location === 'sea') {
      crew.yaw = inp.yaw;
      crew.station = 'none';
      const swimSpeed = crew.isSprinting ? 3.2 : 2.2;
      const fwdX = -Math.sin(crew.yaw);
      const fwdZ = -Math.cos(crew.yaw);
      const rightX = Math.cos(crew.yaw);
      const rightZ = -Math.sin(crew.yaw);

      let mx = fwdX * inp.moveForward + rightX * inp.moveRight;
      let mz = fwdZ * inp.moveForward + rightZ * inp.moveRight;
      const mlen = Math.hypot(mx, mz);
      if (mlen > 1) {
        mx /= mlen;
        mz /= mlen;
      }

      crew.vx += (mx * swimSpeed - crew.vx) * Math.min(1, dt * 4.5);
      crew.vz += (mz * swimSpeed - crew.vz) * Math.min(1, dt * 4.5);
      crew.x += crew.vx * dt;
      crew.z += crew.vz * dt;

      const seaY = sampleWaveHeight(crew.x, crew.z, this.simTime, this.stormIntensity);
      crew.y += (seaY - 1.05 - crew.y) * Math.min(1, dt * 6.0);
      crew.walkSpeed = Math.hypot(crew.vx, crew.vz);
      crew.walkPhase += (1.8 + crew.walkSpeed * 1.4) * dt;
      crew.actionAnim = 'swim';
      crew.isGrounded = false;
      return;
    }

    const ship = this.ships[crew.location];

    // If ship has fully sunk, crew floats out into the sea
    if (ship.sinkState === 'sunk') {
      this.releaseStationForCrew(crew);
      const wp = localToWorld(ship, crew.x, crew.y + 1.0, crew.z);
      crew.location = 'sea';crew.boardingTargetShip=null;crew.crate=false;
      crew.x = wp.x;
      crew.y = wp.y;
      crew.z = wp.z;
      crew.vx = ship.vx;
      crew.vz = ship.vz;
      return;
    }

    // STATION-LOCKED CONTROLS: Strictly separate station operation from walking!
    if (crew.station !== 'none') {
      const def = STATION_MAP[crew.station];
      if (!def) {
        this.releaseStationForCrew(crew);
        return;
      }
      // Lock position smoothly onto station stand point
      crew.x = def.standPosition.x;
      crew.y = def.standPosition.y;
      crew.z = def.standPosition.z;
      crew.vx = 0;
      crew.vy = 0;
      crew.vz = 0;
      crew.walkSpeed = 0;
      crew.isGrounded = true;

      if (crew.station === 'helm') {
        crew.yaw = inp.yaw;
        // A/D turns rudder & wheel at fixed server rate (independent of FPS!)
        const turnRate = 0.85;
        if (Math.abs(inp.moveRight) > 0.05) {
          ship.rudderAngle = clamp(ship.rudderAngle + inp.moveRight * turnRate * dt, -1, 1);
          ship.wheelSpin += inp.moveRight * 3.8 * dt;
        } else if (Math.abs(inp.moveForward) > 0.2 && inp.moveForward < 0) {
          // Pressing S gently centers rudder
          ship.rudderAngle *= Math.exp(-3.5 * dt);
        }
        crew.actionAnim = 'helm';
        return;
      }

      if (crew.station === 'sail') {
        crew.yaw = inp.yaw;
        // W/S raises/lowers sails, A/D trims sail angle
        if (Math.abs(inp.moveForward) > 0.05) {
          ship.sailHeight = clamp(ship.sailHeight + inp.moveForward * 0.45 * dt, 0, 1);
        }
        if (Math.abs(inp.moveRight) > 0.05) {
          ship.sailAngle = clamp(ship.sailAngle + inp.moveRight * 0.75 * dt, -1, 1);
        }
        crew.actionAnim = 'sail';
        return;
      }

      if (crew.station === 'pump') {
        crew.yaw = inp.yaw;
        // Holding Space or W pumps water continuously at server-controlled rate (2.6 tons/sec)
        if (inp.actionHold || Math.abs(inp.moveForward) > 0.15) {
          ship.pumpPhase += 5.4 * dt;
          if (ship.bilgeWater > 0.05 && ship.sinkState !== 'sinking') {
            const removed = Math.min(ship.bilgeWater, 2.65 * dt);
            ship.bilgeWater -= removed;
            if (crew.team === 'A') this.stats.teamAWaterPumped += removed;
            else this.stats.teamBWaterPumped += removed;
            if (Math.floor(ship.pumpPhase / Math.PI) !== Math.floor((ship.pumpPhase - 5.4 * dt) / Math.PI)) {
              const wp = localToWorld(ship, 0, DECK_Y.MAIN + 0.8, 2.5);
              this.emitSound('pump', wp.x, wp.y, wp.z, 0.55);
            }
          }
        }
        crew.actionAnim = 'pump';
        return;
      }

      if (crew.station.startsWith('cannon_')) {
        const idx = Number(crew.station.split('_')[1]);
        const cannon = ship.cannons[idx];
        if (cannon) {
          cannon.aimYaw = clamp(cannon.aimYaw - inp.moveRight * 0.65 * dt, -0.48, 0.48);
          cannon.aimPitch = clamp(cannon.aimPitch + inp.moveForward * 0.35 * dt, -0.06, 0.34);
          const baseSideAngle = cannon.side === 'port' ? Math.PI / 2 : -Math.PI / 2;
          crew.yaw = normalizeAngle(baseSideAngle + cannon.aimYaw);
          if (inp.actionHold && cannon.cooldown <= 0) {
            this.tryFireCannon(ship, idx, crew);
          }
        }
        crew.actionAnim = 'cannon';
        return;
      }

      if (crew.station === 'crows_nest') {
        crew.yaw = inp.yaw;
        crew.actionAnim = 'idle';
        return;
      }
    }

    // FREE WALKING ON SHIP DECK & STAIRS (View-Aligned WASD!)
    crew.yaw = inp.yaw;
    const baseSpeed = crew.crate?2.5:crew.carryingPlank ? 3.1 : crew.isSprinting ? 5.2 : 3.6;

    // Exact view-aligned forward & right vectors in local ship XZ
    const fwdX = -Math.sin(crew.yaw);
    const fwdZ = -Math.cos(crew.yaw);
    const rightX = Math.cos(crew.yaw);
    const rightZ = -Math.sin(crew.yaw);

    let mx = fwdX * inp.moveForward + rightX * inp.moveRight;
    let mz = fwdZ * inp.moveForward + rightZ * inp.moveRight;
    const mlen = Math.hypot(mx, mz);
    if (mlen > 1) {
      mx /= mlen;
      mz /= mlen;
    }

    // Slow down slightly if wading in deep bilge water
    const wadingSlow = crew.y < 0.2 && ship.bilgeWaterLevelY > crew.y + 0.35 ? 0.68 : 1.0;
    const targetVx = mx * baseSpeed * wadingSlow;
    const targetVz = mz * baseSpeed * wadingSlow;

    crew.vx += (targetVx - crew.vx) * Math.min(1, dt * 14);
    crew.vz += (targetVz - crew.vz) * Math.min(1, dt * 14);

    let nextX = crew.x + crew.vx * dt;
    let nextZ = crew.z + crew.vz * dt;

    // Check mast pillar collision at (0, -1.2) radius 0.65m (except in bilge where keel beam is offset)
    if (crew.y >= 0.2) {
      const dMast = Math.hypot(nextX - 0, nextZ - -1.2);
      if (dMast < 0.88) {
        const push = (0.88 - dMast) / (dMast || 0.01);
        nextX += nextX * push;
        nextZ += (nextZ + 1.2) * push;
      }
    }

    // Check jump & overboard leap (for swimming/boarding!)
    const surface = resolveShipDeckSurface(nextX, crew.y, nextZ);
    const nearEdge = !surface.inBilge && Math.abs(nextX) >= surface.maxHalfX - 0.35;

    if (inp.jump && crew.isGrounded && !crew.crate && !crew.carryingPlank) {
      if (this.phase === 'playing' && nearEdge && Math.abs(inp.moveForward) + Math.abs(inp.moveRight) > 0.2) {
        // Leap cleanly over the gunwale into the sea (or onto adjacent enemy ship!) with inherited ship momentum
        const outSign = nextX < 0 ? -1 : 1;
        const launchWorld = localToWorld(ship, nextX + outSign * 1.15, crew.y + 0.7, nextZ);
        const otherShipId: ShipId = ship.id === 'shipA' ? 'shipB' : 'shipA';
        const otherShip = this.ships[otherShipId];
        const onOther = worldToLocal(otherShip, launchWorld.x, launchWorld.y, launchWorld.z);
        const otherBeam = getShipHalfBeam(clamp(onOther.z, -14, 14));

        if (
          otherShip.sinkState !== 'sunk' &&
          Math.abs(onOther.z) <= SHIP_HALF_LENGTH - 0.5 &&
          Math.abs(onOther.x) <= otherBeam + 1.6
        ) {
          // Direct deck-to-deck boarding leap!
          crew.location = otherShipId;crew.isGrounded=false;
          crew.x = clamp(onOther.x, -(otherBeam - 0.8), otherBeam - 0.8);
          crew.y = DECK_Y.MAIN + 0.4;
          crew.z = clamp(onOther.z, -11, 11);
          crew.vy = 2.8;
          crew.boardingTargetShip = otherShip.team !== crew.team ? otherShipId : null;
          this.emitSound('repair', launchWorld.x, launchWorld.y, launchWorld.z, 0.5);
          return;
        }

        // Splash into ocean with momentum
        crew.location = 'sea';crew.boardingTargetShip=null;crew.crate=false;
        crew.x = launchWorld.x;
        crew.y = launchWorld.y;
        crew.z = launchWorld.z;
        const outDirX = Math.cos(ship.yaw) * outSign;
        const outDirZ = -Math.sin(ship.yaw) * outSign;
        crew.vx = ship.vx + outDirX * 3.8;
        crew.vz = ship.vz + outDirZ * 3.8;
        crew.vy = 3.2;
        crew.isGrounded = false;
        crew.carryingPlank = false;
        this.emitSound('splash', launchWorld.x, launchWorld.y, launchWorld.z, 0.85);
        return;
      }

      // Normal deck jump
      crew.vy = 4.6;
      crew.isGrounded = false;
    }

    // Clamp to hull interior bounds
    nextX = clamp(nextX, -surface.maxHalfX, surface.maxHalfX);
    nextZ = clamp(nextZ, surface.minZ, surface.maxZ);

    // Prevent walking directly through solid quarterdeck bulkhead wall unless using twin side stairs (|x| >= 1.15)
    if (!surface.inBilge && crew.y < DECK_Y.QUARTER - 0.4 && nextZ > 8.6 && Math.abs(nextX) < 1.15) {
      nextZ = 8.6;
    }

    // Vertical floor grounding & stairs tracking
    // Wall-mounted lockers leave the hatch and both side lanes clear.
    if(crew.y>.8 && crew.y<1.9 && Math.abs(nextZ-5.5)<1.02){
      nextX=clamp(nextX,-2.69,2.69);
    }
    if(surface.inBilge && nextZ<4.2){
      for(const spot of cabins){
        const side=Math.sign(spot.x);
        if(Math.abs(nextZ-spot.z)<1.1 && side*nextX>2.16){
          if(side*crew.x<=2.16)nextX=side*2.16;
          else nextZ=crew.z;
        }
      }
      if(nextZ< -6.45)nextZ=-6.45;
      nextX=clamp(nextX,-2.78,2.78);
    }
    const finalSurface = resolveShipDeckSurface(nextX, crew.y, nextZ);
    crew.x = nextX;
    crew.z = nextZ;

    if (!crew.isGrounded) {
      crew.vy -= GRAVITY * dt;
      crew.y += crew.vy * dt;
      if (crew.y <= finalSurface.floorY) {
        crew.y = finalSurface.floorY;
        crew.vy = 0;
        crew.isGrounded = true;
      }
    } else {
      // Follow stair/ramp elevation smoothly while keeping feet glued to local deck
      const dy = finalSurface.floorY - crew.y;
      if (dy < -0.55) {
        // Stepping down into open hatch
        crew.isGrounded = false;
      } else {
        crew.y = finalSurface.floorY;
        crew.vy = 0;
      }
    }

    // Hold-E / Hold-Space continuous leak repair when standing beside a breach with a plank
    if (ship.team===crew.team && inp.actionHold && crew.carryingPlank) {
      for (const leak of ship.leaks) {
        if (leak.repaired) continue;
        const d = Math.hypot(crew.x - leak.localX, crew.y - leak.localY, crew.z - leak.localZ);
        if (d < 2.6) {
          leak.repairProgress = Math.min(1, leak.repairProgress + dt * 0.72);
          crew.actionAnim = 'repair';
          crew.actionProgress = leak.repairProgress;
          if (leak.repairProgress >= 1) {
            leak.repaired = true;
            crew.carryingPlank = false;
            if (crew.team === 'A') this.stats.teamALeaksRepaired++;
            else this.stats.teamBLeaksRepaired++;
            const wp = localToWorld(ship, leak.localX, leak.localY, leak.localZ);
            this.emitSound('repair', wp.x, wp.y, wp.z, 0.9);
          }
          return;
        }
      }
    }

    const speed = Math.hypot(crew.vx, crew.vz);
    crew.walkSpeed = speed;
    if (speed > 0.15) {
      // Stride frequency matched directly to ground speed (0.72m stride half-cycle)
      crew.walkPhase += (speed / 0.56) * dt;
      crew.actionAnim = crew.isSprinting ? 'sprint' : 'walk';
    } else {
      crew.actionAnim = 'idle';
    }
  }

  private resolveCrewSeparation(): void {
    const minDist = CREW_RADIUS * 2.05;
    for (let i = 0; i < this.crew.length; i++) {
      const a = this.crew[i];
      if (a.station !== 'none') continue;
      for (let j = i + 1; j < this.crew.length; j++) {
        const b = this.crew[j];
        if (a.location !== b.location || b.station !== 'none') continue;
        if (Math.abs(a.y - b.y) > 1.4) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < minDist) {
          const push = (minDist - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vy -= GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Check hit against enemy ship hull
      const targetShipId: ShipId = p.sourceShip === 'shipA' ? 'shipB' : 'shipA';
      const targetShip = this.ships[targetShipId];
      if (targetShip.sinkState !== 'sunk') {
        const local = worldToLocal(targetShip, p.x, p.y, p.z);
        const beam = getShipHalfBeam(clamp(local.z, -SHIP_HALF_LENGTH, SHIP_HALF_LENGTH));
        if (
          Math.abs(local.z) <= SHIP_HALF_LENGTH - 0.6 &&
          Math.abs(local.x) <= beam + 0.55 &&
          local.y >= -2.4 &&
          local.y <= 3.6
        ) {
          // Hull hit! Create leak near waterline/bilge
          const side = local.x < 0 ? 'port' : 'starboard';
          this.addLeakToShip(targetShip, side, local.z, 0.85 + Math.random() * 0.4);
          targetShip.bilgeWater = Math.min(BILGE_MAX_TONS, targetShip.bilgeWater + 2.5);
          targetShip.roll += side === 'port' ? -0.025 : 0.025;
          if (p.sourceShip === 'shipA') this.stats.teamACannonHits++;
          else this.stats.teamBCannonHits++;
          this.emitSound('hit', p.x, p.y, p.z, 1.0);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // Check ocean splash
      const seaY = sampleWaveHeight(p.x, p.z, this.simTime, this.stormIntensity);
      if (p.y <= seaY || p.age > 8.5) {
        if (p.y <= seaY) {
          this.emitSound('splash', p.x, seaY, p.z, 0.75);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private checkMatchOutcome(): void {
    const aSunk = this.ships.shipA.sinkState === 'sunk';
    const bSunk = this.ships.shipB.sinkState === 'sunk';

    const redLost=this.ships.shipA.stores.claim>=10,blueLost=this.ships.shipB.stores.claim>=10;
    if(!aSunk&&!bSunk&&(redLost||blueLost)){
      this.phase='ended';
      this.winner=redLost&&blueLost?'draw':redLost?'B':'A';
      this.endReason=redLost&&blueLost?'Kedua kemudi direbut bersamaan':'Kemudi lawan dikuasai selama 10 detik';
      this.emitSound('bell',0,5,0,1);return;
    }
    if (aSunk && bSunk) {
      this.phase = 'ended';
      this.winner = 'draw';
      this.endReason = 'Kedua kapal tenggelam bersamaan di tengah badai — Hasil Seri!';
      this.emitSound('bell', 0, 5, 0, 1.0);
    } else if (aSunk) {
      this.phase = 'ended';
      this.winner = 'B';
      this.endReason = 'KRI Garuda Merah kehilangan daya apung (>65 ton air bilge) dan tenggelam.';
      this.emitSound('bell', this.ships.shipB.x, 5, this.ships.shipB.z, 1.0);
    } else if (bSunk) {
      this.phase = 'ended';
      this.winner = 'A';
      this.endReason = 'KRI Layar Biru kehilangan daya apung (>65 ton air bilge) dan tenggelam.';
      this.emitSound('bell', this.ships.shipA.x, 5, this.ships.shipA.z, 1.0);
    }
  }

  public getSnapshotForClient(clientId: string): RoomSnapshot {
    const info = this.clientRoles.get(clientId);
    // Strict team isolation for Q quick comms (Audit #06):
    // Crew ONLY receive messages from their own team; Director sees both teams!
    const filteredMessages =
      info && info.role === 'crew' && info.team
        ? this.teamMessages.filter((m) => m.team === info.team)
        : this.teamMessages;

    return {
      roomId: this.roomId,
      mode: this.mode,
      phase: this.phase,
      countdown: this.countdown === null ? null : Math.ceil(this.countdown - 1e-8),
      paused: this.phase === 'lobby' && this.started,
      simTime: this.simTime,
      matchElapsed: this.matchElapsed,
      weatherMode: this.weatherMode,
      stormIntensity: this.stormIntensity,
      windDirection: this.windDirection,
      windSpeed: this.windSpeed,
      practiceRollEnabled: this.practiceRollEnabled,
      winner: this.winner,
      endReason: this.endReason,
      ships: this.ships,
      crew: this.crew,
      projectiles: this.projectiles,
      teamMessages: filteredMessages.slice(-8),
      soundEvents: this.pendingSounds,
      stats: this.stats,
      connectedPlayers: this.clientRoles.size,
      directorConnected: this.isDirectorConnected(),
      hasAdmin:this.hasAdmin(),
    };
  }

  public flushPendingSounds(): void {
    this.pendingSounds = [];
  }
}
