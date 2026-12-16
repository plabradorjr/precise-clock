/**
 * Builds public/moon.webp from NASA's CGI Moon Kit (public domain):
 *   https://svs.gsfc.nasa.gov/4720 -> lroc_color_poles_4k.tif and ldem_16_uint.tif
 * Usage: node scripts/build-moon.mjs <folder with both files>
 *
 * The maps are projected onto the near side of the globe. The output is three greyscale
 * panels side by side: brightness, and the x and y parts of the surface direction.
 */
import path from 'node:path';
import sharp from 'sharp';

const SIZE = 840;
/** Real slopes are too gentle to see at this size. */
const EXAGGERATION = 3.5;
const MOON_RADIUS_M = 1_737_400;

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-moon.mjs <folder with the NASA files>');

const color = await sharp(path.join(dir, 'lroc_color_poles_4k.tif')).greyscale().raw().toBuffer({ resolveWithObject: true });
const height = await sharp(path.join(dir, 'ldem_16_uint.tif'))
  .toColourspace('grey16')
  .raw({ depth: 'ushort' })
  .toBuffer({ resolveWithObject: true });
const heights = new Uint16Array(height.data.buffer, height.data.byteOffset, height.data.byteLength / 2);

/** Bilinear lookup in an equirectangular map centred on 0° longitude. */
function sample(data, { width, height: h, channels }, lon, lat) {
  const u = ((lon / (2 * Math.PI) + 0.5) % 1) * width - 0.5;
  const v = Math.min(h - 1.001, Math.max(0, (0.5 - lat / Math.PI) * h - 0.5));
  const [x0, y0] = [Math.floor(u), Math.floor(v)];
  const [fx, fy] = [u - x0, v - y0];
  const at = (x, y) => data[(y * width + ((x + width) % width)) * channels];
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  );
}
/** Height in metres; the file stores half metres. */
const metres = (lon, lat) => sample(heights, height.info, lon, lat) * 0.5;

const out = Buffer.alloc(SIZE * 3 * SIZE);
const c = (SIZE - 1) / 2;
const r = SIZE / 2 - 1;
const step = 0.2 * (Math.PI / 180);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let [px, py] = [(x - c) / r, (c - y) / r];
    const rho = Math.hypot(px, py);
    // Carry the rim outwards so the edge can be smoothed without picking up black.
    if (rho > 0.995) [px, py] = [(px / rho) * 0.995, (py / rho) * 0.995];
    const pz = Math.sqrt(1 - px * px - py * py);
    const lat = Math.asin(py);
    const lon = Math.atan2(px, pz);
    const cos = Math.max(0.1, Math.cos(lat));
    // Near the rim a pixel spans many craters, which would turn into noise; fade the relief out.
    const fade = Math.min(1, pz / 0.7) ** 2.2;
    const k = (EXAGGERATION * fade) / MOON_RADIUS_M / (2 * step);
    const east = ((metres(lon + step, lat) - metres(lon - step, lat)) * k) / cos;
    const north = (metres(lon, lat + step) - metres(lon, lat - step)) * k;
    // Tilt the sphere's normal against the slope, along the local east and north directions.
    let nx = px - east * Math.cos(lon) + north * Math.sin(lat) * Math.sin(lon);
    let ny = py - north * Math.cos(lat);
    const nz = pz + east * Math.sin(lon) + north * Math.sin(lat) * Math.cos(lon);
    const len = Math.hypot(nx, ny, nz);
    const row = y * SIZE * 3 + x;
    out[row] = Math.round(sample(color.data, color.info, lon, lat));
    out[row + SIZE] = Math.round((nx / len + 1) * 127.5);
    out[row + SIZE * 2] = Math.round((ny / len + 1) * 127.5);
  }
}
const info = await sharp(out, { raw: { width: SIZE * 3, height: SIZE, channels: 1 } })
  .webp({ quality: 78 })
  .toFile('public/moon.webp');
console.log(`public/moon.webp ${info.width}x${info.height}, ${(info.size / 1024).toFixed(0)} KB`);
