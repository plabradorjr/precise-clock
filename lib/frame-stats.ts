/**
 * Measures how often the screen is really being redrawn (framework-free, unit-testable).
 *
 * The analog hands only move when a frame is drawn, so between frames they show a
 * slightly old time. The gap between frames is therefore part of the dial's error.
 */

/** Frame rate is averaged over the last second; everything else covers the full window. */
const FPS_WINDOW_MS = 1_000;
export const STATS_WINDOW_MS = 10_000;
/** A longer gap means the page was hidden or asleep, not that frames were missed. */
const RESET_GAP_MS = 2_000;
const MIN_INTERVALS = 20;
/** Holds the full window up to 400 Hz; faster screens get a slightly shorter window. */
const CAPACITY = 4_096;

/** The second hand turns 360° in 60 s. */
export const SECOND_HAND_DEG_PER_MS = 360 / 60_000;

export interface FrameSnapshot {
  /** Frames drawn per second over the last second. */
  fps: number;
  /** Typical time between frames, ignoring gaps left by missed ones (ms). */
  frameMs: number;
  /** Longest time one frame stayed on screen (ms). */
  longestMs: number;
  /** Screen refreshes that passed without a new frame. */
  missed: number;
  /** Screen refreshes in the window, drawn or missed. */
  refreshes: number;
}

export class FrameStats {
  private readonly ts = new Float64Array(CAPACITY);
  private head = 0;
  private count = 0;

  /** Call once per frame with the requestAnimationFrame timestamp. */
  push(ts: number): void {
    if (this.count > 0) {
      const dt = ts - this.at(this.count - 1);
      if (dt <= 0) return;
      if (dt > RESET_GAP_MS) this.reset();
    }
    this.ts[this.head] = ts;
    this.head = (this.head + 1) % CAPACITY;
    this.count = Math.min(this.count + 1, CAPACITY);
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
  }

  /** i-th oldest timestamp still held. */
  private at(i: number): number {
    return this.ts[(this.head - this.count + i + CAPACITY) % CAPACITY];
  }

  /** Null until enough frames have been seen. */
  snapshot(): FrameSnapshot | null {
    if (this.count <= MIN_INTERVALS) return null;
    const newest = this.at(this.count - 1);
    const intervals: number[] = [];
    let recent = 0;
    let recentMs = 0;
    for (let i = this.count - 1; i > 0; i--) {
      const start = this.at(i - 1);
      if (newest - start > STATS_WINDOW_MS) break;
      const dt = this.at(i) - start;
      intervals.push(dt);
      if (recentMs < FPS_WINDOW_MS) {
        recent++;
        recentMs += dt;
      }
    }
    if (intervals.length < MIN_INTERVALS) return null;

    // Some browsers round timestamps to 1 ms, so 60 Hz reads as 16, 17, 17... Averaging
    // the intervals near the median recovers 16.67 without counting missed frames.
    const sorted = intervals.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const typical = sorted.filter((d) => d > median * 0.5 && d < median * 1.5);
    const frameMs = typical.reduce((a, b) => a + b, 0) / typical.length;

    let missed = 0;
    for (const d of intervals) missed += Math.max(0, Math.round(d / frameMs) - 1);
    return {
      fps: (recent * 1000) / recentMs,
      frameMs,
      longestMs: sorted[sorted.length - 1],
      missed,
      refreshes: intervals.length + missed,
    };
  }
}

/**
 * Furthest the hands can be from true time (ms): the clock's own error plus the
 * longest a frame stayed on screen before the hands moved again.
 */
export function handErrorMs(clockBound: number, f: FrameSnapshot): number {
  return clockBound + f.longestMs;
}
