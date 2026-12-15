import * as THREE from 'three';
import type { TeamId } from '../shared/types.ts';

export interface MaterialLibrary {
  lightOakDeck: THREE.MeshStandardMaterial;
  weatheredHull: THREE.MeshStandardMaterial;
  darkTrimWood: THREE.MeshStandardMaterial;
  wetBilgeWood: THREE.MeshPhysicalMaterial;
  barrelWood: THREE.MeshStandardMaterial;
  castIron: THREE.MeshStandardMaterial;
  brass: THREE.MeshPhysicalMaterial;
  rope: THREE.MeshStandardMaterial;
  lanternGlow: THREE.MeshStandardMaterial;
  galleryWindow: THREE.MeshStandardMaterial;
  plankOak: THREE.MeshStandardMaterial;
  sailTeamA: THREE.MeshPhysicalMaterial;
  sailTeamB: THREE.MeshPhysicalMaterial;
  crestTeamA: THREE.MeshStandardMaterial;
  crestTeamB: THREE.MeshStandardMaterial;
  bilgeWater: THREE.MeshPhysicalMaterial;
  fabricNormalMap: THREE.DataTexture;
  leatherNormalMap: THREE.DataTexture;
  skinNormalMap: THREE.DataTexture;
  hairNormalMap: THREE.DataTexture;
  skinDetailMap: THREE.CanvasTexture;
  contactShadowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/** Deterministic fast hash for organic procedural grain & micro-detail */
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Converts a grayscale heightfield Float32Array (size x size) into a crisp Tangent-Space Normal Map DataTexture */
function heightfieldToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  maxAniso: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel filter
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface PlankPBRMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates full Albedo + Normal + Roughness PBR map sets for maritime wood planking
 * with beveled plank seams, staggered butt joints, iron trenails, organic fiber grain, and weathered patina.
 */
function makeWoodPlankPBR(
  palette: {
    baseRgb: [number, number, number];
    darkGrainRgb: [number, number, number];
    seamRgb: [number, number, number];
    roughBase: number;
    roughVar: number;
    plankRows: number;
    weathered: boolean;
  },
  maxAniso: number
): PlankPBRMaps {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const rowH = size / palette.plankRows;

  // Deterministic butt-joint X positions & per-plank hue/tone shifts
  const buttXs: number[] = [];
  const rowTones: number[] = [];
  for (let r = 0; r < palette.plankRows; r++) {
    buttXs.push(((r * 197 + 83) % (size - 80)) + 40);
    rowTones.push((hash2(r * 13.7, 4.2) - 0.5) * 0.24);
  }

  const [bR, bG, bB] = palette.baseRgb;
  const [gR, gG, gB] = palette.darkGrainRgb;
  const [sR, sG, sB] = palette.seamRgb;

  for (let y = 0; y < size; y++) {
    const row = Math.min(palette.plankRows - 1, Math.floor(y / rowH));
    const localY = y - row * rowH;
    const edgeDistY = Math.min(localY, rowH - localY);
    const buttX = buttXs[row];
    const toneShift = rowTones[row];

    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p = idx * 4;

      // Determine left vs right plank across butt joint for subtle individual board contrast
      const boardTone = toneShift + (x > buttX ? 0.04 : -0.04);
      const distButt = Math.abs(x - buttX);

      // Multi-octave wood grain streaks elongated along X
      const n1 = valueNoise2D(x * 0.018 + row * 7.1, y * 0.14);
      const n2 = valueNoise2D(x * 0.065 + row * 19.3, y * 0.42);
      const knot = Math.sin(x * 0.035 + n1 * 5.2 + row * 2.7) * 0.5 + 0.5;
      const grain = Math.pow(knot, 1.8) * 0.55 + n2 * 0.45;

      // Weathered water/salt mottling
      const stain = palette.weathered
        ? valueNoise2D(x * 0.025 + 11.4, y * 0.025 + 5.7) * 0.28
        : valueNoise2D(x * 0.02 + 3.1, y * 0.02 + 9.2) * 0.11;

      // Deep caulking seam grooves + beveled plank shoulder
      let seamMask = 0;
      let bevelHeight = 1.0;
      if (edgeDistY < 2.4) {
        seamMask = 1.0;
        bevelHeight = 0.08;
      } else if (edgeDistY < 6.0) {
        const bt = (edgeDistY - 2.4) / 3.6;
        bevelHeight = 0.35 + bt * 0.65;
        seamMask = (1 - bt) * 0.25;
      }

      if (distButt < 2.0) {
        seamMask = 1.0;
        bevelHeight = Math.min(bevelHeight, 0.12);
      } else if (distButt < 5.0) {
        const bt = (distButt - 2.0) / 3.0;
        bevelHeight = Math.min(bevelHeight, 0.4 + bt * 0.6);
      }

      // Iron trenail peg dimples flanking the butt joint
      let nailDarken = 0;
      const nailDX1 = Math.abs(x - (buttX - 11));
      const nailDX2 = Math.abs(x - (buttX + 11));
      const nailDY1 = Math.abs(localY - rowH * 0.28);
      const nailDY2 = Math.abs(localY - rowH * 0.72);
      const dNail = Math.min(
        Math.hypot(nailDX1, nailDY1),
        Math.hypot(nailDX1, nailDY2),
        Math.hypot(nailDX2, nailDY1),
        Math.hypot(nailDX2, nailDY2)
      );
      if (dNail < 3.0) {
        nailDarken = (1 - dNail / 3.0) * 0.65;
        bevelHeight -= (1 - dNail / 3.0) * 0.38;
      }

      // Final heightfield value for Sobel normal map
      height[idx] = Math.max(0, bevelHeight - grain * 0.16);

      // Blend base oak, dark grain fibers, tone variation, weathering & seams
      let r = bR * (1 - grain * 0.42) + gR * (grain * 0.42);
      let g = bG * (1 - grain * 0.42) + gG * (grain * 0.42);
      let b = bB * (1 - grain * 0.42) + gB * (grain * 0.42);

      const mul = 1 + boardTone - stain - nailDarken * 0.6;
      r *= mul;
      g *= mul;
      b *= mul;

      r = r * (1 - seamMask) + sR * seamMask;
      g = g * (1 - seamMask) + sG * seamMask;
      b = b * (1 - seamMask) + sB * seamMask;

      aImg.data[p] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[p + 3] = 255;

      // Roughness: caulking seams are completely matte; wood grain ridges have slight satin sheen
      const roughVal = Math.max(
        0.18,
        Math.min(0.98, palette.roughBase + grain * palette.roughVar + seamMask * 0.35 + stain * 0.15)
      );
      const rByte = Math.round(roughVal * 255);
      rImg.data[p] = rByte;
      rImg.data[p + 1] = rByte;
      rImg.data[p + 2] = rByte;
      rImg.data[p + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  const normalMap = heightfieldToNormalTexture(height, size, 3.2, maxAniso);

  return { map, normalMap, roughnessMap };
}

function makeFabricNormalMap(scale: number, strength: number, maxAniso: number): THREE.DataTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * scale) * 0.5 + 0.5;
      const weft = Math.sin(y * scale) * 0.5 + 0.5;
      const weave = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? warp : weft) * 0.65;
      const micro = valueNoise2D(x * 0.2, y * 0.2) * 0.35;
      height[y * size + x] = weave + micro;
    }
  }
  return heightfieldToNormalTexture(height, size, strength, maxAniso);
}

function makeLeatherNormalMap(maxAniso: number): THREE.DataTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pebble = valueNoise2D(x * 0.28, y * 0.28) * 0.65 + valueNoise2D(x * 0.09, y * 0.09) * 0.35;
      height[y * size + x] = pebble;
    }
  }
  return heightfieldToNormalTexture(height, size, 1.8, maxAniso);
}

/** Fine organic skin-pore & subtle maritime sun-weathered dermis normal map */
function makeSkinNormalMap(maxAniso: number): THREE.DataTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pores = valueNoise2D(x * 0.62, y * 0.62) * 0.52;
      const microCrease = valueNoise2D(x * 0.16, y * 0.24) * 0.33;
      const fine = hash2(x * 1.3, y * 1.7) * 0.15;
      height[y * size + x] = pores + microCrease + fine;
    }
  }
  return heightfieldToNormalTexture(height, size, 0.72, maxAniso);
}

/** Directional anisotropic fibrous hair & beard strand normal map */
function makeHairNormalMap(maxAniso: number): THREE.DataTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = valueNoise2D(x * 0.05, y * 0.035) * 4.5;
      const strands = Math.sin((x * 0.78 + wave) * Math.PI * 0.5) * 0.5 + 0.5;
      const clumps = valueNoise2D(x * 0.18, y * 0.04) * 0.4;
      height[y * size + x] = strands * 0.6 + clumps;
    }
  }
  return heightfieldToNormalTexture(height, size, 2.2, maxAniso);
}

/** Subtle neutral-warm mottled skin tonal variation map (multiplies archetype.skinTone) */
function makeSkinDetailMap(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      const mottle = valueNoise2D(x * 0.045, y * 0.045);
      const blush = valueNoise2D(x * 0.025 + 9.2, y * 0.025 + 3.1);
      const pore = valueNoise2D(x * 0.35, y * 0.35);
      // Warm reddish-ochre micro-subsurface variation centered near white so base skinTone stays faithful
      const r = 242 + (blush - 0.5) * 20 + (mottle - 0.5) * 14 - pore * 6;
      const g = 234 + (mottle - 0.5) * 18 - blush * 10 - pore * 7;
      const b = 228 + (mottle - 0.5) * 16 - blush * 14 - pore * 8;
      img.data[p] = Math.max(0, Math.min(255, Math.round(r)));
      img.data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      img.data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function makeRopeMaps(maxAniso: number): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twist = Math.sin((x * 0.14 + y * 0.28) * Math.PI * 0.5) * 0.5 + 0.5;
      const strand = Math.pow(twist, 0.7);
      const fiber = valueNoise2D(x * 0.5, y * 0.5) * 0.2;
      const h = strand * 0.8 + fiber;
      height[y * size + x] = h;
      const p = (y * size + x) * 4;
      img.data[p] = Math.round(135 + h * 65);
      img.data[p + 1] = Math.round(108 + h * 54);
      img.data[p + 2] = Math.round(74 + h * 40);
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 6);
  map.anisotropy = maxAniso;

  const normalMap = heightfieldToNormalTexture(height, size, 2.8, maxAniso);
  normalMap.repeat.set(2, 6);
  return { map, normalMap };
}

function makeSailTexture(team: TeamId, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Warm sun-aged linen sail cloth gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0, '#ede3ce');
  baseGrad.addColorStop(0.65, '#e2d5bc');
  baseGrad.addColorStop(1, '#c8b89b');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine woven linen threads + subtle billowing shadow folds
  ctx.strokeStyle = 'rgba(115, 96, 72, 0.13)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 5) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Vertical panel seams + horizontal reefing bands with stitched rope ties
  ctx.strokeStyle = 'rgba(84, 67, 48, 0.36)';
  ctx.lineWidth = 3;
  for (let x = 64; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 92; y < 512; y += 92) {
    ctx.fillStyle = 'rgba(92, 74, 54, 0.14)';
    ctx.fillRect(0, y - 5, 512, 10);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Bold weathered maritime band + crest readable even through heavy storm fog
  const accent = team === 'A' ? '#9e2a23' : '#1b5387';
  const accentDark = team === 'A' ? '#6d1a15' : '#10365a';
  // Distinct fleet marks painted across the seams.
  for(const x of [0,476]){
    ctx.fillStyle=accent;ctx.fillRect(x,0,36,512);
    ctx.fillStyle='#c79a52';ctx.fillRect(x+15,0,5,512);
  }
  ctx.fillStyle=accent;ctx.fillRect(0,448,512,64);
  ctx.fillRect(0,0,512,26);
  ctx.save();ctx.translate(256,235);ctx.scale(1,1.35);
  ctx.fillStyle=accentDark;ctx.strokeStyle='#bf9144';ctx.lineWidth=5;
  ctx.beginPath();ctx.arc(0,0,123,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle='#f6dfab';
  if(team==='A'){
    for(const s of [1,-1]){
      ctx.save();ctx.scale(s,1);
      const wing=new Path2D('M 0 -26 L 36 -6 L 109 -60 L 92 -24 L 51 2 L 94 -10 L 77 11 L 40 20 L 69 22 L 51 36 L 22 32 L 38 75 L 0 57 Z');
      ctx.fill(wing);ctx.restore();
    }
    ctx.fill(new Path2D('M -21 -34 L -15 -69 L 15 -69 L 36 -54 L 11 -54 L 13 -32 L 0 -19 Z'));
  }else{
    for(let k=0;k<8;k++){
      ctx.rotate(Math.PI/4);
      ctx.fill(new Path2D(k%2?'M -15 -16 L 0 -109 L 16 -16 Z':'M -11 -16 L 0 -74 L 12 -16 Z'));
    }
    ctx.beginPath();ctx.arc(0,0,14,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
  for(let x=0;x<512;x++){
    ctx.fillStyle='rgba(36,20,12,'+(.05+.065*Math.pow(Math.cos(x*Math.PI/64),8))+')';
    ctx.fillRect(x,0,1,512);
  }

  // Subtle fabric salt-spray mottling
  for (let i = 0; i < 65; i++) {
    const sx = hash2(i * 3.1, 1.7) * 512;
    const sy = 310 + hash2(i * 5.7, 8.3) * 202;
    const sr = 10 + hash2(i * 2.3, 4.9) * 34;
    ctx.fillStyle = 'rgba(65, 52, 38, 0.045)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function makeCrestTexture(team: TeamId, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = team === 'A' ? '#a12a22' : '#1b5387';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#dfb563';
  ctx.lineWidth = 7;
  ctx.strokeRect(6, 6, 116, 116);

  ctx.fillStyle = '#f5ebd6';
  ctx.translate(64, 64);
  if (team === 'A') {
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.lineTo(36, 8);
    ctx.lineTo(0, 34);
    ctx.lineTo(-36, 8);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 38 : 15;
      const a = (i * Math.PI) / 4;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(6, 8, 10, 0.62)');
  grad.addColorStop(0.55, 'rgba(6, 8, 10, 0.28)');
  grad.addColorStop(1, 'rgba(6, 8, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createMaterialLibrary(renderer: THREE.WebGLRenderer): MaterialLibrary {
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const textures: THREE.Texture[] = [];

  // 1. Sunlit Golden-Oak Deck Planks (Albedo + Normal + Roughness)
  const deckPBR = makeWoodPlankPBR(
    {
      baseRgb: [184, 140, 92],
      darkGrainRgb: [112, 76, 44],
      seamRgb: [32, 21, 13],
      roughBase: 0.56,
      roughVar: 0.24,
      plankRows: 10,
      weathered: false,
    },
    maxAniso
  );
  deckPBR.map.repeat.set(3.5, 9);
  deckPBR.normalMap.repeat.set(3.5, 9);
  deckPBR.roughnessMap.repeat.set(3.5, 9);
  textures.push(deckPBR.map, deckPBR.normalMap, deckPBR.roughnessMap);

  // 2. Weathered Dark Salt-Stained Outer Hull Timber
  const hullPBR = makeWoodPlankPBR(
    {
      baseRgb: [86, 61, 43],
      darkGrainRgb: [44, 30, 20],
      seamRgb: [18, 12, 8],
      roughBase: 0.68,
      roughVar: 0.22,
      plankRows: 12,
      weathered: true,
    },
    maxAniso
  );
  hullPBR.map.repeat.set(4.5, 2.2);
  hullPBR.normalMap.repeat.set(4.5, 2.2);
  hullPBR.roughnessMap.repeat.set(4.5, 2.2);
  textures.push(hullPBR.map, hullPBR.normalMap, hullPBR.roughnessMap);

  // 3. Wet Damp Bilge Hold Timber (with specular clearcoat sheen)
  const bilgePBR = makeWoodPlankPBR(
    {
      baseRgb: [58, 45, 34],
      darkGrainRgb: [28, 21, 15],
      seamRgb: [12, 9, 7],
      roughBase: 0.34,
      roughVar: 0.22,
      plankRows: 10,
      weathered: true,
    },
    maxAniso
  );
  bilgePBR.map.repeat.set(3, 5);
  bilgePBR.normalMap.repeat.set(3, 5);
  bilgePBR.roughnessMap.repeat.set(3, 5);
  textures.push(bilgePBR.map, bilgePBR.normalMap, bilgePBR.roughnessMap);

  // 4. Barrel Staves & Cargo Wood
  const barrelPBR = makeWoodPlankPBR(
    {
      baseRgb: [128, 86, 52],
      darkGrainRgb: [72, 46, 26],
      seamRgb: [28, 18, 11],
      roughBase: 0.66,
      roughVar: 0.2,
      plankRows: 14,
      weathered: true,
    },
    maxAniso
  );
  textures.push(barrelPBR.map, barrelPBR.normalMap, barrelPBR.roughnessMap);

  const fabricNormalMap = makeFabricNormalMap(1.3, 1.35, maxAniso);
  fabricNormalMap.repeat.set(6, 6);
  const leatherNormalMap = makeLeatherNormalMap(maxAniso);
  leatherNormalMap.repeat.set(3, 3);
  const skinNormalMap = makeSkinNormalMap(maxAniso);
  skinNormalMap.repeat.set(2, 2);
  const hairNormalMap = makeHairNormalMap(maxAniso);
  hairNormalMap.repeat.set(3, 2);
  const skinDetailMap = makeSkinDetailMap(maxAniso);
  const ropeMaps = makeRopeMaps(maxAniso);
  const sailTexA = makeSailTexture('A', maxAniso);
  const sailTexB = makeSailTexture('B', maxAniso);
  const crestTexA = makeCrestTexture('A', maxAniso);
  const crestTexB = makeCrestTexture('B', maxAniso);
  const contactShadowTex = makeContactShadowTexture();

  textures.push(
    fabricNormalMap,
    leatherNormalMap,
    skinNormalMap,
    hairNormalMap,
    skinDetailMap,
    ropeMaps.map,
    ropeMaps.normalMap,
    sailTexA,
    sailTexB,
    crestTexA,
    crestTexB,
    contactShadowTex
  );

  const lightOakDeck = new THREE.MeshStandardMaterial({
    map: deckPBR.map,
    normalMap: deckPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: deckPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });

  const weatheredHull = new THREE.MeshStandardMaterial({
    map: hullPBR.map,
    normalMap: hullPBR.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: hullPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  const darkTrimWood = new THREE.MeshStandardMaterial({
    color: 0x452e1e,
    normalMap: hullPBR.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.68,
    metalness: 0.06,
  });

  const wetBilgeWood = new THREE.MeshPhysicalMaterial({
    map: bilgePBR.map,
    normalMap: bilgePBR.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: bilgePBR.roughnessMap,
    roughness: 0.85,
    metalness: 0.08,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
  });

  const barrelWood = new THREE.MeshStandardMaterial({
    map: barrelPBR.map,
    normalMap: barrelPBR.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: barrelPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });

  const castIron = new THREE.MeshStandardMaterial({
    color: 0x262a30,
    normalMap: leatherNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.38,
    metalness: 0.88,
  });

  const brass = new THREE.MeshPhysicalMaterial({
    color: 0xd8a846,
    roughness: 0.22,
    metalness: 0.92,
    clearcoat: 0.28,
    clearcoatRoughness: 0.18,
  });

  const rope = new THREE.MeshStandardMaterial({
    map: ropeMaps.map,
    normalMap: ropeMaps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.92,
    metalness: 0.0,
  });

  const lanternGlow = new THREE.MeshStandardMaterial({
    color: 0xfff0c2,
    emissive: 0xffa732,
    emissiveIntensity: 3.1,
    roughness: 0.15,
  });

  const galleryWindow = new THREE.MeshStandardMaterial({
    color: 0xffe0a0,
    emissive: 0xd98026,
    emissiveIntensity: 1.25,
    roughness: 0.16,
    metalness: 0.2,
  });

  const plankOak = new THREE.MeshStandardMaterial({
    color: 0xd3a464,
    normalMap: deckPBR.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.65,
    metalness: 0.02,
  });

  const sailTeamA = new THREE.MeshPhysicalMaterial({
    map: sailTexA,
    normalMap: fabricNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xf6ecd8),
    side: THREE.DoubleSide,
  });

  const sailTeamB = new THREE.MeshPhysicalMaterial({
    map: sailTexB,
    normalMap: fabricNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xe6eff6),
    side: THREE.DoubleSide,
  });

  const crestTeamA = new THREE.MeshStandardMaterial({
    map: crestTexA,
    normalMap: fabricNormalMap,
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.62,
    metalness: 0.1,
  });

  const crestTeamB = new THREE.MeshStandardMaterial({
    map: crestTexB,
    normalMap: fabricNormalMap,
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.62,
    metalness: 0.1,
  });

  const bilgeWater = new THREE.MeshPhysicalMaterial({
    color: 0x10475c,
    normalMap: leatherNormalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.12,
    metalness: 0.15,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mats = [
    lightOakDeck,
    weatheredHull,
    darkTrimWood,
    wetBilgeWood,
    barrelWood,
    castIron,
    brass,
    rope,
    lanternGlow,
    galleryWindow,
    plankOak,
    sailTeamA,
    sailTeamB,
    crestTeamA,
    crestTeamB,
    bilgeWater,
    contactShadowMat,
  ];

  return {
    lightOakDeck,
    weatheredHull,
    darkTrimWood,
    wetBilgeWood,
    barrelWood,
    castIron,
    brass,
    rope,
    lanternGlow,
    galleryWindow,
    plankOak,
    sailTeamA,
    sailTeamB,
    crestTeamA,
    crestTeamB,
    bilgeWater,
    fabricNormalMap,
    leatherNormalMap,
    skinNormalMap,
    hairNormalMap,
    skinDetailMap,
    contactShadowMat,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
