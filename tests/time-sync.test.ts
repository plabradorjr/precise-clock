import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  TimeSyncEngine,
  estimateBurst,
  exchangeInterval,
  fitDrift,
  type EngineDeps,
  type Exchange,
} from '../lib/time-sync';
import { exp, rng } from './helpers';

const UTC0 = 1_797_000_000_000; // a 2026-era epoch offset

/**
 * Simulated world: real time T (ms). The browser's monotonic clock runs at
 * (1 + rho) and can pause (sleep). The device wall clock has a fixed error.
 * Network one-way delays are asymmetric and random.
 */
class World {
  T = 0;
  paused = 0; // total real ms during which the monotonic clock was paused
  timers: Array<{ at: number; fn: () => void; id: number }> = [];
  nextId = 1;
  r: () => number;
  constructor(
    readonly rho: number,
    readonly deviceError: number,
    readonly clientRes: number,
    seed: number,
    readonly net = { outMin: 3, outMean: 2, backMin: 5, backMean: 4 },
  ) {
    this.r = rng(seed);
  }
  perfAtReal(T: number) {
    return (T - this.paused) * (1 + this.rho) + 5000;
  }
  perf() {
    return this.perfAtReal(this.T);
  }
  utc(T = this.T) {
    return UTC0 + T;
  }
  coarse(x: number) {
    return Math.floor(x / this.clientRes) * this.clientRes;
  }
  exchange = async (): Promise<Exchange> => this.exchangeSync();
  exchangeSync(): Exchange {
    const tSend = this.T;
    const dOut = this.net.outMin + exp(this.r, this.net.outMean);
    const hold = 0.2 + this.r() * 2;
    const dBack = this.net.backMin + exp(this.r, this.net.backMean);
    const t1 = this.utc(tSend + dOut);
    const t2 = this.utc(tSend + dOut + hold);
    this.T = tSend + dOut + hold + dBack;
    return {
      t0: this.coarse(this.perfAtReal(tSend)),
      t3: this.coarse(this.perf()),
      reply: {
        t1: Math.round(t1 * 1000) / 1000,
        t2: Math.round(t2 * 1000) / 1000,
        res: 0.01,
        err: 0,
        src: 'platform',
        ntp: null,
        region: 'cle1',
      },
      timing: 'resource',
      pop: 'chi1',
    };
  }
  deps(): EngineDeps {
    return {
      perfNow: () => this.perf(),
      wallNow: () => Math.floor(this.utc() + this.deviceError),
      exchange: this.exchange,
      isVisible: () => true,
      setTimer: (fn, ms) => {
        const id = this.nextId++;
        this.timers.push({ at: this.T + ms, fn, id });
        return id;
      },
      clearTimer: (id) => {
        this.timers = this.timers.filter((t) => t.id !== id);
      },
      sleep: async (ms) => {
        this.T += ms;
      },
    };
  }
  /** Advance real time, firing due timers; returns once any triggered sync has finished. */
  async advance(engine: TimeSyncEngine, ms: number) {
    const end = this.T + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at);
      const t = this.timers[0];
      if (!t || t.at > end) break;
      this.timers.shift();
      this.T = Math.max(this.T, t.at);
      t.fn();
      await engine.syncNow(); // returns the in-flight burst started by the timer
    }
    this.T = Math.max(this.T, end);
  }
}

describe('exchangeInterval', () => {
  it('produces the causal interval [base - dBack, base + dOut]', () => {
    const base = 1000;
    const x: Exchange = {
      t0: 0,
      t3: 30,
      reply: { t1: 0 + base + 10, t2: 0 + base + 12, res: 0, err: 0, src: 'platform', ntp: null, region: null },
      timing: 'resource',
      pop: null,
    };
    // out = 10, hold = 2, back = 18 -> interval [base - 18, base + 10]
    const iv = exchangeInterval(x, 0);
    expect(iv.rtt).toBe(28);
    expect(iv.center - iv.half).toBeCloseTo(base - 18);
    expect(iv.center + iv.half).toBeCloseTo(base + 10);
  });
});

describe('estimateBurst', () => {
  it('never claims a bound that excludes the truth (10k simulated bursts)', () => {
    let worstRatio = 0;
    let sumErr = 0;
    let sumBound = 0;
    let n = 0;
    for (let trial = 0; trial < 10_000; trial++) {
      const w = new World(0, 0, 0.1, trial + 1);
      w.T = trial * 1000;
      const xs = Array.from({ length: 8 }, () => w.exchangeSync());
      const est = estimateBurst(xs, 0.1)!;
      const truthBase = w.utc(0) - w.perfAtReal(0);
      const err = Math.abs(est.base - truthBase);
      expect(err).toBeLessThanOrEqual(est.bound + 1e-6);
      worstRatio = Math.max(worstRatio, err / est.bound);
      sumErr += err;
      sumBound += est.bound;
      n++;
    }
    // The bound is a guarantee; typical error should be well inside it.
    expect(sumErr / n).toBeLessThan(sumBound / n);
    expect(worstRatio).toBeLessThanOrEqual(1);
  });

  it('rejects a lying sample via Marzullo', () => {
    const w = new World(0, 0, 0.005, 7);
    const xs = Array.from({ length: 7 }, () => w.exchangeSync());
    const liar = structuredClone(xs[0]);
    liar.reply.t1 += 500;
    liar.reply.t2 += 500;
    xs.push(liar);
    const est = estimateBurst(xs, 0.005)!;
    expect(est.agree).toBe(7);
    expect(est.members).not.toContain(7);
  });
});

describe('fitDrift', () => {
  it('recovers a 40 ppm slope from noisy syncs', () => {
    const r = rng(3);
    const pts = Array.from({ length: 12 }, (_, i) => {
      const at = i * 60_000;
      return { at, base: 1e6 + 40e-6 * at + (r() - 0.5) * 1.0, bound: 1.5 };
    });
    const fit = fitDrift(pts)!;
    expect(fit).not.toBeNull();
    expect(Math.abs(fit.slope - 40e-6)).toBeLessThan(3 * fit.sigma + 1e-7);
  });

  it('refuses to fit over a short span', () => {
    expect(fitDrift([0, 1, 2].map((i) => ({ at: i * 30_000, base: 0, bound: 1 })))).toBeNull();
  });
});

describe('TimeSyncEngine', () => {
  it('syncs, keeps the truth inside the reported bound, and learns drift', async () => {
    // Symmetric, low-jitter network so the drift effect (2 ms per minute uncorrected) dominates.
    const w = new World(35e-6, 134, 0.1, 99, { outMin: 4, outMean: 1, backMin: 4, backMean: 1 });
    const engine = new TimeSyncEngine(w.deps(), { ...DEFAULT_CONFIG, clientRes: 0.1 });
    engine.start();
    await engine.syncNow();

    const check = () => {
      const p = w.perf();
      const err = Math.abs(engine.utcAt(p) - w.utc());
      const bound = engine.boundAt(p)!;
      expect(bound).not.toBeNull();
      expect(err).toBeLessThanOrEqual(bound);
      return err;
    };

    const s0 = engine.snapshot(w.perf());
    if (process.env.PROBE) console.log('after first sync', JSON.stringify(s0));
    expect(s0.synced).toBe(true);
    // Not vacuous: with 4 ms minimum one-way delays the causal bound is ~4 ms, not hundreds.
    expect(s0.bound!).toBeGreaterThan(3.9);
    expect(s0.bound!).toBeLessThan(6);
    expect(s0.deviceOffset!).toBeGreaterThan(132);
    expect(s0.deviceOffset!).toBeLessThan(136);
    check();

    // 20 minutes of operation; check just before every resync (worst case).
    let lateErrors: number[] = [];
    for (let i = 0; i < 20; i++) {
      await w.advance(engine, 59_000);
      const e = check();
      if (i >= 10) lateErrors.push(e);
      await w.advance(engine, 1_000);
    }
    const snap = engine.snapshot(w.perf());
    if (process.env.PROBE) console.log('after 20 min', JSON.stringify(snap), 'late errors', lateErrors.map((e) => e.toFixed(3)).join(' '));
    expect(snap.driftPpm).not.toBeNull();
    // The monotonic clock runs 35 ppm fast.
    expect(Math.abs(snap.driftPpm! - 35)).toBeLessThan(8);
    // With drift corrected, error after 59 s of extrapolation stays well under
    // the ~2 ms that 35 ppm would accumulate uncorrected.
    expect(Math.max(...lateErrors)).toBeLessThan(0.7);
    lateErrors = [];
    engine.stop();
  });

  it('falls back to the device clock after sleep, then re-anchors', async () => {
    const w = new World(0, -2500, 0.1, 5);
    const engine = new TimeSyncEngine(w.deps(), { ...DEFAULT_CONFIG, clientRes: 0.1 });
    engine.start();
    await engine.syncNow();
    engine.tick(w.perf(), Math.floor(w.utc() + w.deviceError));

    // Device sleeps for an hour; the monotonic clock pauses (as on macOS/iOS).
    w.T += 3_600_000;
    w.paused += 3_600_000;
    engine.resume();
    engine.tick(w.perf(), Math.floor(w.utc() + w.deviceError));

    // Without the fallback we would be an hour behind; with it we are within the device clock's known error.
    const during = engine.snapshot(w.perf());
    expect(during.degraded).toBe(true);
    expect(Math.abs(engine.utcAt(w.perf()) - w.utc())).toBeLessThan(15);

    await engine.syncNow();
    const after = engine.snapshot(w.perf());
    expect(after.degraded).toBe(false);
    expect(Math.abs(engine.utcAt(w.perf()) - w.utc())).toBeLessThanOrEqual(after.bound!);
    engine.stop();
  });

  it('keeps the monotonic estimate when the device clock is stepped', async () => {
    const w = new World(0, 0, 0.1, 11);
    let deviceError = 0;
    const deps = { ...w.deps(), wallNow: () => Math.floor(w.utc() + deviceError) };
    const engine = new TimeSyncEngine(deps, { ...DEFAULT_CONFIG, clientRes: 0.1 });
    engine.start();
    await engine.syncNow();
    engine.tick(w.perf(), deps.wallNow());
    w.T += 16;
    deviceError = 1800; // OS steps the clock by +1.8 s while the page is visible
    engine.tick(w.perf(), deps.wallNow());
    expect(engine.snapshot(w.perf()).degraded).toBe(false);
    expect(Math.abs(engine.utcAt(w.perf()) - w.utc())).toBeLessThan(10);
    await engine.syncNow();
    expect(engine.snapshot(w.perf()).deviceOffset!).toBeGreaterThan(1795);
    engine.stop();
  });

  it('backs off on failures and reports them', async () => {
    const w = new World(0, 0, 0.1, 1);
    let delay = -1;
    const deps: EngineDeps = {
      ...w.deps(),
      exchange: async () => {
        throw new Error('offline');
      },
      setTimer: (fn, ms) => {
        delay = ms;
        return 1;
      },
    };
    const engine = new TimeSyncEngine(deps, { ...DEFAULT_CONFIG, clientRes: 0.1 });
    engine.start();
    await engine.syncNow();
    const s = engine.snapshot(w.perf());
    expect(s.synced).toBe(false);
    expect(s.failures).toBe(1);
    expect(s.error).toBe('offline');
    expect(delay).toBe(2000);
    // Before any sync, the device clock is shown.
    expect(Math.abs(engine.utcAt(w.perf()) - w.utc())).toBeLessThan(2);
    engine.stop();
  });
});
