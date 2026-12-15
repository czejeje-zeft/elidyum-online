import {fitHold} from './hold';
import {batchRigidParts} from './batch.ts';
import {refit,fillSail} from './refit';
import * as THREE from 'three';
import {
  DECK_Y,
  PLANK_RACKS,
  RESCUE_LADDERS,
  SHIP_HALF_LENGTH,
  SHIP_STATIONS,
  getShipHalfBeam,
} from '../shared/shipLayout.ts';
import type { LeakPoint, ShipState, TeamId } from '../shared/types.ts';
import type { MaterialLibrary } from './materials.ts';

export interface ShipVisual {
  tops: ReturnType<typeof refit>;
  root: THREE.Group;
  team: TeamId;
  wheelMesh: THREE.Group;
  pumpLever: THREE.Group;
  mainYardGroup: THREE.Group;
  foreYardGroup: THREE.Group;
  mainSailMesh: THREE.Mesh;
  foreSailMesh: THREE.Mesh;
  pennantMesh: THREE.Mesh;
  bilgeWaterMesh: THREE.Mesh;
  cannonBarrels: THREE.Group[];
  outerCutawayShell: THREE.Mesh;
  outerCutawayMat: THREE.MeshStandardMaterial;
  leaksGroup: THREE.Group;
  leakVisuals: Map<string, { group: THREE.Group; jet: THREE.Mesh; patch: THREE.Mesh }>;
}

/** Generates a curved 31m x 8.6m wooden hull shell along getShipHalfBeam(z) with rich sheer & tumblehome. */
function buildHullShellGeometry(
  yBottom: number,
  yTop: number,
  sideSign: -1 | 1,
  inset: number
): THREE.BufferGeometry {
  const zSteps = 28;
  const ySteps = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const t = iz / zSteps;
    const z = -SHIP_HALF_LENGTH + t * (SHIP_HALF_LENGTH * 2);
    const beam = Math.max(0.14, getShipHalfBeam(z) - inset);

    const sheer =
      z > 8.2 ? 1.28 * Math.pow((z - 8.2) / 7.3, 1.15) : z < -10.0 ? 0.95 * Math.pow((-10.0 - z) / 5.5, 1.15) : 0;

    for (let iy = 0; iy <= ySteps; iy++) {
      const v = iy / ySteps;
      const y = yBottom + v * (yTop + sheer - yBottom);
      // Authentic frigate tumblehome cross-section: rounded bilge belly, widest at main deck, gentle inward lean at gunwale
      const curve = 0.56 + 0.48 * Math.sin(v * Math.PI * 0.74);
      const x = sideSign * beam * curve;
      positions.push(x, y, z);
      uvs.push(t * 4.5, v * 1.4);
    }
  }

  const stride = ySteps + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let iy = 0; iy < ySteps; iy++) {
      const a = iz * stride + iy;
      const b = (iz + 1) * stride + iy;
      const c = (iz + 1) * stride + (iy + 1);
      const d = iz * stride + (iy + 1);
      if (sideSign > 0) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a contoured deck floor shaped exactly to getShipHalfBeam(z), with optional central hatch opening. */
function buildDeckFloorGeometry(
  zStart: number,
  zEnd: number,
  y: number,
  inset: number,
  hatchHole?: { halfX: number; zMin: number; zMax: number }
): THREE.BufferGeometry {
  const zSteps = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertCount = 0;

  const addQuad = (x0: number, z0: number, x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) => {
    const base = vertCount;
    positions.push(x0, y, z0, x1, y, z1, x2, y, z2, x3, y, z3);
    uvs.push(x0 * 0.24, z0 * 0.11, x1 * 0.24, z1 * 0.11, x2 * 0.24, z2 * 0.11, x3 * 0.24, z3 * 0.11);
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    vertCount += 4;
  };

  for (let i = 0; i < zSteps; i++) {
    const zA = zStart + (i / zSteps) * (zEnd - zStart);
    const zB = zStart + ((i + 1) / zSteps) * (zEnd - zStart);
    const bA = Math.max(0.2, getShipHalfBeam(zA) - inset);
    const bB = Math.max(0.2, getShipHalfBeam(zB) - inset);

    if (hatchHole && zB > hatchHole.zMin && zA < hatchHole.zMax) {
      addQuad(-bA, zA, -hatchHole.halfX, zA, -hatchHole.halfX, zB, -bB, zB);
      addQuad(hatchHole.halfX, zA, bA, zA, bB, zB, hatchHole.halfX, zB);
    } else {
      addQuad(-bA, zA, bA, zA, bB, zB, -bB, zB);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Ornate wrought-iron & brass ship's oil lantern */
function buildLantern(mats: MaterialLibrary, addLight: boolean): THREE.Group {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.35, 8), mats.castIron);
  post.position.y = -0.25;
  g.add(post);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.18, 6), mats.brass);
  cap.position.y = 0.24;
  g.add(cap);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), mats.brass);
  finial.position.y = 0.35;
  g.add(finial);

  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.095, 0.28, 6), mats.lanternGlow);
  glass.position.y = 0.04;
  g.add(glass);

  // Brass corner ribs on lantern cage
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4), mats.brass);
    rib.position.set(Math.cos(a) * 0.125, 0.04, Math.sin(a) * 0.125);
    g.add(rib);
  }

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.11, 0.07, 6), mats.brass);
  base.position.y = -0.11;
  g.add(base);

  if (addLight) {
    const pl = new THREE.PointLight(0xffb452, 3.2, 18, 1.65);
    pl.position.y = 0.06;
    g.add(pl);
  }
  return g;
}

/** Builds a realistic shroud fan with horizontal ratline rope ladder rungs */
function createShroudRatlines(
  mats: MaterialLibrary,
  sideSign: -1 | 1,
  mastZ: number,
  topY: number,
  baseY: number,
  halfBeam: number
): THREE.Group {
  const g = new THREE.Group();
  const zOffsets = [-0.9, -0.3, 0.3, 0.9];
  const topX = sideSign * 0.32;
  const botX = sideSign * (halfBeam - 0.12);

  // 4 taut vertical standing shroud lines
  for (const zo of zOffsets) {
    const start = new THREE.Vector3(botX, baseY, mastZ + zo);
    const end = new THREE.Vector3(topX, topY, mastZ + zo * 0.3);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, len, 6), mats.rope);
    cyl.position.copy(mid);
    cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(cyl);
  }

  // Horizontal ratline steps climbing up to the crow's nest
  const steps = 16;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = THREE.MathUtils.lerp(botX, topX, t);
    const y = THREE.MathUtils.lerp(baseY, topY, t);
    const width = THREE.MathUtils.lerp(1.85, 0.62, t);
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, width, 5), mats.rope);
    rung.rotation.x = Math.PI / 2;
    rung.position.set(x, y, mastZ);
    g.add(rung);
  }
  return g;
}

export function createShipVisual(team: TeamId, mats: MaterialLibrary): ShipVisual {
  const root = new THREE.Group();
  const sailMat = team === 'A' ? mats.sailTeamA : mats.sailTeamB;
  const crestMat = team === 'A' ? mats.crestTeamA : mats.crestTeamB;
  const teamAccentMat = new THREE.MeshStandardMaterial({
    side:THREE.DoubleSide,
    color: team === 'A' ? 0x992822 : 0x1b5284,
    normalMap: mats.weatheredHull.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.62,
    metalness: 0.08,
  });

  // 1. CURVED HULL SHELL (Port solid + Starboard cutaway-capable for Director Bilge Cutaway)
  const portHullGeo = buildHullShellGeometry(-2.25, 2.32, -1, 0);
  const portHull = new THREE.Mesh(portHullGeo, mats.weatheredHull);
  portHull.castShadow = true;
  portHull.receiveShadow = true;
  root.add(portHull);

  const outerCutawayMat = mats.weatheredHull.clone();
  const stbdHullGeo = buildHullShellGeometry(-2.25, 2.32, 1, 0);
  const outerCutawayShell = new THREE.Mesh(stbdHullGeo, outerCutawayMat);
  outerCutawayShell.castShadow = true;
  outerCutawayShell.receiveShadow = true;
  root.add(outerCutawayShell);

  // Heavy Oak Keel, Cutwater Bow Stem & Decorative Gold/Team Hull Wale Rubbing Strake
  const keel = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 29.4), mats.darkTrimWood);
  keel.position.set(0, -2.15, 0);
  root.add(keel);

  const bowStem = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.4, 1.3), mats.darkTrimWood);
  bowStem.position.set(0, 0.55, -15.4);
  bowStem.rotation.x = 0.28;
  bowStem.castShadow = true;
  root.add(bowStem);

  // Carved brass figurehead finial at the bow knee
  const figurehead = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.35, 8), mats.brass);
  figurehead.rotation.x = -Math.PI / 2 + 0.3;
  figurehead.position.set(0, 2.15, -16.25);
  root.add(figurehead);

  // Ornate Stern Transom with Captain's Leaded Gallery Windows & Moldings!
  const transom = new THREE.Mesh(new THREE.BoxGeometry(6.7, 5.1, 0.48), mats.weatheredHull);
  transom.position.set(0, 1.5, 15.35);
  transom.castShadow = true;
  root.add(transom);

  // Glowing stern cabin gallery windows framed in carved brass trim
  for (let w = -2; w <= 2; w++) {
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.12), mats.brass);
    winFrame.position.set(w * 1.12, 1.55, 15.6);
    root.add(winFrame);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 1.0), mats.galleryWindow);
    pane.position.set(w * 1.12, 1.55, 15.67);
    root.add(pane);
  }

  // Ornate Quarterdeck Taffrail & Carved Wooden Balusters along Stern Edge
  const sternBanner = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.48, 0.55), teamAccentMat);
  sternBanner.position.set(0, 3.65, 15.35);
  root.add(sternBanner);

  const sternCrest = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), crestMat);
  sternCrest.position.set(0, 2.8, 15.63);
  root.add(sternCrest);

  for (let bx = -2.8; bx <= 2.8; bx += 0.56) {
    const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.92, 8), mats.darkTrimWood);
    baluster.position.set(bx, DECK_Y.QUARTER + 0.46, 15.1);
    root.add(baluster);
  }
  const taffrailCap = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.14, 0.28), mats.darkTrimWood);
  taffrailCap.position.set(0, DECK_Y.QUARTER + 0.96, 15.1);
  root.add(taffrailCap);

  // Bowsprit + Jibboom + Bobstay Chain
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.3, 8.8, 12), mats.darkTrimWood);
  bowsprit.rotation.x = Math.PI / 2 - 0.26;
  bowsprit.position.set(0, 3.3, -18.2);
  bowsprit.castShadow = true;
  root.add(bowsprit);

  // 2. DECK FLOORS, TIMBER BULWARK RIBS & COMPANIONWAY STAIRS
  const bilgeFloor = new THREE.Mesh(buildDeckFloorGeometry(-8.8, 8.2, DECK_Y.BILGE, 1.05), mats.wetBilgeWood);
  bilgeFloor.receiveShadow = true;
  root.add(bilgeFloor);

  // Structural Curved Oak Hull Ribs inside Bilge & Main Deck Bulwark Knees
  for (let rz = -8.0; rz <= 7.6; rz += 2.2) {
    const halfB = Math.max(1.2, getShipHalfBeam(rz) - 1.05);
    for (const s of [-1, 1]) {
      const bilgeRib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.9, 0.24), mats.darkTrimWood);
      bilgeRib.position.set(s * halfB, DECK_Y.BILGE + 1.4, rz);
      bilgeRib.rotation.z = s * -0.14;
      root.add(bilgeRib);

      // Upper bulwark oak knee posts along main deck gunwales
      const topBeam = Math.max(1.2, getShipHalfBeam(rz) - 0.32);
      const knee = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.18), mats.darkTrimWood);
      knee.position.set(s * topBeam, DECK_Y.MAIN + 0.56, rz);
      knee.castShadow = true;
      root.add(knee);
    }
  }

  // Main Deck (sunlit golden oak with central bilge hatch cutout)
  const mainDeck = new THREE.Mesh(
    buildDeckFloorGeometry(-11.2, 9.2, DECK_Y.MAIN, 0.32, { halfX: 1.25, zMin: 4.2, zMax: 7.8 }),
    mats.lightOakDeck
  );
  mainDeck.receiveShadow = true;
  root.add(mainDeck);

  // Beveled Hatchway Coaming Timber + Handrail Posts framing the Bilge Stairs
  const hatchFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 3.85), mats.darkTrimWood);
  hatchFrameL.position.set(-1.32, DECK_Y.MAIN + 0.21, 6.0);
  hatchFrameL.castShadow = true;
  root.add(hatchFrameL);
  const hatchFrameR = hatchFrameL.clone();
  hatchFrameR.position.x = 1.32;
  root.add(hatchFrameR);
  const hatchFrameFront = new THREE.Mesh(new THREE.BoxGeometry(2.88, 0.42, 0.24), mats.darkTrimWood);
  hatchFrameFront.position.set(0, DECK_Y.MAIN + 0.21, 4.1);
  hatchFrameFront.castShadow = true;
  root.add(hatchFrameFront);

  // Wide Central Bilge Companionway Stairs (width 2.2m so two sailors pass smoothly)
  const bilgeStepCount = 10;
  for (let i = 0; i < bilgeStepCount; i++) {
    const t = i / (bilgeStepCount - 1);
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.13, 0.42), mats.lightOakDeck);
    step.position.set(0, DECK_Y.BILGE + t * (DECK_Y.MAIN - DECK_Y.BILGE), 4.35 + t * 3.3);
    step.receiveShadow = true;
    step.castShadow = true;
    root.add(step);
  }

  // Quarterdeck & Forecastle Floors
  const quarterDeck = new THREE.Mesh(buildDeckFloorGeometry(9.0, 15.2, DECK_Y.QUARTER, 0.35), mats.lightOakDeck);
  quarterDeck.receiveShadow = true;
  root.add(quarterDeck);

  const forecastle = new THREE.Mesh(buildDeckFloorGeometry(-14.8, -11.4, DECK_Y.FORECASTLE, 0.35), mats.lightOakDeck);
  forecastle.receiveShadow = true;
  root.add(forecastle);

  // Quarterdeck Panelled Bulkhead with Cabin Doors & Twin Wide Side Stairs
  const qBulkhead = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.38, 0.32), mats.weatheredHull);
  qBulkhead.position.set(0, DECK_Y.MAIN + 0.68, 9.0);
  qBulkhead.castShadow = true;
  root.add(qBulkhead);

  // Double Captain's Cabin Door with Brass Handles at center of Quarterdeck Bulkhead
  const cabinDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.24, 0.36), mats.darkTrimWood);
  cabinDoorFrame.position.set(0, DECK_Y.MAIN + 0.62, 8.98);
  root.add(cabinDoorFrame);
  for (const s of [-0.14, 0.14]) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mats.brass);
    knob.position.set(s, DECK_Y.MAIN + 0.64, 8.78);
    root.add(knob);
  }

  // Quarterdeck Front Balustrade Rail (keeps stern deck visually rich)
  const qRail = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.1, 0.14), mats.darkTrimWood);
  qRail.position.set(0, DECK_Y.QUARTER + 0.85, 9.1);
  root.add(qRail);
  for (const rx of [-1.1, -0.55, 0, 0.55, 1.1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.85, 8), mats.darkTrimWood);
    post.position.set(rx, DECK_Y.QUARTER + 0.42, 9.1);
    root.add(post);
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.13, 0.42), mats.lightOakDeck);
      step.position.set(side * 2.1, DECK_Y.MAIN + t * (DECK_Y.QUARTER - DECK_Y.MAIN), 7.1 + t * 2.0);
      step.receiveShadow = true;
      step.castShadow = true;
      root.add(step);
    }
  }

  // Forecastle Wide Ramp
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.13, 0.38), mats.lightOakDeck);
    step.position.set(0, DECK_Y.MAIN + t * (DECK_Y.FORECASTLE - DECK_Y.MAIN), -10.1 - t * 1.4);
    step.receiveShadow = true;
    root.add(step);
  }

  // Beveled Gunwale Top Cap Rails (accented with team trim)
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 20.4), mats.darkTrimWood);
    rail.position.set(s * 4.02, 2.34, -0.5);
    rail.castShadow = true;
    root.add(rail);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 21.2), teamAccentMat);
    stripe.position.set(s * 4.18, 2.08, -0.5);
    root.add(stripe);

    // Quarterdeck side railings
    const qSideRail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 6.2), mats.darkTrimWood);
    qSideRail.position.set(s * 3.55, DECK_Y.QUARTER + 0.96, 12.1);
    root.add(qSideRail);
  }

  // Hanging Cast-Iron Bow Anchor on Port Cathead
  const anchorGroup = new THREE.Group();
  anchorGroup.position.set(-2.55, 1.8, -12.6);
  const anchorShank = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.8, 8), mats.castIron);
  anchorGroup.add(anchorShank);
  const anchorStock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.35), mats.darkTrimWood);
  anchorStock.position.y = 0.72;
  anchorGroup.add(anchorStock);
  const anchorFluke = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.075, 6, 12, Math.PI), mats.castIron);
  anchorFluke.rotation.z = Math.PI;
  anchorFluke.position.y = -0.35;
  anchorGroup.add(anchorFluke);
  root.add(anchorGroup);

  // 4. TALL MASTS, CROW'S NEST, FULL RATLINE RIGGING & HIGH-SEGMENT BILLOWING SAILS
  const mainMast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.44, 19.2, 16), mats.darkTrimWood);
  mainMast.position.set(0, DECK_Y.MAIN + 9.4, -1.2);
  mainMast.castShadow = true;
  root.add(mainMast);

  // Iron mast bands & belaying pin fife-rail around main mast
  for (const bandY of [2.4, 5.2, 8.6, 12.2]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.42 - bandY * 0.01, 0.42 - bandY * 0.01, 0.14, 16), mats.castIron);
    band.position.set(0, DECK_Y.MAIN + bandY, -1.2);
    root.add(band);
  }

  const foreMast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, 15.2, 14), mats.darkTrimWood);
  foreMast.position.set(0, DECK_Y.MAIN + 7.5, -9.2);
  foreMast.castShadow = true;
  root.add(foreMast);

  // Crow's Nest Basket at y = 11.4m with timber support crosstrees
  const nestFloor = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.08, 0.2, 14), mats.lightOakDeck);
  nestFloor.position.set(0, DECK_Y.CROWS_NEST - 0.08, -1.2);
  nestFloor.castShadow = true;
  root.add(nestFloor);
  const nestRim = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.24, 0.98, 14, 1, true), mats.weatheredHull);
  nestRim.position.set(0, DECK_Y.CROWS_NEST + 0.44, -1.2);
  root.add(nestRim);

  // Full Shroud & Ratline Rope Ladders flanking both masts!
  root.add(createShroudRatlines(mats, -1, -1.2, DECK_Y.CROWS_NEST - 0.1, 2.3, 4.05));
  root.add(createShroudRatlines(mats, 1, -1.2, DECK_Y.CROWS_NEST - 0.1, 2.3, 4.05));
  root.add(createShroudRatlines(mats, -1, -9.2, 10.6, 2.3, 3.1));
  root.add(createShroudRatlines(mats, 1, -9.2, 10.6, 2.3, 3.1));

  // Standing Fore-and-Aft Stay Ropes connecting Bowsprit <-> Foremast <-> Main Mast <-> Stern
  const stayPairs: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(0, 4.1, -21.5), new THREE.Vector3(0, 14.5, -9.2)],
    [new THREE.Vector3(0, 14.8, -9.2), new THREE.Vector3(0, 18.8, -1.2)],
    [new THREE.Vector3(0, 18.8, -1.2), new THREE.Vector3(3.55, DECK_Y.QUARTER + 0.9, 15.0)],
    [new THREE.Vector3(0, 18.8, -1.2), new THREE.Vector3(-3.55, DECK_Y.QUARTER + 0.9, 15.0)],
  ];
  for (const [p0, p1] of stayPairs) {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), mats.rope);
    stay.position.addVectors(p0, p1).multiplyScalar(0.5);
    stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    root.add(stay);
  }

  // Main Yardarm + High-Segment Curved Billowing Main Sail
  const mainYardGroup = new THREE.Group();
  mainYardGroup.position.set(0, 14.0, -1.2);
  root.add(mainYardGroup);

  const mainYard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 13.0, 12), mats.darkTrimWood);
  mainYard.rotation.z = Math.PI / 2;
  mainYard.castShadow = true;
  mainYardGroup.add(mainYard);

  const mainSailGeo = new THREE.PlaneGeometry(11.6, 8.2, 18, 12);
  const posAttr = mainSailGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const nx = vx / 5.8;
    const ny = vy / 4.1;
    const billow = -1.22 * (1 - nx * nx * 0.42) * (1 - ny * ny * 0.78);
    const pleat = Math.sin(vx * 2.1) * 0.045 * (1 - Math.abs(ny));
    posAttr.setZ(i, billow + pleat);
  }
  mainSailGeo.computeVertexNormals();
  mainSailGeo.translate(0, -4.1, 0);
  const mainSailMesh = new THREE.Mesh(mainSailGeo, sailMat);
  mainSailMesh.position.set(0, -0.1, -0.26);
  mainSailMesh.castShadow = true;
  mainYardGroup.add(mainSailMesh);

  // Fore Yardarm + Fore Sail
  const foreYardGroup = new THREE.Group();
  foreYardGroup.position.set(0, 11.8, -9.2);
  root.add(foreYardGroup);

  const foreYard = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 10.0, 10), mats.darkTrimWood);
  foreYard.rotation.z = Math.PI / 2;
  foreYardGroup.add(foreYard);

  const foreSailGeo = new THREE.PlaneGeometry(8.8, 6.4, 14, 10);
  const fPos = foreSailGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const vx = fPos.getX(i);
    const vy = fPos.getY(i);
    const nx = vx / 4.4;
    const ny = vy / 3.2;
    fPos.setZ(i, -0.92 * (1 - nx * nx * 0.42) * (1 - ny * ny * 0.78) + Math.sin(vx * 2.3) * 0.035);
  }
  foreSailGeo.computeVertexNormals();
  foreSailGeo.translate(0, -3.2, 0);
  const foreSailMesh = new THREE.Mesh(foreSailGeo, sailMat);
  foreSailMesh.position.set(0, -0.1, -0.26);
  foreSailMesh.castShadow = true;
  foreYardGroup.add(foreSailMesh);

  // Fluttering Team Pennant Flag atop Main Mast
  const pennantGeo = new THREE.PlaneGeometry(3.8, 0.9, 10, 2);
  pennantGeo.translate(1.9, 0, 0);
  const pennantMesh = new THREE.Mesh(pennantGeo, teamAccentMat);
  pennantMesh.position.set(0, 19.68, -1.2);
  pennantMesh.rotation.y = -Math.PI / 2;
  root.add(pennantMesh);

  // 5. INTERACTIVE FUNCTIONAL STATIONS
  // 5a. Ornate Ship's Wheel (Helm) + Glowing Brass Binnacle Compass
  const helmStand = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.99, 0.62), mats.darkTrimWood);
  helmStand.position.set(0, DECK_Y.QUARTER + 0.495, 11.48);
  helmStand.castShadow = true;
  root.add(helmStand);

  const wheelMesh = new THREE.Group();
  wheelMesh.position.set(0, DECK_Y.QUARTER + 0.96, 11.82);
  wheelMesh.scale.setScalar(0.72);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.05, 10, 24), mats.lightOakDeck);
  wheelRim.castShadow = true;
  wheelMesh.add(wheelRim);
  const wheelInnerRing = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.018, 6, 20), mats.brass);
  wheelMesh.add(wheelInnerRing);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.18, 12), mats.brass);
  wheelHub.rotation.x = Math.PI / 2;
  wheelMesh.add(wheelHub);
  for (let sp = 0; sp < 8; sp++) {
    const a = (sp * Math.PI) / 4;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 1.44, 8), mats.lightOakDeck);
    spoke.rotation.z = a;
    wheelMesh.add(spoke);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), mats.brass);
    tip.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
    wheelMesh.add(tip);
  }
  root.add(wheelMesh);

  const binnacleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.88, 12), mats.darkTrimWood);
  binnacleBase.position.set(0, DECK_Y.QUARTER + 0.44, 10.68);
  binnacleBase.castShadow = true;
  root.add(binnacleBase);
  const binnacleDome = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), mats.brass);
  binnacleDome.position.set(0, DECK_Y.QUARTER + 0.88, 10.68);
  root.add(binnacleDome);
  const compassGlow = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), mats.lanternGlow);
  compassGlow.position.set(0, DECK_Y.QUARTER + 0.94, 10.87);
  root.add(compassGlow);

  // 5b. Brass & Oak Bilge Pump at (0, 1.15, 2.5)
  const pumpBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.18, 12), mats.barrelWood);
  pumpBase.position.set(0, DECK_Y.MAIN + 0.59, 2.5);
  pumpBase.castShadow = true;
  root.add(pumpBase);
  const pumpCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.14, 12), mats.brass);
  pumpCollar.position.set(0, DECK_Y.MAIN + 1.1, 2.5);
  root.add(pumpCollar);
  const pumpSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.55, 8), mats.castIron);
  pumpSpout.rotation.z = Math.PI / 2 + 0.25;
  pumpSpout.position.set(-0.36, DECK_Y.MAIN + 0.82, 2.5);
  root.add(pumpSpout);

  const pumpLever = new THREE.Group();
  pumpLever.position.set(0, DECK_Y.MAIN + 1.16, 2.5);
  const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, .88, 8), mats.castIron);
  leverArm.rotation.x = Math.PI / 2;
  leverArm.position.z = .06;
  pumpLever.add(leverArm);
  const leverHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.76, 8), mats.lightOakDeck);
  leverHandle.rotation.z = Math.PI / 2;
  leverHandle.position.z = .50;
  pumpLever.add(leverHandle);
  root.add(pumpLever);

  // 5c. Sail Halyard Winch at Main Mast base
  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.05, 12), mats.rope);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, DECK_Y.MAIN + 0.82, -0.52);
  winchDrum.castShadow = true;
  root.add(winchDrum);
  for (const sx of [-0.56, 0.56]) {
    const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.02, 0.28), mats.darkTrimWood);
    stanchion.position.set(sx, DECK_Y.MAIN + 0.51, -0.52);
    root.add(stanchion);
  }

  // 5d. Plank Supply Racks (Main Deck & Bilge)
  for (const rackPos of PLANK_RACKS) {
    const rackGroup = new THREE.Group();
    rackGroup.position.set(rackPos.x, rackPos.y+.25, rackPos.z);
    rackGroup.rotation.y=Math.PI/2;
    for(const x of [-.42,.42]){
      const brace=new THREE.Mesh(new THREE.BoxGeometry(.08,.63,.44),mats.darkTrimWood);
      brace.position.set(x,.25,0);rackGroup.add(brace);
    }
    for (let k = 0; k < 6; k++) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.068, 0.24), mats.plankOak);
      board.position.set(0, 0.07 + k * 0.075, (k % 2) * 0.06);
      board.rotation.y = (k - 2.5) * 0.035;
      board.castShadow = true;
      rackGroup.add(board);
    }
    root.add(rackGroup);
  }

  // 5e. 6 Detailed Broadside Cannons (3 Port, 3 Starboard) with Stacked Cannonballs
  const cannonBarrels: THREE.Group[] = [];
  const ballGeo = new THREE.SphereGeometry(0.085, 8, 8);
  for (let i = 0; i < 6; i++) {
    const def = SHIP_STATIONS.find((s) => s.id === `cannon_${i}`)!;
    const sideSign = i < 3 ? -1 : 1;
    const cGroup = new THREE.Group();
    cGroup.position.set(def.position.x, DECK_Y.MAIN, def.position.z);

    // Stepped Naval Gun Carriage Cheeks
    for (const wz of [-0.28, 0.28]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.54, 0.12), mats.darkTrimWood);
      cheek.position.set(0, 0.34, wz);
      cheek.castShadow = true;
      cGroup.add(cheek);
    }
    const transomBed = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.16, 0.52), mats.darkTrimWood);
    transomBed.position.y = 0.24;
    cGroup.add(transomBed);

    for (const wx of [-0.38, 0.38]) {
      for (const wz of [-0.38, 0.38]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10), mats.castIron);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.16, wz);
        cGroup.add(wheel);
      }
    }

    // Small pyramid of 4 iron cannonballs beside carriage
    const shotTray = new THREE.Group();
    shotTray.position.set(-sideSign * 0.22, 0.085, 0.72);
    for (const [bx, by, bz] of [
      [-0.09, 0, -0.09],
      [0.09, 0, -0.09],
      [0, 0, 0.09],
      [0, 0.14, 0],
    ]) {
      const ball = new THREE.Mesh(ballGeo, mats.castIron);
      ball.position.set(bx, by, bz);
      shotTray.add(ball);
    }
    cGroup.add(shotTray);

    // Swiveling Sculpted Tapered Cast-Iron Barrel with Cascabel Knob & Brass Muzzle Ring
    const barrelPivot = new THREE.Group();
    barrelPivot.position.set(0, 0.68, 0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1.92, 14), mats.castIron);
    barrel.rotation.z = sideSign * (Math.PI / 2);
    barrel.position.x = sideSign * 0.42;
    barrel.castShadow = true;
    barrelPivot.add(barrel);

    const cascabel = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.castIron);
    cascabel.position.x = -sideSign * 0.56;
    barrelPivot.add(cascabel);

    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.036, 8, 14), mats.brass);
    muzzleRing.rotation.y = Math.PI / 2;
    muzzleRing.position.x = sideSign * 1.32;
    barrelPivot.add(muzzleRing);

    const breechRing = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.025, 6, 14), mats.brass);
    breechRing.rotation.y = Math.PI / 2;
    breechRing.position.x = -sideSign * 0.35;
    barrelPivot.add(breechRing);

    cGroup.add(barrelPivot);
    root.add(cGroup);
    cannonBarrels.push(barrelPivot);
  }

  // 5f. Hanging Rope Rescue/Boarding Ladders on both hull flanks
  for (const lad of RESCUE_LADDERS) {
    const ladGroup = new THREE.Group();
    ladGroup.position.set(lad.x, DECK_Y.MAIN - 0.08, lad.z);
    for (const rz of [-0.28, 0.28]) {
      const ropeLine = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.9, 6), mats.rope);
      ropeLine.position.set(0, -1.25, rz);
      ladGroup.add(ropeLine);
    }
    for (let r = 0; r < 6; r++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 6), mats.lightOakDeck);
      rung.rotation.x = Math.PI / 2;
      rung.position.set(0, -0.25 - r * 0.42, 0);
      ladGroup.add(rung);
    }
    root.add(ladGroup);
  }

  // 6. WARM OIL LANTERNS (Guiding landmarks: Stern, Hatch/Pump, Bilge Hold)
  const sternLantern = buildLantern(mats, true);
  sternLantern.position.set(-2.85, DECK_Y.QUARTER + 1.95, 15.1);
  root.add(sternLantern);

  const pumpLantern = buildLantern(mats, true);
  pumpLantern.position.set(3.54, DECK_Y.MAIN + 1.55, 4.1);
  root.add(pumpLantern);

  for(const [x,z,y,h] of [[-2.85,15.1,2.45,1.95],[3.54,4.1,1.15,1.55]]){
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.047,.085,h-.28,9),mats.darkTrimWood);
    pole.position.set(x,y+(h-.28)*.5,z);root.add(pole);
  }
  const bilgeLantern = buildLantern(mats, true);
  bilgeLantern.position.set(-2.24, DECK_Y.BILGE + 2.25, -0.88);
  root.add(bilgeLantern);
  const foreLight=buildLantern(mats,true);
  foreLight.position.set(2.24,DECK_Y.BILGE+2.25,-3.55);root.add(foreLight);
  for(const l of [bilgeLantern,foreLight]){
    l.children[0].visible=false;
    const hook=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,.18,6),mats.brass);
    hook.position.y=.38;l.add(hook);
  }
  const hold=fitHold(root,mats);
  const lamps=[bilgeLantern,foreLight];
  const glows=lamps.map(l=>l.children.find(c=>(c as THREE.Mesh).material===mats.lanternGlow)!);
  const lights=lamps.map(l=>l.children.find(c=>c instanceof THREE.PointLight) as THREE.PointLight);
  root.userData.hold=(s:ShipState,t:number,cut:boolean)=>{
    hold.update(s,cut);
    for(let i=0;i<2;i++){
      lamps[i].rotation.z=-s.roll*.8+Math.sin(t*2.4+i)*.05;
      lights[i].intensity=s.stores.light>0?7+.45*Math.sin(t*7+i):0;
      glows[i].visible=s.stores.light>0;
    }
  };

  // 7. RISING INTERIOR BILGE WATER SURFACE
  const bilgeWaterGeo = new THREE.PlaneGeometry(5.8, 16.4, 8, 14);
  bilgeWaterGeo.rotateX(-Math.PI / 2);
  const bilgeWaterMesh = new THREE.Mesh(bilgeWaterGeo, mats.bilgeWater);
  bilgeWaterMesh.position.set(0, DECK_Y.BILGE, -0.3);
  bilgeWaterMesh.renderOrder = 4;
  root.add(bilgeWaterMesh);

  const leaksGroup = new THREE.Group();
  root.add(leaksGroup);

  const tops=refit(root,mats,teamAccentMat,mainYardGroup,foreYardGroup);
  tops.top.scale.y=4.2;tops.front.scale.y=2.8;
  batchRigidParts(root, [...hold.dynamic,tops.top,tops.front,mainSailMesh, foreSailMesh, pennantMesh, bilgeWaterMesh, outerCutawayShell]);
  return {
    root,
    team,
    tops, wheelMesh,
    pumpLever,
    mainYardGroup,
    foreYardGroup,
    mainSailMesh,
    foreSailMesh,
    pennantMesh,
    bilgeWaterMesh,
    cannonBarrels,
    outerCutawayShell,
    outerCutawayMat,
    leaksGroup,
    leakVisuals: new Map(),
  };
}

const leakJetMat = new THREE.MeshPhysicalMaterial({
  color: 0x7fd8f0,
  emissive: 0x165e75,
  emissiveIntensity: 0.4,
  roughness: 0.14,
  clearcoat: 0.9,
  transparent: true,
  opacity: 0.84,
});

const leakHoleMat = new THREE.MeshBasicMaterial({ color: 0x07090b });

/**
 * Syncs ship mesh transform, wheel spin, pump bar, sails, fluttering pennant,
 * cannons, bilge water slosh, hull leaks, and Director cutaway transparency.
 */
export function updateShipVisual(
  visual: ShipVisual,
  ship: ShipState,
  time: number,
  mats: MaterialLibrary,
  bilgeCutawayActive: boolean
): void {
  visual.root.userData.hold(ship,time,bilgeCutawayActive);
  visual.root.userData.knots=ship.speedKnots;
  visual.root.position.set(ship.x, ship.y, ship.z);
  visual.root.rotation.order = 'YXZ';
  visual.root.rotation.set(ship.pitch, ship.yaw, ship.roll);

  visual.wheelMesh.rotation.z = -ship.wheelSpin;
  visual.pumpLever.rotation.x = Math.sin(ship.pumpPhase) * 0.44;

  const sailYaw = ship.sailAngle * 0.72;
  visual.mainYardGroup.rotation.y = sailYaw;
  visual.foreYardGroup.rotation.y = sailYaw;
  const hScale = Math.max(0.08, ship.sailHeight);
  const windPuff = 0.88 + Math.sin(time * 2.5 + (ship.id === 'shipA' ? 0 : 1.7)) * 0.09;
  visual.mainSailMesh.scale.set(1, hScale, windPuff);
  visual.foreSailMesh.scale.set(1, hScale, windPuff);
  visual.tops.top.scale.y=4.2*Math.sqrt(hScale);
  visual.tops.front.scale.y=2.8*Math.sqrt(hScale);
  const gust=.4+Math.min(1,Math.abs(ship.speedKnots)*.12);
  fillSail(visual.mainSailMesh,time,gust);
  fillSail(visual.foreSailMesh,time+.3,gust);
  fillSail(visual.tops.front,time+.7,gust*.45);
  fillSail(visual.tops.top,time+.4,gust*.45);

  // Gentle wind flutter on masthead pennant
  const pPos = visual.pennantMesh.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    const px = pPos.getX(i);
    pPos.setZ(i, Math.sin(px * 1.9 - time * 8.5) * 0.14 * (px / 3.8));
  }
  pPos.needsUpdate = true;

  for (let i = 0; i < 6; i++) {
    const c = ship.cannons[i];
    const barrel = visual.cannonBarrels[i];
    if (!c || !barrel) continue;
    const sideSign = i < 3 ? -1 : 1;
    barrel.rotation.y = c.aimYaw;
    barrel.rotation.z = sideSign * c.aimPitch;
  }

  // Rising bilge water surface with gentle sloshing tilt
  visual.root.userData.cutaway=bilgeCutawayActive;
  visual.bilgeWaterMesh.visible = ship.bilgeWater > 0.2;
  visual.bilgeWaterMesh.position.y = ship.bilgeWaterLevelY + Math.sin(time * 3.1) * 0.03;
  visual.bilgeWaterMesh.rotation.z = -ship.roll * 0.35;

  if (bilgeCutawayActive) {
    visual.outerCutawayMat.transparent = true;
    visual.outerCutawayMat.opacity = 0.14;
    visual.outerCutawayMat.depthWrite = false;
  } else {
    visual.outerCutawayMat.transparent = false;
    visual.outerCutawayMat.opacity = 1.0;
    visual.outerCutawayMat.depthWrite = true;
  }

  // Dynamic hull leaks & nailed oak plank patches
  const activeIds = new Set(ship.leaks.map((l) => l.id));
  for (const [id, entry] of visual.leakVisuals.entries()) {
    if (!activeIds.has(id)) {
      visual.leaksGroup.remove(entry.group);
      entry.group.traverse(node => { if (node instanceof THREE.Mesh) node.geometry.dispose() });
      visual.leakVisuals.delete(id);
    }
  }

  for (const leak of ship.leaks) {
    let entry = visual.leakVisuals.get(leak.id);
    if (!entry) {
      entry = createLeakVisual(leak, mats);
      visual.leaksGroup.add(entry.group);
      visual.leakVisuals.set(leak.id, entry);
    }
    entry.jet.visible = !leak.repaired;
    entry.patch.visible = leak.repaired || leak.repairProgress > 0.25;
    if (!leak.repaired) {
      const pulse = 0.88 + Math.sin(time * 14 + leak.localZ) * 0.18;
      entry.jet.scale.set(pulse*(1-.7*leak.repairProgress),1,pulse);
      for(let j=0;j<entry.jet.children.length;j++){
        const drop=entry.jet.children[j], t=(time*1.84+j*.163)%1;
        drop.position.set((leak.localX<0?1:-1)*(.22+t*1.45),-.9*t*t+.18*t,.16*Math.sin(4*j+time*2)*t);
        drop.scale.setScalar(1-t*.67);
      }
    }
  }
}

function createLeakVisual(
  leak: LeakPoint,
  mats: MaterialLibrary
): { group: THREE.Group; jet: THREE.Mesh; patch: THREE.Mesh } {
  const group = new THREE.Group();
  group.position.set(leak.localX, leak.localY, leak.localZ);
  const inwardDir = leak.localX < 0 ? 1 : -1;

  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10), leakHoleMat);
  hole.rotation.y = inwardDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  hole.position.x = inwardDir * 0.04;
  group.add(hole);

  const stream=new THREE.QuadraticBezierCurve3(new THREE.Vector3(),new THREE.Vector3(.78*inwardDir,.08,0),new THREE.Vector3(1.42*inwardDir,-.78,0));
  const jet=new THREE.Mesh(new THREE.TubeGeometry(stream,12,.078,7,false),leakJetMat);
  const dropGeo=new THREE.SphereGeometry(.045,6,4);
  for(let i=0;i<7;i++)jet.add(new THREE.Mesh(dropGeo,leakJetMat));
  group.add(jet);

  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.42, 0.95), mats.plankOak);
  patch.position.set(inwardDir * 0.08, 0, 0);
  patch.visible = false;
  group.add(patch);

  return { group, jet, patch };
}
