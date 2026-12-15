import { describe, expect, it } from 'vitest';
import { FrameStats, handErrorMs } from '../lib/frame-stats';

/** Feed frames at `hz`, skipping the refreshes listed in `drop`. Returns the last timestamp. */
function feed(s: FrameStats, hz: number, refreshes: number, opts: { drop?: number[]; round?: boolean; from?: number } = {}) {
  const from = opts.from ?? 1000;
  let last = from;
  for (let i = 0; i < refreshes; i++) {
    if (opts.drop?.includes(i)) continue;
    const t = from + (i * 1000) / hz;
    last = opts.round ? Math.round(t) : t;
    s.push(last);
  }
  return last;
}

describe('FrameStats', () => {
  it('has no answer until enough frames have been drawn', () => {
    const s = new FrameStats();
    expect(s.snapshot()).toBeNull();
    feed(s, 60, 10);
    expect(s.snapshot()).toBeNull();
  });

  it.each([30, 60, 120, 240])('measures a steady %i Hz screen', (hz) => {
    const s = new FrameStats();
    feed(s, hz, hz * 12);
    const f = s.snapshot()!;
    expect(f.fps).toBeCloseTo(hz, 3);
    expect(f.frameMs).toBeCloseTo(1000 / hz, 6);
    expect(f.longestMs).toBeCloseTo(1000 / hz, 6);
    expect(f.missed).toBe(0);
    expect(Math.abs(f.refreshes - hz * 10)).toBeLessThanOrEqual(1);
  });

  it('sees through timestamps rounded to 1 ms', () => {
    for (const hz of [60, 120]) {
      const s = new FrameStats();
      feed(s, hz, hz * 12, { round: true });
      const f = s.snapshot()!;
      expect(1000 / f.frameMs).toBeCloseTo(hz, 0);
      expect(f.missed).toBe(0);
    }
  });

  it('counts missed refreshes and the longest hold without changing the frame time', () => {
    const s = new FrameStats();
    // Of 600 refreshes: one single miss and one run of three, both within the last second.
    feed(s, 60, 600, { drop: [560, 580, 581, 582] });
    const f = s.snapshot()!;
    expect(f.missed).toBe(4);
    expect(f.refreshes).toBe(599);
    expect(f.frameMs).toBeCloseTo(1000 / 60, 6);
    expect(f.longestMs).toBeCloseTo(4000 / 60, 6);
    expect(f.fps).toBeGreaterThan(55);
    expect(f.fps).toBeLessThan(57);
  });

  it('forgets a stutter once it leaves the window', () => {
    const s = new FrameStats();
    feed(s, 60, 1300, { drop: [100] });
    expect(s.snapshot()!.missed).toBe(0);
  });

  it('starts over after the page was hidden instead of reporting missed frames', () => {
    const s = new FrameStats();
    const last = feed(s, 60, 600);
    feed(s, 60, 5, { from: last + 30_000 });
    expect(s.snapshot()).toBeNull();
    feed(s, 60, 120, { from: last + 31_000 });
    expect(s.snapshot()!.longestMs).toBeLessThan(1000);
  });

  it('keeps working after its buffer wraps', () => {
    const s = new FrameStats();
    feed(s, 480, 480 * 30);
    const f = s.snapshot()!;
    expect(f.fps).toBeCloseTo(480, 3);
    expect(f.missed).toBe(0);
  });

  it('adds the clock error to the longest hold', () => {
    const s = new FrameStats();
    feed(s, 60, 600);
    expect(handErrorMs(0.7, s.snapshot()!)).toBeCloseTo(0.7 + 1000 / 60, 6);
  });
});
