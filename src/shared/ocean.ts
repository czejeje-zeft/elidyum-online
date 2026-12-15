/**
 * Shared deterministic multi-wave ocean solver used identically by:
 * - Server 30 Hz 12-point ship buoyancy & swimming physics
 * - Client 3D Three.js ocean vertex displacement & wake splashes
 */

export interface WaveComponent {
  dirX: number;
  dirZ: number;
  wavelength: number;
  amplitude: number;
  speed: number;
  phase: number;
}

const BASE_WAVES: WaveComponent[] = [
  { dirX: 0.86, dirZ: 0.51, wavelength: 46.0, amplitude: 0.42, speed: 1.05, phase: 0.0 },
  { dirX: -0.45, dirZ: 0.89, wavelength: 29.0, amplitude: 0.28, speed: 1.32, phase: 1.4 },
  { dirX: 0.25, dirZ: -0.97, wavelength: 17.5, amplitude: 0.14, speed: 1.68, phase: 2.7 },
  { dirX: -0.92, dirZ: -0.39, wavelength: 11.0, amplitude: 0.08, speed: 2.05, phase: 4.1 },
];

export function sampleWaveHeight(
  x: number,
  z: number,
  time: number,
  stormIntensity: number
): number {
  // Calm sunny daylight (0.0) has gentle 0.55x swells; full storm (1.0) reaches 2.15x swells
  const scale = 0.55 + stormIntensity * 1.6;
  let y = 0;
  for (let i = 0; i < BASE_WAVES.length; i++) {
    const w = BASE_WAVES[i];
    const k = (Math.PI * 2) / w.wavelength;
    const dot = x * w.dirX + z * w.dirZ;
    const phase = dot * k - time * w.speed * (1 + stormIntensity * 0.35) + w.phase;
    const s = Math.sin(phase);
    // Slight trochoidal sharpening on wave crests
    y += w.amplitude * scale * (s + 0.16 * stormIntensity * (s * s - 0.5));
  }
  return y;
}

export function sampleWaveNormal(
  x: number,
  z: number,
  time: number,
  stormIntensity: number,
  out: { x: number; y: number; z: number }
): { x: number; y: number; z: number } {
  const eps = 0.45;
  const hL = sampleWaveHeight(x - eps, z, time, stormIntensity);
  const hR = sampleWaveHeight(x + eps, z, time, stormIntensity);
  const hD = sampleWaveHeight(x, z - eps, time, stormIntensity);
  const hU = sampleWaveHeight(x, z + eps, time, stormIntensity);
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const len = Math.hypot(-dx, 1, -dz) || 1;
  out.x = -dx / len;
  out.y = 1 / len;
  out.z = -dz / len;
  return out;
}
