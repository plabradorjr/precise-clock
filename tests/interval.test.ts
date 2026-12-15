import { describe, expect, it } from 'vitest';
import { fuse, marzulloRegions } from '../lib/interval';
import { rng } from './helpers';

describe('marzullo', () => {
  it('finds the region covered by most intervals', () => {
    const { regions, count } = marzulloRegions([
      { offset: 10, bound: 2 }, // [8, 12]
      { offset: 11, bound: 2 }, // [9, 13]
      { offset: 30, bound: 1 }, // [29, 31] falseticker
    ]);
    expect(count).toBe(2);
    expect(regions).toEqual([{ lo: 9, hi: 12 }]);
  });

  it('treats touching closed intervals as overlapping', () => {
    const { count, regions } = marzulloRegions([
      { offset: 0, bound: 1 },
      { offset: 2, bound: 1 },
    ]);
    expect(count).toBe(2);
    expect(regions[0]).toEqual({ lo: 1, hi: 1 });
  });
});

describe('fuse', () => {
  it('returns the midpoint of the intersection and excludes falsetickers', () => {
    const f = fuse([
      { offset: 10, bound: 2 },
      { offset: 11, bound: 2 },
      { offset: 30, bound: 1 },
    ])!;
    expect(f.offset).toBeCloseTo(10.5);
    expect(f.bound).toBeCloseTo(1.5);
    expect(f.agree).toBe(2);
    expect(f.total).toBe(3);
    expect(f.members).toEqual([0, 1]);
  });

  it('with no overlap, picks the tightest interval', () => {
    const f = fuse([
      { offset: 0, bound: 5 },
      { offset: 100, bound: 1 },
    ])!;
    expect(f.offset).toBe(100);
    expect(f.bound).toBe(1);
    expect(f.agree).toBe(1);
  });

  it('ignores invalid input and returns null for nothing', () => {
    expect(fuse([])).toBeNull();
    expect(fuse([{ offset: NaN, bound: 1 }])).toBeNull();
    expect(fuse([{ offset: 1, bound: -1 }, { offset: 2, bound: 1 }])!.offset).toBe(2);
  });

  it('always contains the truth when every interval is correct (property test)', () => {
    const r = rng(42);
    for (let trial = 0; trial < 5000; trial++) {
      const truth = (r() - 0.5) * 1000;
      const n = 1 + Math.floor(r() * 10);
      const items = Array.from({ length: n }, () => {
        const below = r() * 20;
        const above = r() * 20;
        return { offset: truth + (above - below) / 2, bound: (above + below) / 2 };
      });
      const f = fuse(items)!;
      expect(f.agree).toBe(n);
      expect(Math.abs(f.offset - truth)).toBeLessThanOrEqual(f.bound + 1e-9);
    }
  });
});
