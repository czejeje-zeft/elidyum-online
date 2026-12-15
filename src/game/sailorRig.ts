import {batchRigidParts} from './batch.ts';
import {crewMesh,grip} from './crewArt';
import * as THREE from 'three';
import { TEAM_A_ARCHETYPES, TEAM_B_ARCHETYPES } from '../shared/types.ts';
import type { CrewArchetype, CrewState, ShipState, TeamId } from '../shared/types.ts';
import type { MaterialLibrary } from './materials.ts';

export interface SailorRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  scarfTail: THREE.Mesh;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  carriedCrate: THREE.Group;
  carriedPlank: THREE.Mesh;
  contactShadow: THREE.Mesh;
  archetype: CrewArchetype;
  team: TeamId;
  dispose: () => void;
}

/**
 * Shared sculpted LatheGeometry & composite anatomical meshes reused across all 8 sailors
 * (zero duplicate GPU vertex buffers, realistic human proportions ~1.82m tall, eye height 1.70m).
 */
function createSharedSailorGeometries() {
  // Athletic tapered chest/waist torso with ribcage, latissimus flare & trapezius collar slope (y: 0..0.51)
  const torsoGeo = crewMesh('torso');

  // Flared maritime waistcoat / frock-coat skirt draping cleanly over hips
  const coatSkirtPts = [
    new THREE.Vector2(0.198, -0.22),
    new THREE.Vector2(0.182, -0.10),
    new THREE.Vector2(0.156, 0.02),
    new THREE.Vector2(0.148, 0.06),
  ];
  const coatSkirtGeo = new THREE.LatheGeometry(coatSkirtPts, 18, Math.PI * 0.16, Math.PI * 1.68);
  coatSkirtGeo.scale(1.16, 1.0, 0.78);

  // Pelvis / sculpted breeches
  const pelvisPts = [
    new THREE.Vector2(0.01, -0.10),
    new THREE.Vector2(0.142, -0.08),
    new THREE.Vector2(0.164, 0.0),
    new THREE.Vector2(0.15, 0.10),
    new THREE.Vector2(0.01, 0.11),
  ];
  const pelvisGeo = new THREE.LatheGeometry(pelvisPts, 16);
  pelvisGeo.scale(1.14, 1.0, 0.78);

  // Bloused linen shirt upper sleeve with rolled forearm cuff
  const upperArmGeo = crewMesh('upperArm');

  // Muscular anatomical forearm (brachioradialis bulge tapering to wrist)
  const forearmGeo = crewMesh('forearm');

  // Sculpted thigh trouser with natural knee fold
  const thighGeo = crewMesh('thigh');

  // Tall weathered leather sea boot with wide turned-down cuff, calf contour & ankle crease
  const bootShaftPts = [
    new THREE.Vector2(0.062, 0.01),
    new THREE.Vector2(0.082, -0.018), // turned-down pirate/naval cuff lip
    new THREE.Vector2(0.079, -0.095),
    new THREE.Vector2(0.063, -0.112),
    new THREE.Vector2(0.066, -0.215), // calf muscle contour
    new THREE.Vector2(0.051, -0.345), // ankle taper
    new THREE.Vector2(0.058, -0.415),
    new THREE.Vector2(0.01, -0.422),
  ];
  const bootShaftGeo = new THREE.LatheGeometry(bootShaftPts.reverse(), 16);

  // Anatomical cranium, temple, cheekbone, tapered jaw & chin profile (y: 0.062..0.324)
  const headGeo = crewMesh('head');

  // Anatomical tapered neck with sternocleidomastoid collar base
  const neckPts = [
    new THREE.Vector2(0.072, -0.01),
    new THREE.Vector2(0.06, 0.025),
    new THREE.Vector2(0.054, 0.07),
    new THREE.Vector2(0.058, 0.108),
  ];
  const neckGeo = new THREE.LatheGeometry(neckPts, 14);

  // Sculpted beard contour following jawline smoothly (non-spherical)
  const beardPts = [
    new THREE.Vector2(0.005, 0.015),
    new THREE.Vector2(0.046, 0.042),
    new THREE.Vector2(0.088, 0.085),
    new THREE.Vector2(0.104, 0.14),
    new THREE.Vector2(0.092, 0.162),
  ];
  const fullBeardGeo = new THREE.LatheGeometry(beardPts, 16, Math.PI * 0.62, Math.PI * 0.76);
  fullBeardGeo.scale(0.95, 1.0, 1.09);

  // Shared smaller prop & anatomical sub-geometries (eliminates ~200 duplicate buffers across 8 crew)
  const contactShadowGeo = new THREE.PlaneGeometry(0.94, 0.94);
  const beltGeo = new THREE.TorusGeometry(0.165, 0.032, 8, 20);
  const buckleFrameGeo = new THREE.BoxGeometry(0.076, 0.068, 0.028);
  const pouchGeo = new THREE.BoxGeometry(0.082, 0.112, 0.056);
  const shirtVGeo = new THREE.ConeGeometry(0.094, 0.24, 8);
  const collarFlapGeo = new THREE.BoxGeometry(0.062, 0.08, 0.02);
  const lapelGeo = new THREE.BoxGeometry(0.048, 0.24, 0.024);
  const buttonGeo = new THREE.SphereGeometry(0.014, 8, 8);
  const epauletteGeo = new THREE.CapsuleGeometry(0.028, 0.095, 4, 8);
  const scarfGeo = new THREE.TorusGeometry(0.122, 0.04, 10, 20);
  const scarfKnotGeo = new THREE.SphereGeometry(0.044, 10, 8);
  const scarfTailGeo = new THREE.CylinderGeometry(0.03, 0.048, 0.21, 8);
  const strapGeo = new THREE.TorusGeometry(0.242, 0.022, 6, 22);
  const backCrestGeo = new THREE.PlaneGeometry(0.18, 0.18);
  const shoulderCapGeo = new THREE.SphereGeometry(0.09, 14, 10);
  const earGeo = new THREE.SphereGeometry(0.025, 10, 8);
  const browGeo = new THREE.CapsuleGeometry(0.0085, 0.036, 4, 8);
  const noseBridgeGeo = new THREE.CapsuleGeometry(0.012, 0.034, 4, 8);
  const noseTipGeo = new THREE.SphereGeometry(0.016, 10, 8);
  const nostrilGeo = new THREE.SphereGeometry(0.0105, 8, 6);
  const lipUpperGeo = new THREE.CapsuleGeometry(0.0075, 0.032, 4, 8);
  const lipLowerGeo = new THREE.CapsuleGeometry(0.0085, 0.026, 4, 8);
  const scleraGeo = new THREE.SphereGeometry(0.0165, 10, 10);
  const irisGeo = new THREE.SphereGeometry(0.0105, 10, 10);
  const pupilGeo = new THREE.SphereGeometry(0.006, 8, 8);
  const catchlightGeo = new THREE.SphereGeometry(0.0028, 6, 6);
  const eyelidGeo = new THREE.SphereGeometry(0.0182, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const hairCapGeo = new THREE.SphereGeometry(0.115, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.66);
  const sideburnGeo = new THREE.CapsuleGeometry(0.014, 0.052, 4, 8);
  const hairLockGeo = new THREE.CapsuleGeometry(0.022, 0.075, 4, 8);
  const stubbleGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.005, 0.062),
      new THREE.Vector2(0.044, 0.075),
      new THREE.Vector2(0.076, 0.105),
      new THREE.Vector2(0.101, 0.148),
    ],
    16,
    Math.PI * 0.65,
    Math.PI * 0.7
  );
  stubbleGeo.scale(0.94, 1.0, 1.075);
  const mustacheWingGeo = new THREE.CapsuleGeometry(0.011, 0.042, 4, 8);
  const elbowGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const wristWrapGeo = new THREE.CylinderGeometry(0.043, 0.039, 0.065, 12);
  const palmGeo = new THREE.SphereGeometry(0.042, 10, 8);
  const fingerGeo = new THREE.CapsuleGeometry(0.009, 0.038, 4, 6);
  const thumbGeo = new THREE.CapsuleGeometry(0.011, 0.03, 4, 6);
  const bootToeGeo = new THREE.CapsuleGeometry(0.047, 0.125, 6, 12);
  const bootSoleGeo = new THREE.BoxGeometry(0.1, 0.024, 0.245);
  const bootHeelGeo = new THREE.BoxGeometry(0.092, 0.026, 0.078);
  const bootBuckleGeo = new THREE.BoxGeometry(0.016, 0.032, 0.032);
  const carriedPlankGeo = new THREE.BoxGeometry(1.12, 0.055, 0.24);
  const spyglassGeo = new THREE.CylinderGeometry(0.022, 0.016, 0.22, 10);
  const powderHornGeo = new THREE.ConeGeometry(0.042, 0.18, 10);
  const ropeLoopGeo = new THREE.TorusGeometry(0.072, 0.016, 6, 14);

  // Headgear shared geometries
  const beanieDomeGeo = new THREE.SphereGeometry(0.122, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
  const beanieCuffGeo = new THREE.TorusGeometry(0.114, 0.026, 8, 20);
  const bandanaWrapGeo = new THREE.SphereGeometry(0.118, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const bandanaBandGeo = new THREE.TorusGeometry(0.112, 0.022, 8, 18);
  const bandanaTailGeo = new THREE.ConeGeometry(0.028, 0.16, 7);
  const tricorneCrownGeo = new THREE.CylinderGeometry(0.096, 0.116, 0.115, 16);
  const tricorneBrimGeo = new THREE.CylinderGeometry(0.248, 0.226, 0.028, 3);
  const tricorneEdgeGeo = new THREE.TorusGeometry(0.152, 0.014, 6, 3);
  const tricorneRibbonGeo = new THREE.TorusGeometry(0.115, 0.016, 6, 18);
  const capCrownGeo = new THREE.CylinderGeometry(0.136, 0.112, 0.084, 18);
  const capVisorGeo = new THREE.CylinderGeometry(0.118, 0.118, 0.016, 14, 1, false, -Math.PI * 0.36, Math.PI * 0.72);
  const capBadgeGeo = new THREE.OctahedronGeometry(0.018, 0);

  return {
    torsoGeo,
    coatSkirtGeo,
    pelvisGeo,
    upperArmGeo,
    forearmGeo,
    thighGeo,
    bootShaftGeo,
    headGeo,
    neckGeo,
    fullBeardGeo,
    contactShadowGeo,
    beltGeo,
    buckleFrameGeo,
    pouchGeo,
    shirtVGeo,
    collarFlapGeo,
    lapelGeo,
    buttonGeo,
    epauletteGeo,
    scarfGeo,
    scarfKnotGeo,
    scarfTailGeo,
    strapGeo,
    backCrestGeo,
    shoulderCapGeo,
    earGeo,
    browGeo,
    noseBridgeGeo,
    noseTipGeo,
    nostrilGeo,
    lipUpperGeo,
    lipLowerGeo,
    scleraGeo,
    irisGeo,
    pupilGeo,
    catchlightGeo,
    eyelidGeo,
    hairCapGeo,
    sideburnGeo,
    hairLockGeo,
    stubbleGeo,
    mustacheWingGeo,
    elbowGeo,
    wristWrapGeo,
    palmGeo,
    fingerGeo,
    thumbGeo,
    bootToeGeo,
    bootSoleGeo,
    bootHeelGeo,
    bootBuckleGeo,
    carriedPlankGeo,
    spyglassGeo,
    powderHornGeo,
    ropeLoopGeo,
    beanieDomeGeo,
    beanieCuffGeo,
    bandanaWrapGeo,
    bandanaBandGeo,
    bandanaTailGeo,
    tricorneCrownGeo,
    tricorneBrimGeo,
    tricorneEdgeGeo,
    tricorneRibbonGeo,
    capCrownGeo,
    capVisorGeo,
    capBadgeGeo,
  };
}

let cachedGeos: ReturnType<typeof createSharedSailorGeometries> | null = null;
function getSailorGeos() {
  if (!cachedGeos) cachedGeos = createSharedSailorGeometries();
  return cachedGeos;
}

const EYE_IRIS_COLORS = [0x4c3420, 0x2e4a38, 0x5c3e1e, 0x2a3b4f];
const HAIR_TONES = [0x1c140e, 0x2a1d14, 0x3f2b1c, 0x181310];

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Builds an organically sculpted, hyper-detailed maritime sailor avatar (~1.82m tall, eye height 1.70m)
 * with textured dermis pores, layered iris/eyelid eyes, tailored naval waistcoat & coat tails,
 * role-specific gear (epaulettes, powder horn, spyglass, coiled rope), and 5-finger hands.
 */
export function createSailorRig(
  team: TeamId,
  slotIndex: number,
  mats: MaterialLibrary
): SailorRig {
  const geos = getSailorGeos();
  const archetype = (team === 'A' ? TEAM_A_ARCHETYPES : TEAM_B_ARCHETYPES)[slotIndex] ?? TEAM_A_ARCHETYPES[0];

  const teamColor = team === 'A' ? 0xa32c24 : 0x1e598e;
  const shirtColor = [0x273743,0xc6b793,0x5b4334,0xa69b7f][slotIndex];
  const pantsColor = team === 'A' ? 0x2a323b : 0x1d2836;
  const ownedMaterials: THREE.Material[] = [];

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: archetype.skinTone,
    map: mats.skinDetailMap,
    normalMap: mats.skinNormalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.28,
    sheenColor: new THREE.Color(0xffc9a8),
    sheenRoughness: 0.66,
    clearcoat: 0.06,
    clearcoatRoughness: 0.72,
  });

  const lipColor = new THREE.Color(archetype.skinTone).lerp(new THREE.Color(0x8e423b), 0.36);
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: lipColor,
    roughness: 0.38,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.5,
  });

  const vestMat = new THREE.MeshPhysicalMaterial({
    color:slotIndex===0 ? 0x192b38 : slotIndex===2 ? 0x363638 : archetype.vestTone,
    normalMap: mats.leatherNormalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.68,
    metalness: 0.05,
    sheen: 0.3,
    sheenRoughness: 0.75,
  });

  const shirtMat = new THREE.MeshPhysicalMaterial({
    color: shirtColor,
    normalMap: mats.fabricNormalMap,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.38,
    sheenRoughness: 0.72,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsColor,
    normalMap: mats.fabricNormalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.82,
    metalness: 0.02,
  });

  const bootMat = new THREE.MeshPhysicalMaterial({
    color: 0x271910,
    normalMap: mats.leatherNormalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.4,
    metalness: 0.08,
    clearcoat: 0.26,
    clearcoatRoughness: 0.42,
  });

  const teamFabricMat = new THREE.MeshPhysicalMaterial({
    color: teamColor,
    normalMap: mats.fabricNormalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.74,
    metalness: 0.02,
    sheen: 0.44,
    sheenRoughness: 0.68,
  });

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: HAIR_TONES[slotIndex % HAIR_TONES.length],
    normalMap: mats.hairNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.68,
    metalness: 0.04,
    sheen: 0.36,
    sheenColor: new THREE.Color(0x6b5642),
    sheenRoughness: 0.58,
  });

  const eyeWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4efe8,
    roughness: 0.14,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
  });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: EYE_IRIS_COLORS[slotIndex % EYE_IRIS_COLORS.length],
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x0e0c0b, roughness: 0.08 });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  ownedMaterials.push(
    skinMat,
    lipMat,
    vestMat,
    shirtMat,
    pantsMat,
    bootMat,
    teamFabricMat,
    hairMat,
    eyeWhiteMat,
    irisMat,
    pupilMat,
    catchlightMat
  );

  const crestMat = team === 'A' ? mats.crestTeamA : mats.crestTeamB;

  const root = new THREE.Group();
  root.scale.setScalar(archetype.heightScale);
  root.scale.x*=[1,.9,1.055,.94][slotIndex];

  // Soft Grounded Contact Shadow Disc beneath boot soles
  const contactShadow = new THREE.Mesh(geos.contactShadowGeo, mats.contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  // Pelvis / Hips at y = 0.94m
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  const pelvisMesh = new THREE.Mesh(geos.pelvisGeo, pantsMat);
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Tailored Frock Coat / Waistcoat Tails flaring naturally around hips
  const coatSkirt = new THREE.Mesh(geos.coatSkirtGeo, vestMat);
  coatSkirt.position.y = 0.075;
  coatSkirt.rotation.y = Math.PI; // open front split so trousers & belt buckle show cleanly
  coatSkirt.castShadow = true;
  hips.add(coatSkirt);

  // Heavy Stitched Leather Mariner Belt + Brass Frame Buckle + Side Pouch + Role Belt Gear
  const belt = new THREE.Mesh(geos.beltGeo, bootMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.14, 0.8, 1.0);
  belt.position.y = 0.085;
  hips.add(belt);

  const buckle = new THREE.Mesh(geos.buckleFrameGeo, mats.brass);
  buckle.position.set(0, 0.085, -0.145);
  hips.add(buckle);

  const pouch = new THREE.Mesh(geos.pouchGeo, bootMat);
  pouch.position.set(0.185, 0.03, -0.02);
  pouch.rotation.z = -0.12;
  hips.add(pouch);

  // Distinct Role-Specific Belt Accessory
  if (slotIndex === 1) {
    // Banyu (Sailmaster): coiled hemp rope lanyard on left hip
    const ropeCoil = new THREE.Mesh(geos.ropeLoopGeo, mats.rope);
    ropeCoil.position.set(-0.185, 0.01, -0.02);
    ropeCoil.rotation.y = Math.PI / 2;
    hips.add(ropeCoil);
  } else if (slotIndex === 2) {
    // Damar (Master Gunner): curved brass-capped powder horn
    const horn = new THREE.Mesh(geos.powderHornGeo, mats.plankOak);
    horn.position.set(-0.19, 0.0, -0.05);
    horn.rotation.set(0.2, 0, 0.55);
    hips.add(horn);
    const hornCap = new THREE.Mesh(geos.buttonGeo, mats.brass);
    hornCap.position.set(-0.14, 0.07, -0.05);
    hips.add(hornCap);
  } else if (slotIndex === 3) {
    // Raka (Lookout / Carpenter): brass spyglass holstered at left hip
    const spy = new THREE.Mesh(geos.spyglassGeo, mats.brass);
    spy.position.set(-0.188, 0.01, -0.03);
    spy.rotation.set(0.28, 0, 0.14);
    hips.add(spy);
  }

  // Torso group
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  // Sculpted Athletic Sailor Vest over Pleated Linen Shirt
  const chest = new THREE.Mesh(geos.torsoGeo, vestMat);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);

  // Open-collar pleated linen shirt chest V-placket + turned collar flaps
  const shirtV = new THREE.Mesh(geos.shirtVGeo, shirtMat);
  shirtV.rotation.x = Math.PI;
  shirtV.scale.set(1.0, 1.0, 0.36);
  shirtV.position.set(0, 0.365, -0.132);
  torso.add(shirtV);

  for (const side of [-1, 1]) {
    const collarFlap = new THREE.Mesh(geos.collarFlapGeo, shirtMat);
    collarFlap.position.set(side * 0.068, 0.455, -0.125);
    collarFlap.rotation.set(-0.22, side * 0.35, side * 0.42);
    torso.add(collarFlap);

    // Sculpted Notched Naval Coat Lapels
    const lapel = new THREE.Mesh(geos.lapelGeo, vestMat);
    lapel.position.set(side * 0.078, 0.345, -0.142);
    lapel.rotation.z = side * 0.25;
    torso.add(lapel);
  }

  for (const side of [-1,1]){
    const piping = new THREE.Mesh(new THREE.CylinderGeometry(.004,.004,.24,6),mats.brass);
    piping.position.set(.098*side,.345,-.157);piping.rotation.z=-side*.25;
    torso.add(piping);
    const hem=new THREE.Mesh(new THREE.BoxGeometry(.113,.016,.018),teamFabricMat);
    hem.position.set(side*.11,.19,-.112);hem.rotation.y=-side*.38;torso.add(hem);
  }
  // Double-breasted polished brass buttons
  for (let row = 0; row < 4; row++) {
    for (const side of [-0.068, 0.068]) {
      const btn = new THREE.Mesh(geos.buttonGeo, mats.brass);
      btn.position.set(side, 0.095 + row * 0.095, -0.145);
      torso.add(btn);
    }
  }

  // Captain Arun gets braided gold-brass naval shoulder epaulettes
  if (slotIndex === 0) {
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(geos.epauletteGeo, mats.brass);
      ep.rotation.z = Math.PI / 2 - side * 0.22;
      ep.position.set(side * 0.195, 0.49, 0.0);
      torso.add(ep);
    }
  }

  // Draped Team Neck Scarf + Flowing Animated Knot Tail
  const scarf = new THREE.Mesh(geos.scarfGeo, teamFabricMat);
  scarf.rotation.x = Math.PI / 2 + 0.14;
  scarf.scale.set(1.12, 0.9, 1.0);
  scarf.position.y = 0.485;
  torso.add(scarf);

  const scarfKnot = new THREE.Mesh(geos.scarfKnotGeo, teamFabricMat);
  scarfKnot.position.set(0.02, 0.44, -0.136);
  torso.add(scarfKnot);

  const scarfTail = new THREE.Mesh(geos.scarfTailGeo, teamFabricMat);
  scarfTail.scale.set(1.18, 1.0, 0.34);
  scarfTail.position.set(0.036, 0.34, -0.15);
  scarfTail.rotation.z = -0.15;
  torso.add(scarfTail);

  // Diagonal Leather Baldric / Bandolier Strap with brass clasp across chest
  const strap = new THREE.Mesh(new THREE.BoxGeometry(.055,.51,.016), bootMat);
  strap.scale.set(0.95, 1.08, 0.72);
  strap.position.set(0, 0.26, -.153);
  strap.rotation.set(-.072, 0, .65);
  torso.add(strap);

  const strapClasp = new THREE.Mesh(geos.buttonGeo, mats.brass);
  strapClasp.scale.set(1.5, 1.5, 0.9);
  strapClasp.position.set(-.065, .345, -.168);
  torso.add(strapClasp);

  // Heraldic Team Crest Patch on Back
  const backCrest = new THREE.Mesh(geos.backCrestGeo, crestMat);
  backCrest.position.set(0, 0.29, 0.154);
  torso.add(backCrest);

  // Rounded Deltoid Shoulder Caps (linen shirt)
  for (const side of [-1, 1]) {
    const sh = new THREE.Mesh(geos.shoulderCapGeo, shirtMat);
    sh.scale.set(.79, .70, .88);
    sh.position.set(side * .214, .42, 0);
    sh.castShadow = true;
    torso.add(sh);
  }

  // HEAD GROUP (hidden ONLY for self 1.7m FPV eye camera)
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.50;
  torso.add(headGroup);

  const neck = new THREE.Mesh(geos.neckGeo, skinMat);
  neck.castShadow = true;
  headGroup.add(neck);

  const head = new THREE.Mesh(geos.headGeo, skinMat);
  head.scale.set([1,.94,1.06,.95][slotIndex],1,[1,.98,1,1.02][slotIndex]);
  head.castShadow = true;
  head.receiveShadow = true;
  headGroup.add(head);

  // Sculpted Ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(geos.earGeo, skinMat);
    ear.scale.set(0.48, 1.18, 0.82);
    ear.position.set(sx * 0.104, 0.19, 0.004);
    ear.rotation.y = sx * 0.18;
    headGroup.add(ear);
  }

  // Separate Sculpted Arched Eyebrows (expressive maritime brow)
  for (const sx of [-1, 1]) {
    const brow = new THREE.Mesh(geos.browGeo, hairMat);
    brow.rotation.z = Math.PI / 2 + sx * 0.14;
    brow.rotation.y = -sx * 0.22;
    brow.position.set(sx * 0.039, 0.224, -0.104);
    headGroup.add(brow);
  }

  // Anatomically Sculpted Nose (bridge + rounded tip + flared nostrils — no sharp cone!)
  const noseBridge = new THREE.Mesh(geos.noseBridgeGeo, skinMat);
  noseBridge.position.set(0, 0.194, -0.111);
  noseBridge.rotation.x = -0.34;
  headGroup.add(noseBridge);

  const noseTip = new THREE.Mesh(geos.noseTipGeo, skinMat);
  noseTip.scale.set(1.05, 0.88, 1.0);
  noseTip.position.set(0, 0.172, -0.122);
  headGroup.add(noseTip);

  for (const sx of [-1, 1]) {
    const nostril = new THREE.Mesh(geos.nostrilGeo, skinMat);
    nostril.scale.set(1.0, 0.72, 0.9);
    nostril.position.set(sx * 0.013, 0.168, -0.114);
    headGroup.add(nostril);
  }

  // Sculpted Natural Upper & Lower Lips
  const upperLip = new THREE.Mesh(geos.lipUpperGeo, lipMat);
  upperLip.rotation.z = Math.PI / 2;
  upperLip.position.set(0, 0.136, -0.104);
  headGroup.add(upperLip);

  const lowerLip = new THREE.Mesh(geos.lipLowerGeo, lipMat);
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, 0.125, -0.102);
  headGroup.add(lowerLip);

  // Layered Realistic Eyes (glossy sclera + colored iris + dark pupil + specular catchlight + animated eyelids)
  let leftEyelid!: THREE.Mesh;
  let rightEyelid!: THREE.Mesh;
  for (const sx of [-1, 1]) {
    const ex = sx * 0.038;
    const sclera = new THREE.Mesh(geos.scleraGeo, eyeWhiteMat);
    sclera.position.set(ex, 0.20, -0.097);
    headGroup.add(sclera);

    const iris = new THREE.Mesh(geos.irisGeo, irisMat);
    iris.position.set(ex, 0.20, -0.106);
    headGroup.add(iris);

    const pupil = new THREE.Mesh(geos.pupilGeo, pupilMat);
    pupil.position.set(ex, 0.20, -0.112);
    headGroup.add(pupil);

    const catchlight = new THREE.Mesh(geos.catchlightGeo, catchlightMat);
    catchlight.position.set(ex + 0.004, 0.204, -0.116);
    headGroup.add(catchlight);

    const eyelid = new THREE.Mesh(geos.eyelidGeo, skinMat);
    eyelid.position.set(ex, 0.202, -0.098);
    eyelid.rotation.x = -0.32; // open resting eyelid angle
    headGroup.add(eyelid);
    if (sx < 0) leftEyelid = eyelid;
    else rightEyelid = eyelid;
  }

  // Sculpted Hair Cap + Sideburns + Swept Back Locks
  const hairBack = new THREE.Mesh(geos.hairCapGeo, hairMat);
  hairBack.scale.set(.94,1,.75);
  hairBack.position.set(0,.202,.047);
  headGroup.add(hairBack);

  for (const sx of [-1, 1]) {
    const sideburn = new THREE.Mesh(geos.sideburnGeo, hairMat);
    sideburn.position.set(sx * 0.095, 0.185, -0.018);
    sideburn.rotation.z = sx * 0.08;
    headGroup.add(sideburn);
  }
  for (let i = -2; i <= 2; i++) {
    const lock = new THREE.Mesh(geos.hairLockGeo, hairMat);
    lock.position.set(i * 0.034, 0.165, 0.098 - Math.abs(i) * 0.014);
    lock.rotation.x = 0.22;
    lock.rotation.z = i * 0.12;
    headGroup.add(lock);
  }

  // Sculpted Jawline Facial Hair Variations (using contoured LatheGeometry & hairNormalMap)
  if (archetype.beardStyle === 'full') {
    const beard = new THREE.Mesh(geos.fullBeardGeo, hairMat);
    beard.position.set(0, .003, -.027);
    headGroup.add(beard);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(geos.mustacheWingGeo, hairMat);
      m.rotation.z = sx * 1.28;
      m.position.set(sx * 0.026, 0.145, -0.106);
      headGroup.add(m);
    }
  } else if (archetype.beardStyle === 'stubble') {
    const stubble = new THREE.Mesh(geos.stubbleGeo, hairMat);
    stubble.position.set(0, -.005, -.021);
    headGroup.add(stubble);
  } else if (archetype.beardStyle === 'mustache') {
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(geos.mustacheWingGeo, hairMat);
      m.rotation.z = sx * 1.22;
      m.position.set(sx * 0.028, 0.146, -0.108);
      headGroup.add(m);
    }
  }

  // Distinct Sculpted Maritime Headgear
  if (archetype.hatStyle === 'beanie') {
    const dome = new THREE.Mesh(geos.beanieDomeGeo, teamFabricMat);
    dome.position.set(0, 0.232, 0.008);
    dome.rotation.x = 0.15;
    headGroup.add(dome);
    const cuff = new THREE.Mesh(geos.beanieCuffGeo, teamFabricMat);
    cuff.rotation.x = Math.PI / 2 + 0.12;
    cuff.position.set(0, 0.24, 0.006);
    headGroup.add(cuff);
  } else if (archetype.hatStyle === 'bandana') {
    const wrap = new THREE.Mesh(geos.bandanaWrapGeo, teamFabricMat);
    wrap.position.set(0, 0.232, 0.004);
    headGroup.add(wrap);
    const band = new THREE.Mesh(geos.bandanaBandGeo, teamFabricMat);
    band.rotation.x = Math.PI / 2 + 0.08;
    band.position.set(0, 0.24, 0.0);
    headGroup.add(band);
    for (const sx of [-1, 1]) {
      const tail = new THREE.Mesh(geos.bandanaTailGeo, teamFabricMat);
      tail.position.set(sx * 0.036, 0.175, 0.132);
      tail.rotation.set(0.68, 0, sx * -0.25);
      headGroup.add(tail);
    }
  } else if (archetype.hatStyle === 'tricorne') {
    const crown = new THREE.Mesh(geos.tricorneCrownGeo, bootMat);
    crown.position.y = 0.292;
    headGroup.add(crown);
    const brim = new THREE.Mesh(geos.tricorneBrimGeo, bootMat);
    brim.position.y = 0.254;
    brim.rotation.y = Math.PI;
    headGroup.add(brim);
    // Gold lace trim around the upturned tricorne cocked brim
    const brimTrim = new THREE.Mesh(geos.tricorneEdgeGeo, mats.brass);
    brimTrim.rotation.x = Math.PI / 2;
    brimTrim.rotation.z = Math.PI / 6;
    brimTrim.position.y = 0.27;
    headGroup.add(brimTrim);
    const ribbon = new THREE.Mesh(geos.tricorneRibbonGeo, teamFabricMat);
    ribbon.rotation.x = Math.PI / 2;
    ribbon.position.y = 0.265;
    headGroup.add(ribbon);
  } else {
    const capCrown = new THREE.Mesh(geos.capCrownGeo, teamFabricMat);
    capCrown.position.set(0, 0.286, 0.012);
    capCrown.rotation.x = 0.12;
    headGroup.add(capCrown);
    const visor = new THREE.Mesh(geos.capVisorGeo, bootMat);
    visor.position.set(0, 0.249, -0.06);
    visor.rotation.y = Math.PI;
    visor.rotation.x = 0.18;
    headGroup.add(visor);
    const capBadge = new THREE.Mesh(geos.capBadgeGeo, mats.brass);
    capBadge.position.set(0, 0.282, -0.106);
    headGroup.add(capBadge);
  }

  // ARTICULATED ORGANIC ARMS (Bloused Linen Sleeve -> Muscular Forearm -> Leather Wrist Wrap -> 5-Finger Hand)
  function buildArm(side: -1 | 1): { arm: THREE.Group; forearm: THREE.Group } {
    const arm = new THREE.Group();
    arm.position.set(side * .211, .414, 0);
    torso.add(arm);

    const upper = new THREE.Mesh(geos.upperArmGeo, shirtMat);
    upper.castShadow = true;
    arm.add(upper);
    for(const y of [-.248,-.213]){
      const binding=new THREE.Mesh(new THREE.CylinderGeometry(.071,.071,.019,16),y===-.248?teamFabricMat:mats.brass);
      binding.position.y=y;arm.add(binding);
    }

    const forearm = new THREE.Group();
    forearm.position.y = -0.275;
    arm.add(forearm);

    const elbow = new THREE.Mesh(geos.elbowGeo, skinMat);
    forearm.add(elbow);

    const lower = new THREE.Mesh(geos.forearmGeo, skinMat);
    lower.castShadow = true;
    forearm.add(lower);

    // Gunner & Sailmaster leather wrist bracer
    if (slotIndex === 1 || slotIndex === 2) {
      const wrap = new THREE.Mesh(geos.wristWrapGeo, bootMat);
      wrap.position.y = -0.21;
      forearm.add(wrap);
    }

    // Sculpted Palm + 4 Individual Articulated Fingers + Opposable Thumb
    const palm = new THREE.Mesh(geos.palmGeo, skinMat);
    palm.scale.set(0.84, 1.05, 0.58);
    palm.position.set(0, -0.278, -0.008);
    forearm.add(palm);

    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(geos.fingerGeo, skinMat);
      const fx = (-0.024 + f * 0.016) * side;
      finger.position.set(fx, -0.324, -0.016);
      finger.rotation.x = 0.22; // natural relaxed finger curl
      forearm.add(finger);
    }

    const thumb = new THREE.Mesh(geos.thumbGeo, skinMat);
    thumb.position.set(-side * 0.036, -0.285, -0.028);
    thumb.rotation.z = side * 0.52;
    thumb.rotation.x = 0.2;
    forearm.add(thumb);

    return { arm, forearm };
  }

  const leftA = buildArm(-1);
  const rightA = buildArm(1);

  // Repair Plank cradled across forearms when carryingPlank === true
  const carriedPlank = new THREE.Mesh(geos.carriedPlankGeo, mats.plankOak);
  carriedPlank.position.set(0, 0.2, -0.37);
  carriedPlank.rotation.z = 0.07;
  carriedPlank.visible = false;
  carriedPlank.castShadow = true;
  torso.add(carriedPlank);
  const carriedCrate=new THREE.Group();
  carriedCrate.position.set(0,.11,-.48);
  carriedCrate.add(new THREE.Mesh(new THREE.BoxGeometry(.62,.38,.42),mats.barrelWood));
  for(const x of [-.23,.23]){
    const band=new THREE.Mesh(new THREE.BoxGeometry(.045,.397,.437),mats.brass);
    band.position.x=x;carriedCrate.add(band);
  }
  carriedCrate.visible=false;torso.add(carriedCrate);

  // ARTICULATED ORGANIC LEGS + TALL TURNED-CUFF LEATHER SEA BOOTS WITH BRASS BUCKLES
  function buildLeg(side: -1 | 1): { leg: THREE.Group; shin: THREE.Group } {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, -0.04, 0);
    hips.add(leg);

    const thigh = new THREE.Mesh(geos.thighGeo, pantsMat);
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.y = -0.44;
    leg.add(shin);

    const bootShaft = new THREE.Mesh(geos.bootShaftGeo, bootMat);
    bootShaft.castShadow = true;
    shin.add(bootShaft);

    const bootBuckle = new THREE.Mesh(geos.bootBuckleGeo, mats.brass);
    bootBuckle.position.set(side * 0.068, -0.06, -0.01);
    shin.add(bootBuckle);

    // Sculpted Rounded Boot Toe + Stacked Heel sitting flush at y = -0.46 (0.94 - 0.04 - 0.44 - 0.46 = 0.0)
    const footToe = new THREE.Mesh(geos.bootToeGeo, bootMat);
    footToe.rotation.x = Math.PI / 2;
    footToe.scale.set(1.14, 1.0, 0.78);
    footToe.position.set(0, -0.422, -0.062);
    footToe.castShadow = true;
    shin.add(footToe);

    const sole = new THREE.Mesh(geos.bootSoleGeo, bootMat);
    sole.position.set(0, -0.448, -0.048);
    shin.add(sole);

    const heel = new THREE.Mesh(geos.bootHeelGeo, bootMat);
    heel.position.set(0, -0.446, 0.036);
    shin.add(heel);

    return { leg, shin };
  }

  const leftL = buildLeg(-1);
  const rightL = buildLeg(1);

  batchRigidParts(root, [leftEyelid, rightEyelid, scarfTail, carriedPlank, contactShadow]);
  return {
    root,
    hips,
    torso,
    headGroup,
    leftEyelid,
    rightEyelid,
    scarfTail,
    leftArm: leftA.arm,
    leftForearm: leftA.forearm,
    rightArm: rightA.arm,
    rightForearm: rightA.forearm,
    leftLeg: leftL.leg,
    leftShin: leftL.shin,
    rightLeg: rightL.leg,
    rightShin: rightL.shin,
    carriedPlank,carriedCrate,
    contactShadow,
    archetype,
    team,
    dispose: () => {
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Animates the sailor rig with smooth joint damping, natural eye-blinks, scarf wind flutter,
 * ship-roll balance compensation, stride-matched walking, and accurate station hand grips.
 */
export function updateSailorRigPose(
  rig: SailorRig,
  crew: CrewState,
  ship: ShipState | null,
  time: number,
  hideHeadForSelfFPV: boolean,
  dt = 1 / 60
): void {
  rig.headGroup.visible = !hideHeadForSelfFPV;
  rig.carriedCrate.visible=crew.crate;
  rig.carriedPlank.visible = crew.carryingPlank;
  rig.contactShadow.visible = crew.location !== 'sea';

  // Target joint angles (damped smoothly so transitions between idle/walk/stations never snap!)
  let hipY = 0.94;
  let hipRotY = 0;
  let torsoX = 0;
  let torsoY = 0;
  let torsoZ = ship ? -ship.roll * 0.42 : 0; // Authentic sea-legs roll counter-balance!
  let headX = 0;
  let headY = 0;
  let lLegX = 0, lLegY = 0.12, lLegZ = 0.04, lShinX = 0;
  let rLegX = 0, rLegY = -0.12, rLegZ = -0.04, rShinX = 0;
  let lArmX = 0.06, lArmY = 0, lArmZ = 0.12, lForeX = -0.24;
  let rArmX = 0.06, rArmY = 0, rArmZ = -0.12, rForeX = -0.24;

  const anim = crew.actionAnim;

  if (anim === 'walk' || anim === 'sprint') {
    const strideAmp = anim === 'sprint' ? 0.68 : 0.48;
    const s = Math.sin(crew.walkPhase)*Math.min(1,crew.walkSpeed/2.1);
    const c = Math.cos(crew.walkPhase);

    hipY = 0.93 + Math.abs(c) * 0.032;
    hipRotY = s * 0.1;
    torsoX = anim === 'sprint' ? -0.16 : -0.07;
    torsoY = -s * 0.12;

    const speed = Math.max(0.01, Math.hypot(crew.vx,crew.vz));
    const forward = (-crew.vx*Math.sin(crew.yaw)-crew.vz*Math.cos(crew.yaw))/speed;
    const side = (crew.vx*Math.cos(crew.yaw)-crew.vz*Math.sin(crew.yaw))/speed;
    lLegX = s * strideAmp * forward;
    lLegY = 0.04;
    lLegZ = -0.06 + s * side * 0.29;
    lShinX = -Math.max(0, -c * strideAmp * 0.82);

    rLegX = -lLegX;
    rLegY = -0.04;
    rLegZ = -lLegZ;
    rShinX = -Math.max(0, c * strideAmp * 0.82);

    if (!crew.carryingPlank) {
      lArmX = -s * strideAmp * 0.78;
      lArmZ = 0.1;
      lForeX = -0.32 - Math.max(0, s * 0.38);
      rArmX = s * strideAmp * 0.78;
      rArmZ = -0.1;
      rForeX = -0.32 - Math.max(0, -s * 0.38);
    }
  } else if (anim === 'helm') {
    const spin = ship ? ship.wheelSpin : 0;
    const wheelOff = Math.sin(spin) * 0.16;
    torsoX = -0.08;
    lArmX = 1.15 + wheelOff;
    lArmY = 0.18;
    lArmZ = 0.12;
    lForeX = 0.32;
    rArmX = 1.15 - wheelOff;
    rArmY = -0.18;
    rArmZ = -0.12;
    rForeX = 0.32;
    lLegX = 0.05;
    lLegY = 0.16;
    lLegZ = 0.11;
    rLegX = -0.05;
    rLegY = -0.16;
    rLegZ = -0.11;
  } else if (anim === 'sail') {
    const pull = Math.sin(time * 4.2);
    lArmX = 1.45 + pull * 0.35;
    lArmY = 0.12;
    lArmZ = 0.05;
    lForeX = 0.45;
    rArmX = 1.45 - pull * 0.35;
    rArmY = -0.12;
    rArmZ = -0.05;
    rForeX = 0.45;
    torsoX = -0.08 + Math.abs(pull) * 0.05;
  } else if (anim === 'pump') {
    const p = ship ? Math.sin(ship.pumpPhase) : Math.sin(time * 5);
    torsoX = -0.22 + p * 0.18;
    hipY = 0.90 + p * 0.04;
    lArmX = 1.1 - p * 0.45;
    lArmY = 0.08;
    lArmZ = 0.08;
    lForeX = 0.35;
    rArmX = 1.1 - p * 0.45;
    rArmY = -0.08;
    rArmZ = -0.08;
    rForeX = 0.35;
    lLegX = 0.16;
    lShinX = 0.2;
    rLegX = -0.14;
  } else if (anim === 'cannon') {
    hipY = 0.84;
    torsoX = -0.22;
    lLegX = 0.35;
    lShinX = 0.45;
    rLegX = -0.22;
    rShinX = 0.35;
    lArmX = 1.05;
    lArmY = 0.2;
    lArmZ = 0.1;
    rArmX = 0.95;
    rArmY = -0.15;
    rArmZ = -0.1;
  } else if (anim === 'repair' || anim === 'sabotage') {
    const hammer = Math.sin(time * 11.0);
    hipY = 0.72;
    torsoX = -0.35;
    lLegX = 0.65;
    lShinX = 0.85;
    rLegX = -0.3;
    rShinX = 0.9;
    lArmX = 1.15;
    lArmY = 0.25;
    lArmZ = 0.1;
    rArmX = 1.25 + hammer * 0.55;
    rArmY = -0.1;
    rArmZ = -0.1;
    rForeX = 0.4 + hammer * 0.3;
  } else if (anim === 'swim') {
    const st = Math.sin(crew.walkPhase);
    torsoX = -0.45;
    lArmX = 1.3 + st * 0.6;
    lArmY = 0.4;
    lArmZ = 0.35;
    rArmX = 1.3 - st * 0.6;
    rArmY = -0.4;
    rArmZ = -0.35;
    lLegX = st * 0.55;
    rLegX = -st * 0.55;
  } else {
    // Organic maritime contrapposto idle stance with breathing, subtle weight shift & head scanning
    const phase = time * 1.65 + crew.slotIndex * 1.45;
    const breathe = Math.sin(phase);
    const glance = Math.sin(time * 0.52 + crew.slotIndex * 2.15);

    hipY = 0.935 + breathe * 0.008;
    hipRotY = (crew.slotIndex % 2 === 0 ? 1 : -1) * 0.09;
    torsoZ += Math.sin(time * 1.15 + crew.slotIndex) * 0.024;
    torsoX = -0.02 + breathe * 0.015;
    headY = glance * 0.24;
    headX = Math.sin(time * 0.78 + crew.slotIndex) * 0.055;

    // Role-individualized charismatic idle arm stance
    if (crew.slotIndex === 0) {
      // Captain: confident hand resting near belt hip
      lArmX = 0.1 + breathe * 0.02;
      lArmY = 0.1;
      lArmZ = 0.26;
      lForeX = -0.78;
      rArmX = 0.08 - breathe * 0.02;
      rArmY = -0.06;
      rArmZ = -0.12;
      rForeX = -0.26;
    } else if (crew.slotIndex === 2) {
      // Gunner: sturdy ready broad-shouldered stance
      lArmX = 0.16 + breathe * 0.03;
      lArmY = 0.12;
      lArmZ = 0.18;
      lForeX = -0.45;
      rArmX = 0.16 - breathe * 0.03;
      rArmY = -0.12;
      rArmZ = -0.18;
      rForeX = -0.45;
    } else {
      lArmX = 0.11 + breathe * 0.03;
      lArmY = 0.08;
      lArmZ = 0.14;
      lForeX = -0.34;
      rArmX = 0.08 - breathe * 0.03;
      rArmY = -0.08;
      rArmZ = -0.14;
      rForeX = -0.28;
    }
  }

  if ((crew.crate||crew.carryingPlank) && anim !== 'repair') {
    lArmX = 0.95;
    lArmY = 0.22;
    lArmZ = 0.1;
    lForeX = 0.62;
    rArmX = 0.95;
    rArmY = -0.22;
    rArmZ = -0.1;
    rForeX = 0.62;
  }

  // Smooth exponential damping across all joints (responsive yet organic, zero snapping)
  if(crew.station==='helm'||crew.station==='pump'){
    headY=THREE.MathUtils.clamp(crew.yaw,-1.08,1.08);
    headX=crew.pitch*.68;
  }
  if(crew.reach>0){
    const extend=Math.sin(Math.PI*crew.reach/.43);
    torsoY=-.52*extend;rArmX=1.1+.5*extend;rForeX=1.4*(1-extend);lArmX=.68;lForeX=1.64;
  }
  if(crew.guard>0){lArmX=rArmX=.95;lForeX=rForeX=1.82;lArmZ=rArmZ=.18;torsoX=-.14}
  if(crew.hit>0){torsoX=.35;headX=.28}
  if(crew.work>0){torsoX=-.38;lArmX=1;rArmX=.9+Math.sin(crew.work*11)*.35}
  if(crew.down>0){hipY=.34;lLegX=rLegX=1.28;lShinX=rShinX=1.6;torsoX=-.87;headX=-.48}
  const lam = 15;
  rig.hips.position.y = damp(rig.hips.position.y, hipY, lam, dt);
  rig.hips.rotation.y = damp(rig.hips.rotation.y, hipRotY, lam, dt);
  rig.torso.rotation.x = damp(rig.torso.rotation.x, torsoX, lam, dt);
  rig.torso.rotation.y = damp(rig.torso.rotation.y, torsoY, lam, dt);
  rig.torso.rotation.z = damp(rig.torso.rotation.z, torsoZ, lam, dt);
  rig.headGroup.rotation.x = damp(rig.headGroup.rotation.x, headX, lam, dt);
  rig.headGroup.rotation.y = damp(rig.headGroup.rotation.y, headY, lam, dt);

  rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, lLegX, lam, dt);
  rig.leftLeg.rotation.y = damp(rig.leftLeg.rotation.y, lLegY, lam, dt);
  rig.leftLeg.rotation.z = damp(rig.leftLeg.rotation.z, lLegZ, lam, dt);
  rig.leftShin.rotation.x = damp(rig.leftShin.rotation.x, -Math.abs(lShinX), lam, dt);

  rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, rLegX, lam, dt);
  rig.rightLeg.rotation.y = damp(rig.rightLeg.rotation.y, rLegY, lam, dt);
  rig.rightLeg.rotation.z = damp(rig.rightLeg.rotation.z, rLegZ, lam, dt);
  rig.rightShin.rotation.x = damp(rig.rightShin.rotation.x, -Math.abs(rShinX), lam, dt);

  rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, lArmX, lam, dt);
  rig.leftArm.rotation.y = damp(rig.leftArm.rotation.y, lArmY, lam, dt);
  rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, -lArmZ, lam, dt);
  rig.leftForearm.rotation.x = damp(rig.leftForearm.rotation.x, Math.abs(lForeX), lam, dt);

  rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, rArmX, lam, dt);
  rig.rightArm.rotation.y = damp(rig.rightArm.rotation.y, rArmY, lam, dt);
  rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, -rArmZ, lam, dt);
  rig.rightForearm.rotation.x = damp(rig.rightForearm.rotation.x, Math.abs(rForeX), lam, dt);

  if(ship && (anim==='helm'||anim==='pump'))grip(rig,ship,anim==='pump');
  // Subtle living secondary motion: natural periodic eye blinks & sea-breeze scarf flutter
  const blinkCycle = (time + crew.slotIndex * 1.37) % 4.3;
  const blinkAmt = blinkCycle < 0.14 ? Math.sin((blinkCycle / 0.14) * Math.PI) : 0;
  const lidAngle = -0.32 + blinkAmt * 0.72;
  rig.leftEyelid.rotation.x = lidAngle;
  rig.rightEyelid.rotation.x = lidAngle;

  rig.scarfTail.rotation.x = Math.sin(time * 5.2 + crew.slotIndex * 1.1) * 0.08 + 0.06;
  rig.scarfTail.rotation.z = -0.15 + Math.cos(time * 4.4 + crew.slotIndex) * 0.06;
}
