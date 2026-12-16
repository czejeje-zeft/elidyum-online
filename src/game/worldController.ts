import {atDrop,freshCrew,stationAt,beside,byFlag} from '../shared/boarding.ts';
import {DirectorRig} from './director';
import * as THREE from 'three';
import { sampleWaveHeight } from '../shared/ocean.ts';
import {
  CREW_EYE_HEIGHT,
  DECK_Y,
  PLANK_RACKS,
  SHIP_HALF_LENGTH,
  SHIP_STATIONS,
  getShipHalfBeam,
  localToWorld,
  worldToLocal,
} from '../shared/shipLayout.ts';
import type {
  CrewState,
  DirectorCameraMode,
  RoomSnapshot,
  ShipId,
  ShipState,
  SoundEvent,
} from '../shared/types.ts';
import { createMaterialLibrary } from './materials.ts';
import type { MaterialLibrary } from './materials.ts';
import { buildMaritimeEnvMap, createOceanAndSky } from './oceanMesh.ts';
import type { OceanVisual } from './oceanMesh.ts';
import { createSailorRig, updateSailorRigPose } from './sailorRig.ts';
import type { SailorRig } from './sailorRig.ts';
import { createShipVisual, updateShipVisual } from './shipMesh.ts';
import type { ShipVisual } from './shipMesh.ts';
import type { SoundEngine } from './soundEngine.ts';

export interface InteractionPrompt {
  key: string;
  label: string;
  detail?: string;
}

export interface WorldViewOptions {
  inLobby: boolean;
  role: 'crew' | 'director';
  myCrewId: string | null;
  practiceInspectCamera: boolean;
  directorCameraMode: DirectorCameraMode;
  directorFocusCrewId: string;
  directorBilgeShip: ShipId;
  localYaw: number;
  localPitch: number;
  orbitYawOffset: number;
  orbitPitchOffset: number;
}

interface SmoothShipPose {
  initialized: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

interface SmoothCrewPose {
  initialized: boolean;
  location: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface ActiveParticle {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

// Reusable module-scope math & scratch objects (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _eulerShip = new THREE.Euler(0, 0, 0, 'YXZ');
const _eulerLocal = new THREE.Euler(0, 0, 0, 'YXZ');
const _quatShip = new THREE.Quaternion();
const _quatLocal = new THREE.Quaternion();
const _quatComp = new THREE.Quaternion();
const _activeProjIds = new Set<string>();
const _smoothCrewScratch: CrewState[] = [];
const _shipAPosScratch = { x: 0, z: 0 };
const _shipBPosScratch = { x: 0, z: 0 };

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function computeInteractionPrompt(
  snapshot: RoomSnapshot | null,
  myCrewId: string | null
): InteractionPrompt | null {
  if (!snapshot || !myCrewId) return null;
  const crew = snapshot.crew.find((c) => c.id === myCrewId);
  if (!crew) return null;
  if(crew.down)return {key:'+',label:'Tumbang · '+Math.ceil(crew.down)+' dtk',detail:'Rekan bisa menolongmu sebelum kamu kembali ke kapal'};
  if(crew.work)return {key:'…',label:'Sabotase · '+crew.work.toFixed(1)+' dtk',detail:'Tetap diam sampai selesai'};

  if(snapshot.mode==='practice'&&crew.location==='shipA'&&crew.station==='none'&&snapshot.ships.shipB.z===0&&crew.x>3.25)
    return {key:'W + Spasi',label:'Lompat ke kapal biru',detail:'Di layar sentuh, tahan W lalu ketuk Lompat'};
  if (crew.station !== 'none') {
    if (crew.station === 'helm') {
      return { key: 'A / D', label: 'Putar Kemudi', detail: 'Tekan E untuk lepas kemudi' };
    }
    if (crew.station === 'sail') {
      return { key: 'W/S · A/D', label: 'Tinggi & Sudut Layar', detail: 'Tekan E untuk lepas tali' };
    }
    if (crew.station === 'pump') {
      return { key: 'Spasi / W', label: 'Tahan untuk Memompa Air', detail: 'Tekan E untuk lepas pompa' };
    }
    if (crew.station === 'crows_nest') {
      return { key: 'E', label: 'Turun dari Tiang Pengamat', detail: 'Pantau arah angin & kapal lawan' };
    }
    if (crew.station.startsWith('cannon_')) {
      return { key: 'Spasi', label: 'Tembak Meriam (A/D/W/S Bidik)', detail: 'Tekan E untuk lepas meriam' };
    }
  }

  if (crew.location === 'sea') {
    for (const shipId of ['shipA', 'shipB'] as ShipId[]) {
      const ship = snapshot.ships[shipId];
      if (ship.sinkState === 'sunk') continue;
      const local = worldToLocal(ship, crew.x, crew.y, crew.z);
      const beam = getShipHalfBeam(THREE.MathUtils.clamp(local.z, -14, 14));
      if (Math.abs(local.z) <= SHIP_HALF_LENGTH + 1.5 && Math.abs(local.x) <= beam + 3.2) {
        const isEnemy = ship.team !== crew.team;
        return {
          key: 'E',
          label: isEnemy ? `Naik Boarding ke ${ship.name}` : `Panjat Tangga Penyelamat`,
        };
      }
    }
    return { key: 'WASD', label: 'Berenang Menuju Kapal', detail: 'Dekati lambung lalu tekan E' };
  }

  const ship = snapshot.ships[crew.location];

  const fallen=snapshot.crew.find(b=>b.team===crew.team&&b.down&&beside(crew,b));
  if(fallen)return {key:'E',label:'Tolong '+(fallen.playerName||fallen.name),detail:'Menggunakan 1 obat'};
  if(ship.team!==crew.team){
    if(crew.y<-.95&&ship.leaks.filter(l=>!l.repaired).length>=8)return {key:"·",label:"Batas sabotase tercapai"};
    if(crew.y<-.95)return {key:crew.rest?'…':'E',label:crew.rest?'Jeda '+Math.ceil(crew.rest)+' dtk':'Sabotase',detail:'Berdiri diam selama 4 detik'};
    return {key:'⚑',label:byFlag(crew,ship)?'Pertahankan kemudi':'Rebut kemudi di buritan',detail:'Kuasai selama 10 detik atau turun ke ruang bawah'};
  }
  if(crew.crate){
    if(atDrop(crew))return {key:'E',label:'Bongkar peti',detail:'Distribusikan persediaan ke kapal'};
    const rack=stationAt(crew)?.key==='reserve';
    return {key:rack?'E':'⚑',label:rack?'Kembalikan peti':'Antar peti ke dek utama',detail:crew.y<.95?'Kembali ke tangga tengah dan naik':'Cari rak Bekal di pagar kiri dekat palka'};
  }
  const spot=stationAt(crew);
  if(spot)return {key:'E',label:spot.action,detail:spot.label+' · '+ship.stores[spot.key]+' tersisa'};
  if (crew.carryingPlank) {
    for (const leak of ship.leaks) {
      if (leak.repaired) continue;
      const d = Math.hypot(crew.x - leak.localX, crew.y - leak.localY, crew.z - leak.localZ);
      if (d < 2.6) {
        const pct = Math.round(leak.repairProgress * 100);
        return {
          key: 'E / F',
          label: `Tambal Kebocoran (${pct}%)`,
          detail: 'Tahan F atau tekan E dua kali',
        };
      }
    }
  }

  if (!crew.carryingPlank && ship.plankStock > 0) {
    for (const rack of PLANK_RACKS) {
      const d = Math.hypot(crew.x - rack.x, crew.y - rack.y, crew.z - rack.z);
      if (d < (rack.y<0?1.58:2.2)) {
        return {
          key: 'E',
          label: `Ambil Papan Kayu (${ship.plankStock} tersisa)`,
          detail: 'Bawa ke ruang bilge untuk menambal bocor',
        };
      }
    }
  }

  let bestLabel: string | null = null;
  let bestDist = Infinity;
  for (const st of SHIP_STATIONS) {
    const d = Math.min(
      Math.hypot(crew.x - st.standPosition.x, crew.y - st.standPosition.y, crew.z - st.standPosition.z),
      Math.hypot(crew.x - st.position.x, crew.y - st.position.y, crew.z - st.position.z)
    );
    if (d <= st.radius && d < bestDist) {
      const available =
        (st.id === 'helm' && ship.helmOccupantId === null) ||
        (st.id === 'sail' && ship.sailOccupantId === null) ||
        (st.id === 'pump' && ship.pumpOccupantId === null) ||
        (st.id === 'crows_nest' && ship.crowsNestOccupantId === null) ||
        (st.id.startsWith('cannon_') && ship.cannons[Number(st.id.split('_')[1])]?.occupantId === null);
      if (available) {
        bestDist = d;
        bestLabel = st.label;
      }
    }
  }

  if (bestLabel) {
    return { key: 'E', label: `Gunakan ${bestLabel}` };
  }
  return null;
}

export class WorldController {
  public director = new DirectorRig();
  public nudgeCamera(delta:number){this.director.wheel(delta)}
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  public zoomAt(factor:number,x:number,y:number){
    const box=this.renderer.domElement.getBoundingClientRect();
    this.director.zoomAt(this.camera,this.viewOptions.directorCameraMode,factor,x-box.left-box.width/2,y-box.top-box.height/2,box.height);
  }
  public pan(dx:number,dy:number){
    this.director.pan(this.camera,this.viewOptions.directorCameraMode,dx,dy,this.container.clientHeight);
  }
  private camera: THREE.PerspectiveCamera;
  private auto=true;
  public tier=2;
  public fps=0;
  private frames=0;
  private sample=performance.now();
  private streak=0;
  quality(choice:number){
    this.auto=choice<0;
    this.streak=0;
    this.applyTier(this.auto?(this.isSoftwareGl?0:2):choice);
  }
  private applyTier(n:number){
    this.tier=n;
    const shadow=this.sunLight.shadow;
    const size=Math.min(512<<n,this.renderer.capabilities.maxTextureSize);
    if(shadow.mapSize.x!==size){
      shadow.map?.dispose();shadow.map=null!;
      shadow.mapSize.set(size,size);
    }
    this.renderer.shadowMap.enabled=!this.isSoftwareGl || !this.auto;
    this.sunLight.castShadow=this.renderer.shadowMap.enabled;
    this.rainPoints.geometry.setDrawRange(0,Math.floor(this.rainPoints.geometry.attributes.position.count*[.25,.5,.8,1][n]/2)*2);
    (this.ocean.oceanMesh.material as THREE.ShaderMaterial).uniforms.uDetail.value=n;
    this.resolution();
  }
  private resolution(){
    const pixels=Math.max(1,this.container.clientWidth*this.container.clientHeight);
    const ratio=Math.min(window.devicePixelRatio,[.85,1.2,1.65,2.5][this.tier],Math.sqrt([1,2,3.5,6][this.tier]*1e6/pixels));
    this.renderer.setPixelRatio(this.isSoftwareGl && this.auto ? .72 : ratio);
  }
  private measure(now:number){
    this.frames++;
    if(now-this.sample<2000)return;
    const valid=now-this.sample<3000 && !document.hidden;
    this.fps=Math.round(this.frames*1000/(now-this.sample));this.frames=0;this.sample=now;
    if(!valid || !this.auto || this.isSoftwareGl || this.viewOptions.inLobby)return;
    this.streak=this.fps<29?Math.min(0,this.streak)-1:this.fps>54?Math.max(0,this.streak)+1:0;
    if(this.streak<=-2 || this.streak>=6){
      const tier=THREE.MathUtils.clamp(this.tier+Math.sign(this.streak),0,3);
      if(tier!==this.tier)this.applyTier(tier);
      this.streak=0;
    }
  }
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private envTexture: THREE.Texture;
  private mats: MaterialLibrary;
  private ocean: OceanVisual;
  private ships: Record<ShipId, ShipVisual>;
  private sailors = new Map<string, SailorRig>();
  private projectileMeshes = new Map<string, THREE.Mesh>();
  private projectileGeo: THREE.SphereGeometry;
  private projectileMat: THREE.MeshStandardMaterial;

  // Pre-allocated zero-GC VFX Particle Pool (cannon smoke, muzzle flash, timber splinters, water splashes)
  private fxPool: ActiveParticle[] = [];
  private fxPoolCursor = 0;
  private particleGeo: THREE.IcosahedronGeometry;
  private smokeMat: THREE.MeshStandardMaterial;
  private flashMat: THREE.MeshBasicMaterial;
  private splashMat: THREE.MeshStandardMaterial;
  private splinterMat: THREE.MeshStandardMaterial;
  private rainPoints: THREE.LineSegments;
  private rainMat: THREE.LineBasicMaterial;
  private seenSoundFx = new Set<string>();

  // Smooth 60-120 FPS interpolation caches between 30 Hz server snapshots (mutated in-place, zero GC)
  private smoothShips: Record<ShipId, SmoothShipPose> = {
    shipA: { initialized: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
    shipB: { initialized: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
  };
  private smoothShipObjects: Record<ShipId, ShipState | null> = { shipA: null, shipB: null };
  private smoothCrew = new Map<string, SmoothCrewPose>();
  private smoothCrewObjects = new Map<string, CrewState>();
  private lobbyCrewStates: CrewState[] = [];

  private soundEngine: SoundEngine;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private lastTime = performance.now();
  private lobbyClock = 0;

  private latestSnapshot: RoomSnapshot | null = null;
  private viewOptions: WorldViewOptions = {
    inLobby: true,
    role: 'crew',
    myCrewId: null,
    practiceInspectCamera: false,
    directorCameraMode: 'tactical',
    directorFocusCrewId: 'A_0',
    directorBilgeShip: 'shipA',
    localYaw: 0,
    localPitch: 0,
    orbitYawOffset: 0,
    orbitPitchOffset: 0.25,
  };

  private smoothedCamPos = new THREE.Vector3(0, 7, 23);
  private smoothedCamLook = new THREE.Vector3(0, 3.5, 11);

  constructor(container: HTMLElement, soundEngine: SoundEngine) {
    this.container = container;
    this.soundEngine = soundEngine;
    this.isSoftwareGl = detectSoftwareGl();

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(this.isSoftwareGl ? 0.72 : Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#bfd7e4');
    scene.fog = new THREE.FogExp2('#bfd7e4', 0.0022);
    this.scene = scene;

    // Rich sunlit maritime sky-and-ocean PMREM environment reflection map
    this.envTexture = buildMaritimeEnvMap(renderer);
    scene.environment = this.envTexture;

    const camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.08,
      2300
    );
    this.camera = camera;

    // 3-Point Maritime Cinema Lighting Rig (Warm Sun Key + Cool Sky/Sea Hemisphere + Crisp Back/Rim Bounce)
    const hemiLight = new THREE.HemisphereLight(0x8bc4ec, 0x1e3845, 0.9);
    scene.add(hemiLight);
    this.hemiLight = hemiLight;

    const sunLight = new THREE.DirectionalLight(0xfff0cf, 2.55);
    sunLight.position.set(55, 62, 70);
    sunLight.castShadow = !this.isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 210;
    sunLight.shadow.camera.left = -36;
    sunLight.shadow.camera.right = 36;
    sunLight.shadow.camera.top = 36;
    sunLight.shadow.camera.bottom = -36;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);
    this.sunLight = sunLight;

    const rimLight = new THREE.DirectionalLight(0x90c6e8, 0.65);
    rimLight.position.set(-48, 28, -55);
    scene.add(rimLight);
    this.rimLight = rimLight;

    this.mats = createMaterialLibrary(renderer);
    this.ocean = createOceanAndSky();
    scene.add(this.ocean.skyMesh);
    scene.add(this.ocean.oceanMesh);

    this.ships = {
      shipA: createShipVisual('A', this.mats),
      shipB: createShipVisual('B', this.mats),
    };
    scene.add(this.ships.shipA.root);
    scene.add(this.ships.shipB.root);

    // Build all 8 sculpted organic sailor rigs
    for (const team of ['A', 'B'] as const) {
      for (let i = 0; i < 4; i++) {
        const id = `${team}_${i}`;
        const rig = createSailorRig(team, i, this.mats);
        scene.add(rig.root);
        this.sailors.set(id, rig);
      }
    }

    this.projectileGeo = new THREE.SphereGeometry(0.19, 10, 10);
    this.projectileMat = new THREE.MeshStandardMaterial({
      color: 0x181a1e,
      emissive: 0x451a08,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.9,
    });

    // Particle FX shared geometries & materials
    this.particleGeo = new THREE.IcosahedronGeometry(0.35, 1);
    this.smokeMat = new THREE.MeshStandardMaterial({
      color: 0xd8dce0,
      roughness: 0.96,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xffc864,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.splashMat = new THREE.MeshStandardMaterial({
      color: 0xeaf6fc,
      roughness: 0.35,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.splinterMat = new THREE.MeshStandardMaterial({
      color: 0x8b6238,
      roughness: 0.85,
    });

    // Pre-allocate 96 reusable VFX meshes once so broadsides trigger zero scene.add/remove churn
    for (let i = 0; i < 96; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, this.smokeMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.fxPool.push({
        mesh,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        gravity: 0,
        startScale: 1,
        endScale: 1,
      });
    }

    // Pre-allocate 4 lobby CrewState records (zero per-frame allocations during lobby showcase)
    const lobbyFormation: Array<[number, number, number]> = [
      [-1.85, 12.7, Math.PI + 0.18],
      [-0.62, 12.95, Math.PI + 0.05],
      [0.62, 12.95, Math.PI - 0.06],
      [1.85, 12.7, Math.PI - 0.2],
    ];
    for (let i = 0; i < 4; i++) {
      const rigA = this.sailors.get(`A_${i}`);
      const [fx, fz, fyaw] = lobbyFormation[i];
      this.lobbyCrewStates.push({
        id: `A_${i}`,
        team: 'A',
        slotIndex: i,
        name: rigA ? rigA.archetype.name : `Kru ${i + 1}`,
        playerName: null,
        location: 'shipA',
        x: fx,
        y: DECK_Y.QUARTER,
        z: fz,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: fyaw,
        pitch: 0,
        station: 'none',
        carryingPlank: false, ...freshCrew(),
        isSprinting: false, stamina:100, tired:false,
        isGrounded: true,
        walkPhase: 0,
        walkSpeed: 0,
        actionAnim: 'idle',
        actionProgress: 0,
        boardingTargetShip: null,
      });
    }

    // Atmospheric Sea-Spray / Storm Rain Particle Cloud around Camera
    const rainCount = 800;
    const rainPos = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 6] = (Math.random() - 0.5) * 48;
      rainPos[i * 6 + 1] = Math.random() * 24 - 2;
      rainPos[i * 6 + 2] = (Math.random() - 0.5) * 48;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcfe2ee,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);

    if (!this.isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    window.addEventListener('resize', this.handleResize);
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.quality(-1);
    this.tick();
  }

  public setSnapshot(snapshot: RoomSnapshot | null): void {
    this.latestSnapshot = snapshot;
    this.soundEngine.sync(snapshot,this.viewOptions.role==='director');
    if (snapshot && snapshot.soundEvents.length > 0) {
      this.soundEngine.processEvents(snapshot.soundEvents, this.camera.position);
      this.spawnEventVfx(snapshot.soundEvents);
    }
    if (!snapshot) {
      this.seenSoundFx.clear();
      this.projectileMeshes.forEach(mesh=>this.scene.remove(mesh));
      this.projectileMeshes.clear();
      this.smoothShips.shipA.initialized = false;
      this.smoothShips.shipB.initialized = false;
      this.smoothCrew.clear();
    }
  }

  public updateViewOptions(partial: Partial<WorldViewOptions>): void {
    Object.assign(this.viewOptions, partial);
  }

  public getCanvasElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private spawnEventVfx(events: SoundEvent[]): void {
    for (const ev of events) {
      if (this.seenSoundFx.has(ev.id)) continue;
      this.seenSoundFx.add(ev.id);
      if (this.seenSoundFx.size > 160) {
        const first = this.seenSoundFx.values().next().value;
        if (first) this.seenSoundFx.delete(first);
      }

      if (ev.kind === 'cannon') {
        // Bright brief muzzle flash + billowing white-grey gunpowder smoke plume
        this.spawnParticle(ev.x, ev.y, ev.z, 0, 0.8, 0, 0.22, 0.8, 2.2, 0, this.flashMat);
        for (let i = 0; i < [5,7,10,14][this.tier]; i++) {
          this.spawnParticle(
            ev.x + (Math.random() - 0.5) * 0.6,
            ev.y + (Math.random() - 0.5) * 0.4,
            ev.z + (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 3.8,
            1.2 + Math.random() * 2.4,
            (Math.random() - 0.5) * 3.8,
            1.4 + Math.random() * 0.9,
            0.7,
            3.6,
            -0.35,
            this.smokeMat
          );
        }
      } else if (ev.kind === 'splash') {
        // Tall ocean water geyser spray burst
        for (let i = 0; i < [6,9,14,20][this.tier]; i++) {
          this.spawnParticle(
            ev.x + (Math.random() - 0.5) * 1.1,
            ev.y + 0.2,
            ev.z + (Math.random() - 0.5) * 1.1,
            (Math.random() - 0.5) * 5.2,
            4.5 + Math.random() * 6.5,
            (Math.random() - 0.5) * 5.2,
            1.1 + Math.random() * 0.6,
            0.55,
            2.1,
            11.0,
            this.splashMat
          );
        }
      } else if (ev.kind === 'hit' || ev.kind === 'ram') {
        // Oak wood splinters + impact dust cloud
        for (let i = 0; i < 10; i++) {
          this.spawnParticle(
            ev.x,
            ev.y,
            ev.z,
            (Math.random() - 0.5) * 8.0,
            2.2 + Math.random() * 5.2,
            (Math.random() - 0.5) * 8.0,
            0.95 + Math.random() * 0.5,
            0.35,
            0.12,
            12.0,
            this.splinterMat
          );
        }
        for (let i = 0; i < 5; i++) {
          this.spawnParticle(
            ev.x,
            ev.y,
            ev.z,
            (Math.random() - 0.5) * 3.0,
            1.4 + Math.random() * 1.8,
            (Math.random() - 0.5) * 3.0,
            1.2,
            0.8,
            3.0,
            -0.4,
            this.smokeMat
          );
        }
      }
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    startScale: number,
    endScale: number,
    gravity: number,
    mat: THREE.Material
  ): void {
    const slot = this.fxPool[this.fxPoolCursor];
    this.fxPoolCursor = (this.fxPoolCursor + 1) % this.fxPool.length;

    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.gravity = gravity;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.mesh.material = mat;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.visible = true;
  }

  private updateParticles(dt: number, stormIntensity: number): void {
    for (let i = 0; i < this.fxPool.length; i++) {
      const p = this.fxPool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 2.2;
      p.mesh.rotation.y += dt * 1.7;
      p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, t));
    }

    // Dynamic storm rain & ocean mist streaks around camera
    this.rainMat.opacity = Math.max(0, (stormIntensity - 0.38) * 0.72);
    this.rainPoints.visible = this.rainMat.opacity > 0.02;
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(this.camera.position.x, this.camera.position.y, this.camera.position.z);
      const pos = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.rainPoints.geometry.drawRange.count; i+=2) {
        let ry = pos.getY(i) - dt * (16 + stormIntensity * 12);
        let rx = pos.getX(i) + dt * 4.5 * stormIntensity;
        if (ry < -10) ry += 24;
        if (rx > 24) rx -= 48;
        pos.setXY(i, rx, ry);
        pos.setXYZ(i+1,rx-.12,ry+.55,pos.getZ(i)+.03);
      }
      pos.needsUpdate = true;
    }
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.resolution();
    this.renderer.setSize(w, h);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 12);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.measure(now);
    const view=this.viewOptions;
    this.director.lens(this.camera,!view.inLobby && view.role==='director'?view.directorCameraMode:null,dt);

    if (!this.contextLost) {
      if (this.viewOptions.inLobby || !this.latestSnapshot) {
        this.renderLobbyShowcase(dt);
      } else {
        this.renderLiveMatch(this.latestSnapshot, dt);
      }
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  /**
   * Cinematic Golden-Daylight Lobby Showcase:
   * Frames the 4 organically sculpted sailors (Arun, Banyu, Damar, Raka) standing in relaxed
   * maritime contrapposto on the sunlit oak quarterdeck beside wooden barrels, rope coils,
   * brass binnacle, spoked helm, and full ratline rigging with gleaming GLSL ocean swells behind.
   */
  private renderLobbyShowcase(dt: number): void {
    this.lobbyClock += dt;
    const t = this.lobbyClock;
    this.mats.lightOakDeck.roughness=.92;
    this.mats.lightOakDeck.color.setScalar(1);
    this.rimLight.intensity=.65;
    const storm = 0.12;

    const shipAY = sampleWaveHeight(0, 0, t, storm) - 0.14;
    const shipARoll = Math.sin(t * 0.85) * 0.042;
    const shipAPitch = Math.cos(t * 0.68) * 0.022;

    this.ships.shipA.root.userData.cutaway=this.ships.shipB.root.userData.cutaway=false;
    this.ships.shipA.root.userData.knots=0;
    this.ships.shipB.root.userData.knots=0;
    this.ships.shipA.root.position.set(0, shipAY, 0);
    this.ships.shipA.root.rotation.order = 'YXZ';
    this.ships.shipA.root.rotation.set(shipAPitch, 0, shipARoll);
    this.ships.shipA.leaksGroup.visible = false;
    this.ships.shipB.leaksGroup.visible = false;
    this.ships.shipA.bilgeWaterMesh.visible = false;
    this.ships.shipA.outerCutawayMat.transparent = false;
    this.ships.shipA.outerCutawayMat.opacity = 1;
    this.ships.shipA.outerCutawayMat.depthWrite = true;

    // Gentle wind billow on lobby sails & pennant
    const pPos = this.ships.shipA.pennantMesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      pPos.setZ(i, Math.sin(px * 1.9 - t * 7.5) * 0.14 * (px / 3.8));
    }
    pPos.needsUpdate = true;

    const shipBY = sampleWaveHeight(52, -46, t, storm) - 0.14;
    this.ships.shipB.root.position.set(52, shipBY, -46);
    this.ships.shipB.root.rotation.order = 'YXZ';
    this.ships.shipB.root.rotation.set(Math.sin(t * 0.7) * 0.03, -2.42, Math.cos(t * 0.82) * 0.04);
    this.ships.shipB.bilgeWaterMesh.visible = false;

    // Arrange Arun, Banyu, Damar, Raka across the stern oak deck with natural individual stance & angles
    for (let i = 0; i < 4; i++) {
      const st = this.lobbyCrewStates[i];
      const rigA = this.sailors.get(`A_${i}`);
      if (rigA && st) {
        rigA.root.visible = true;
        if (rigA.root.parent !== this.ships.shipA.root) {
          this.ships.shipA.root.add(rigA.root);
        }
        rigA.root.position.set(st.x, DECK_Y.QUARTER, st.z);
        rigA.root.rotation.set(0, st.yaw, 0);
        updateSailorRigPose(rigA, st, null, t, false, dt);
      }

      const rigB = this.sailors.get(`B_${i}`);
      if (rigB) rigB.root.visible = false;
    }

    // Heroic slightly low-angle three-quarter camera highlighting the 4 sailors, mast rigging & sun-glinting sea
    const sway = Math.sin(t * 0.26) * 0.24;
    const portraitOffset=Math.max(0,2.05/this.camera.aspect-2.05);
    this.camera.position.set(sway, shipAY + DECK_Y.QUARTER + 2.0+portraitOffset*.48, 16.9+portraitOffset);
    this.camera.lookAt(0, shipAY + DECK_Y.QUARTER - 0.46, 11.8);

    this.sunLight.position.set(55, 58, 68);
    this.sunLight.target.position.set(0, 2, 8);
    _shipAPosScratch.x = 0;
    _shipAPosScratch.z = 0;
    _shipBPosScratch.x = 52;
    _shipBPosScratch.z = -46;
    this.ocean.update(
      this.camera.position,
      t,
      storm,
      this.scene,
      this.sunLight,
      this.hemiLight,
      _shipAPosScratch,
      _shipBPosScratch, this.ships.shipA.root, this.ships.shipB.root
    );
    this.updateParticles(dt, storm);
    this.soundEngine.updateAmbience(storm, t);
  }

  private getSmoothedShip(ship: ShipState, dt: number): ShipState {
    const s = this.smoothShips[ship.id];
    if (!s.initialized) {
      s.initialized = true;
      s.x = ship.x;
      s.y = ship.y;
      s.z = ship.z;
      s.yaw = ship.yaw;
      s.pitch = ship.pitch;
      s.roll = ship.roll;
    } else {
      const lam = 15;
      s.x = THREE.MathUtils.damp(s.x, ship.x, lam, dt);
      s.y = THREE.MathUtils.damp(s.y, ship.y, lam, dt);
      s.z = THREE.MathUtils.damp(s.z, ship.z, lam, dt);
      s.yaw = dampAngle(s.yaw, ship.yaw, lam, dt);
      s.pitch = THREE.MathUtils.damp(s.pitch, ship.pitch, lam, dt);
      s.roll = THREE.MathUtils.damp(s.roll, ship.roll, lam, dt);
    }
    let out = this.smoothShipObjects[ship.id];
    if (!out) {
      out = { ...ship };
      this.smoothShipObjects[ship.id] = out;
    } else {
      Object.assign(out, ship);
    }
    out.x = s.x;
    out.y = s.y;
    out.z = s.z;
    out.yaw = s.yaw;
    out.pitch = s.pitch;
    out.roll = s.roll;
    return out;
  }

  private getSmoothedCrew(crew: CrewState, dt: number): CrewState {
    let s = this.smoothCrew.get(crew.id);
    if (!s || s.location !== crew.location) {
      s = {
        initialized: true,
        location: crew.location,
        x: crew.x,
        y: crew.y,
        z: crew.z,
        yaw: crew.yaw,
      };
      this.smoothCrew.set(crew.id, s);
    } else {
      const lam = 18;
      s.x = THREE.MathUtils.damp(s.x, crew.x, lam, dt);
      s.y = THREE.MathUtils.damp(s.y, crew.y, lam, dt);
      s.z = THREE.MathUtils.damp(s.z, crew.z, lam, dt);
      s.yaw = dampAngle(s.yaw, crew.yaw, lam, dt);
    }
    let out = this.smoothCrewObjects.get(crew.id);
    if (!out) {
      out = { ...crew };
      this.smoothCrewObjects.set(crew.id, out);
    } else {
      Object.assign(out, crew);
    }
    out.x = s.x;
    out.y = s.y;
    out.z = s.z;
    out.yaw = s.yaw;
    return out;
  }

  private renderLiveMatch(snap: RoomSnapshot, dt: number): void {
    const opts = this.viewOptions;
    const isDirectorCutaway = opts.role === 'director' && opts.directorCameraMode === 'bilgeCutaway';

    this.ships.shipA.leaksGroup.visible = true;
    this.ships.shipB.leaksGroup.visible = true;
    const smoothShipA = this.getSmoothedShip(snap.ships.shipA, dt);
    const smoothShipB = this.getSmoothedShip(snap.ships.shipB, dt);
    const smoothShipsMap: Record<ShipId, ShipState> = {
      shipA: smoothShipA,
      shipB: smoothShipB,
    };

    // 1. Update both 31m tall ships with buttery interpolated motion
    updateShipVisual(
      this.ships.shipA,
      smoothShipA,
      snap.simTime,
      this.mats,
      isDirectorCutaway && opts.directorBilgeShip === 'shipA'
    );
    updateShipVisual(
      this.ships.shipB,
      smoothShipB,
      snap.simTime,
      this.mats,
      isDirectorCutaway && opts.directorBilgeShip === 'shipB'
    );

    // 2. Determine FPV crew ID (hides ONLY that sailor's head so shoulders/hands stay visible)
    let fpvCrewId: string | null = null;
    if (opts.role === 'crew' && !opts.practiceInspectCamera) {
      fpvCrewId = opts.myCrewId;
    } else if (opts.role === 'director' && opts.directorCameraMode === 'crewPOV') {
      fpvCrewId = snap.crew.find(c=>c.id===opts.directorFocusCrewId)?.id ?? snap.crew[0]?.id ?? null;
    }

    // 3. Position all 8 smoothly interpolated sailors (zero-GC scratch array)
    _smoothCrewScratch.length = 0;
    for (const [id, rig] of this.sailors) {
      rig.root.visible = false;
      if (!snap.crew.some(c => c.id === id)) this.smoothCrew.delete(id);
    }
    for (const rawCrew of snap.crew) {
      const crew = this.getSmoothedCrew(rawCrew, dt);
      _smoothCrewScratch.push(crew);
      const rig = this.sailors.get(crew.id);
      if (!rig) continue;
      rig.root.visible = true;

      if (crew.location === 'sea') {
        if (rig.root.parent !== this.scene) {
          this.scene.add(rig.root);
        }
        rig.root.position.set(crew.x, crew.y, crew.z);
        rig.root.rotation.set(0, crew.yaw, 0);
      } else {
        const shipVis = this.ships[crew.location];
        if (rig.root.parent !== shipVis.root) {
          shipVis.root.add(rig.root);
        }
        rig.root.position.set(crew.x, crew.y, crew.z);
        const displayYaw = crew.id === opts.myCrewId && crew.station === 'none' ? opts.localYaw : crew.yaw;
        rig.root.rotation.set(0, crew.station==='helm'||crew.station==='pump' ? 0 : displayYaw, 0);
      }

      const shipState = crew.location === 'sea' ? null : smoothShipsMap[crew.location];
      updateSailorRigPose(rig, crew, shipState, snap.simTime, crew.id === fpvCrewId, dt);
    }

    // 4. Sync cannonballs (reusing module-scope Set)
    _activeProjIds.clear();
    for (let i = 0; i < snap.projectiles.length; i++) {
      _activeProjIds.add(snap.projectiles[i].id);
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!_activeProjIds.has(id)) {
        this.scene.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }
    for (const proj of snap.projectiles) {
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.projectileGeo, this.projectileMat);
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.projectileMeshes.set(proj.id, mesh);
      }
      mesh.position.set(proj.x, proj.y, proj.z);
    }

    // 5. Update active camera using smooth interpolated ship & crew transforms
    this.updateCamera(smoothShipsMap, _smoothCrewScratch, dt);

    // 6. Keep directional key light & rim light tracking camera cleanly
    const {shipA:a,shipB:b}=smoothShipsMap;
    const overview=opts.role==='director' && ['tactical','overhead'].includes(opts.directorCameraMode);
    const nearest=Math.hypot(this.camera.position.x-a.x,this.camera.position.z-a.z)<Math.hypot(this.camera.position.x-b.x,this.camera.position.z-b.z)?a:b;
    this.sunLight.target.position.set(overview?(a.x+b.x)/2:nearest.x,0,overview?(a.z+b.z)/2:nearest.z);
    const span=overview?THREE.MathUtils.clamp(Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/16)*8+18,36,98):36;
    const sc=this.sunLight.shadow.camera;
    if(sc.right!==span){
      sc.left=sc.bottom=-span;sc.right=sc.top=span;sc.updateProjectionMatrix();
    }
    this.rimLight.position.set(this.camera.position.x - 45, 28, this.camera.position.z - 55);

    // 7. Update GPU GLSL Ocean, Atmospheric Sky, VFX particles & Spatial Sound
    _shipAPosScratch.x = smoothShipA.x;
    _shipAPosScratch.z = smoothShipA.z;
    _shipBPosScratch.x = smoothShipB.x;
    _shipBPosScratch.z = smoothShipB.z;
    this.ocean.update(
      this.camera.position,
      snap.simTime,
      snap.stormIntensity,
      this.scene,
      this.sunLight,
      this.hemiLight,
      _shipAPosScratch,
      _shipBPosScratch, this.ships.shipA.root, this.ships.shipB.root
    );
    this.mats.lightOakDeck.roughness=.92-.58*snap.stormIntensity;
    this.mats.lightOakDeck.color.setScalar(1-.36*snap.stormIntensity);
    this.rimLight.intensity=.24+this.scene.environmentIntensity*.5;
    this.updateParticles(dt, snap.stormIntensity);
    this.soundEngine.updateAmbience(snap.stormIntensity, snap.simTime);
  }

  private updateCamera(
    ships: Record<ShipId, ShipState>,
    crewList: CrewState[],
    dt: number
  ): void {
    const opts = this.viewOptions;

    if (opts.role === 'director') {
      const target = crewList.find(c=>c.id===opts.directorFocusCrewId) ?? crewList[0];
      if(opts.directorCameraMode==='crewPOV' && target){
        this.applyFirstPersonEyeCamera(ships,target,target.yaw,target.pitch);
        return;
      }
      this.director.update(this.camera,opts,ships,target,dt);
      return;
    }

    const myCrew = crewList.find((c) => c.id === opts.myCrewId);
    if (!myCrew) return;

    if (opts.practiceInspectCamera) {
      const ship: ShipState | null = myCrew.location === 'sea' ? null : ships[myCrew.location];
      const basePos = ship
        ? localToWorld(ship, myCrew.x, myCrew.y + 1.15, myCrew.z)
        : { x: myCrew.x, y: myCrew.y + 1.15, z: myCrew.z };
      const yaw = (ship ? ship.yaw : 0) + opts.localYaw + Math.PI;
      const dist = myCrew.y<0?1.45:4.6;
      const elev = myCrew.y<0?.48:1.6 + Math.sin(THREE.MathUtils.clamp(opts.localPitch, -0.5, 0.8)) * 2.2;
      _camTargetPos.set(basePos.x - Math.sin(yaw) * dist, basePos.y + elev, basePos.z - Math.cos(yaw) * dist);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-10 * dt));
      this.camera.lookAt(basePos.x, basePos.y, basePos.z);
      return;
    }

    const useYaw = myCrew.station.startsWith('cannon_') ? myCrew.yaw : opts.localYaw;
    const usePitch = myCrew.station.startsWith('cannon_') ? myCrew.pitch * 0.4 + 0.02 : opts.localPitch;
    this.applyFirstPersonEyeCamera(ships, myCrew, useYaw, usePitch);
  }

  private applyFirstPersonEyeCamera(
    ships: Record<ShipId, ShipState>,
    crew: CrewState,
    localYaw: number,
    localPitch: number
  ): void {
    const rig = this.sailors.get(crew.id);
    const heightScale = rig ? rig.archetype.heightScale : 1.0;
    const eyeHeight = crew.down?.74:CREW_EYE_HEIGHT * heightScale;
    const strideBob =
      crew.actionAnim === 'walk' || crew.actionAnim === 'sprint'
        ? Math.abs(Math.cos(crew.walkPhase)) * 0.032
        : 0;

    if (crew.location === 'sea') {
      this.camera.position.set(crew.x, crew.y + 1.55, crew.z);
      _eulerLocal.set(localPitch, localYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_eulerLocal);
      return;
    }

    const ship = ships[crew.location];
    const fwdX = -Math.sin(localYaw) * 0.08;
    const fwdZ = -Math.cos(localYaw) * 0.08;
    const eyeWorld = localToWorld(ship, crew.x + fwdX, crew.y + eyeHeight + strideBob, crew.z + fwdZ);
    this.camera.position.set(eyeWorld.x, eyeWorld.y, eyeWorld.z);

    // 35% roll/pitch horizon compensation
    const rollFeel = 0.65;
    _eulerShip.set(ship.pitch * rollFeel, ship.yaw, ship.roll * rollFeel, 'YXZ');
    _quatShip.setFromEuler(_eulerShip);

    _eulerLocal.set(localPitch, localYaw, 0, 'YXZ');
    _quatLocal.setFromEuler(_eulerLocal);

    _quatComp.copy(_quatShip).multiply(_quatLocal);
    this.camera.quaternion.copy(_quatComp);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    const geometries = new Set<THREE.BufferGeometry>();
    this.scene.traverse(obj => { if (obj instanceof THREE.Mesh) geometries.add(obj.geometry) });
    geometries.forEach(g => g.dispose());
    this.sailors.forEach((rig) => rig.dispose());
    this.sailors.clear();
    this.envTexture.dispose();
    this.ocean.dispose();
    this.mats.dispose();
    this.projectileGeo.dispose();
    this.projectileMat.dispose();
    this.particleGeo.dispose();
    this.smokeMat.dispose();
    this.flashMat.dispose();
    this.splashMat.dispose();
    this.splinterMat.dispose();
    this.rainPoints.geometry.dispose();
    this.rainMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
