/** Where the Moon is in its cycle, and how it looks: a lit sphere with real relief. Pure functions. */

const J2000 = Date.UTC(2000, 0, 1, 12);
const CENTURY_MS = 36_525 * 86_400_000;
const RAD = Math.PI / 180;

/**
 * Angle from the Sun to the Moon in degrees: 0 new, 90 first quarter, 180 full, 270 last quarter.
 * Meeus, Astronomical Algorithms ch. 48; good to a fraction of a degree (about an hour).
 */
export function moonElongation(utc: number): number {
  const t = (utc - J2000) / CENTURY_MS;
  const d = (297.8501921 + 445267.1114034 * t - 0.0018819 * t * t) * RAD;
  const sun = (357.5291092 + 35999.0502909 * t) * RAD;
  const moon = (134.9633964 + 477198.8675055 * t + 0.0087414 * t * t) * RAD;
  const e =
    d / RAD +
    6.289 * Math.sin(moon) -
    2.1 * Math.sin(sun) +
    1.274 * Math.sin(2 * d - moon) +
    0.658 * Math.sin(2 * d) +
    0.214 * Math.sin(2 * moon) +
    0.11 * Math.sin(d);
  return ((e % 360) + 360) % 360;
}

/** Share of the visible disc that is lit, 0 to 1. */
export function moonIllumination(elongation: number): number {
  return (1 - Math.cos(elongation * RAD)) / 2;
}

/** The four principal phases are instants; their names are used for about half a day either side. */
const PRINCIPAL_HALF_WIDTH = 6;
const PRINCIPAL = ['New Moon', 'First Quarter', 'Full Moon', 'Last Quarter'];
const BETWEEN = ['Waxing Crescent', 'Waxing Gibbous', 'Waning Gibbous', 'Waning Crescent'];

export function moonPhaseName(elongation: number): string {
  const nearest = Math.round(elongation / 90);
  if (Math.abs(elongation - nearest * 90) <= PRINCIPAL_HALF_WIDTH) return PRINCIPAL[nearest % 4];
  return BETWEEN[Math.floor(elongation / 90) % 4];
}

/**
 * Near side of the Moon as seen from Earth, north up, `size` pixels square: brightness of the
 * ground, and the x and y (up) parts of the surface direction including mountains and craters.
 * Each is one byte per pixel. Built by scripts/build-moon.mjs.
 */
export interface MoonTexture {
  size: number;
  albedo: Uint8Array;
  nx: Uint8Array;
  ny: Uint8Array;
}

/** Splits the three side-by-side panels of public/moon.webp, given as RGBA. */
export function readMoonTexture(rgba: ArrayLike<number>, size: number): MoonTexture {
  const panel = (k: number) => {
    const out = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) out[y * size + x] = rgba[(y * size * 3 + k * size + x) * 4];
    }
    return out;
  };
  return { size, albedo: panel(0), nx: panel(1), ny: panel(2) };
}

/** The Moon sits behind the hands of the clock, so even its brightest parts stay dim. */
const DAYLIGHT = 0.5;
/** The night side is as light as a plain clock face, with the ground just showing. */
const NIGHT_BASE = 0.036;
const EARTHSHINE = 0.035;

/**
 * RGBA pixels of the Moon lit from the direction of the Sun, transparent outside the disc.
 * Rows `from` to `to` are written into `out`, so a big picture can be drawn a slice at a time.
 */
export function shadeMoon(
  tex: MoonTexture,
  elongation: number,
  out = new Uint8ClampedArray(tex.size * tex.size * 4),
  from = 0,
  to = tex.size,
): Uint8ClampedArray<ArrayBuffer> {
  const { size } = tex;
  const lx = Math.sin(elongation * RAD);
  const lz = -Math.cos(elongation * RAD);
  const c = (size - 1) / 2;
  const r = size / 2 - 1;
  for (let y = from, i = from * size; y < to; y++) {
    for (let x = 0; x < size; x++, i++) {
      const px = (x - c) / r;
      const py = (c - y) / r;
      const rho = Math.hypot(px, py);
      const edge = Math.min(1, Math.max(0, (1 - rho) * r + 0.5));
      if (edge === 0) continue;

      const pz = Math.sqrt(Math.max(0, 1 - px * px - py * py));
      // Towards the rim use the plain sphere: there the picture's rounding and compression
      // would tip the ground out of sight and leave a ragged edge.
      const relief = Math.min(1, pz / 0.45);
      const nx = px + (tex.nx[i] / 127.5 - 1 - px) * relief;
      const ny = py + (tex.ny[i] / 127.5 - 1 - py) * relief;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      // Ground that the smooth sphere hides from the Sun stays dark, whatever its slope.
      const overHorizon = Math.min(1, Math.max(0, (px * lx + pz * lz) / 0.06 + 0.5));
      const sun = Math.max(0, nx * lx + nz * lz) * overHorizon;
      // Moon dust scatters light back, so the disc is flatter than a plain ball; mix the two.
      const lit = sun > 0 ? 0.55 * sun + 0.75 * (sun / (sun + Math.max(0.12, pz))) : 0;
      const albedo = (tex.albedo[i] / 255) ** 1.25;
      const day = albedo * lit * 1.75 * DAYLIGHT;
      const night = NIGHT_BASE + albedo * EARTHSHINE * (0.5 + pz);
      const o = i * 4;
      out[o] = 255 * Math.pow(Math.min(1, day + night * 0.9), 0.8);
      out[o + 1] = 255 * Math.pow(Math.min(1, day * 0.975 + night * 0.95), 0.8);
      out[o + 2] = 255 * Math.pow(Math.min(1, day * 0.92 + night * 1.15), 0.8);
      out[o + 3] = 255 * edge;
    }
  }
  return out;
}
