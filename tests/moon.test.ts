import { describe, expect, it } from 'vitest';
import { moonElongation, moonIllumination, moonPhaseName, readMoonTexture, shadeMoon } from '../lib/moon';

/** Signed difference between two angles, in degrees. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('moon phase', () => {
  it('matches new and full moons during known eclipses', () => {
    expect(apart(moonElongation(Date.UTC(2024, 3, 8, 18, 21)), 0)).toBeLessThan(0.5);
    expect(apart(moonElongation(Date.UTC(2026, 7, 12, 17, 37)), 0)).toBeLessThan(0.5);
    expect(apart(moonElongation(Date.UTC(2025, 2, 14, 6, 55)), 180)).toBeLessThan(0.5);
    expect(apart(moonElongation(Date.UTC(2026, 2, 3, 11, 38)), 180)).toBeLessThan(0.5);
  });

  it('names all eight phases', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315].map(moonPhaseName)).toEqual([
      'New Moon',
      'Waxing Crescent',
      'First Quarter',
      'Waxing Gibbous',
      'Full Moon',
      'Waning Gibbous',
      'Last Quarter',
      'Waning Crescent',
    ]);
    expect(moonPhaseName(357)).toBe('New Moon');
    expect(moonPhaseName(76)).toBe('Waxing Crescent');
  });

  it('gives the lit share', () => {
    expect(moonIllumination(0)).toBeCloseTo(0);
    expect(moonIllumination(90)).toBeCloseTo(0.5);
    expect(moonIllumination(180)).toBeCloseTo(1);
  });
});

describe('moon picture', () => {
  // A plain grey, perfectly smooth ball.
  const size = 41;
  const rgba = new Uint8Array(size * 3 * size * 4);
  const c = (size - 1) / 2;
  const r = size / 2 - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rgba[(y * size * 3 + x) * 4] = 180;
      rgba[(y * size * 3 + size + x) * 4] = Math.round(((x - c) / r + 1) * 127.5);
      rgba[(y * size * 3 + size * 2 + x) * 4] = Math.round(((c - y) / r + 1) * 127.5);
    }
  }
  const texture = readMoonTexture(rgba, size);
  const at = (elongation: number, x: number, y: number) => {
    const px = shadeMoon(texture, elongation);
    return { light: px[(y * size + x) * 4], alpha: px[(y * size + x) * 4 + 3] };
  };
  const [left, right, middle] = [8, size - 9, c];

  it('lights the right side while waxing and the left while waning', () => {
    expect(at(90, right, middle).light).toBeGreaterThan(at(90, left, middle).light * 2);
    expect(at(270, left, middle).light).toBeGreaterThan(at(270, right, middle).light * 2);
  });

  it('is bright all over when full and dark when new', () => {
    for (const x of [left, middle, right]) {
      expect(at(180, x, middle).light).toBeGreaterThan(120);
      expect(at(0, x, middle).light).toBeLessThan(60);
    }
  });

  it('is transparent outside the disc', () => {
    expect(at(180, 0, 0).alpha).toBe(0);
    expect(at(180, middle, middle).alpha).toBe(255);
  });
});
