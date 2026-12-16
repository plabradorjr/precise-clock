/**
 * Browser-side clock synchronisation engine (framework-free, unit-testable).
 *
 * Model: UTC(p) = p + base, where p is the monotonic performance.now() timeline.
 *
 * Each HTTP exchange gives a causal interval for `base`:
 *   request sent at client time t0, server stamped it t1 (UTC)  =>  base <= t1 - t0
 *   server stamped reply t2 (UTC), client received at t3         =>  base >= t2 - t3
 * A burst of exchanges is fused with Marzullo's algorithm; the midpoint of the
 * agreed region is the estimate, its half-width the guaranteed precision.
 *
 * On Vercel the data center also reports when the request reached it. That is ~20 ms
 * before the function starts, so it bounds `base` much more tightly than t1.
 *
 * Between syncs the estimate is extrapolated on the monotonic clock, with an
 * optional drift (frequency) correction fitted over recent syncs. Sleep/wake and
 * device clock steps are detected by comparing Date.now() with performance.now().
 */

import { fuse } from './interval';

export type ClockSource = 'ntp' | 'platform';

export interface NtpInfo {
  /** Server platform clock error measured by NTP (ms, + = platform clock behind). */
  offset: number;
  bound: number;
  agree: number;
  total: number;
  /** Age of the NTP measurement on the server (ms). */
  age: number;
  servers: string[];
}

export interface ServerReply {
  /** Server UTC when the request was handled (ms). */
  t1: number;
  /** Server UTC just before the reply was sent (ms). */
  t2: number;
  /** Server timestamp resolution (ms). */
  res: number;
  /** Server clock uncertainty vs UTC that the server vouches for (ms); 0 = platform clock trusted. */
  err: number;
  src: ClockSource;
  ntp: NtpInfo | null;
  region: string | null;
}

export interface Exchange {
  /** Client monotonic time the request left (ms). */
  t0: number;
  /** Client monotonic time the first response byte arrived (ms). */
  t3: number;
  reply: ServerReply;
  timing: 'resource' | 'fetch';
  /** Edge PoP that served the request, if known. */
  pop: string | null;
  /** When the request reached the edge, by the edge's clock (UTC, whole ms), if reported. */
  edgeAt?: number | null;
}

export interface ExchangeInterval {
  center: number;
  half: number;
  rtt: number;
  mid: number;
}

/**
 * The edge stamp is cut to whole ms. It comes from one of many machines whose clocks differ a
 * little: over 400 requests answered by 81 of them, the worst ran about 2 ms behind.
 */
const EDGE_RES_MS = 1;
const EDGE_CLOCK_ERR_MS = 3;

/** Causal interval for `base` from one exchange, widened by timestamp resolutions and server error. */
export function exchangeInterval(x: Exchange, clientRes: number): ExchangeInterval {
  const { t0, t3, reply, edgeAt } = x;
  const slack = reply.res + reply.err;
  const lower = reply.t2 - slack - t3 - clientRes;
  // The request had arrived by t1 at the latest; the edge stamp usually proves it was earlier.
  let arrival = reply.t1;
  let upper = arrival + slack - t0 + clientRes;
  if (edgeAt != null) {
    const viaEdge = edgeAt + EDGE_RES_MS + EDGE_CLOCK_ERR_MS - t0 + clientRes;
    // A stamp that contradicts causality is wrong; ignore it.
    if (viaEdge < upper && viaEdge > lower) {
      arrival = Math.min(arrival, edgeAt + EDGE_RES_MS / 2);
      upper = viaEdge;
    }
  }
  return {
    center: (upper + lower) / 2,
    half: Math.max(0, (upper - lower) / 2),
    rtt: Math.max(0, t3 - t0 - Math.max(0, reply.t2 - arrival)),
    mid: (t0 + t3) / 2,
  };
}

export interface BurstEstimate {
  base: number;
  bound: number;
  /** Monotonic time the estimate refers to. */
  at: number;
  /** Smallest network round trip in the burst (ms). */
  rtt: number;
  agree: number;
  total: number;
  members: number[];
}

export function estimateBurst(xs: readonly Exchange[], clientRes: number): BurstEstimate | null {
  if (xs.length === 0) return null;
  const ivs = xs.map((x) => exchangeInterval(x, clientRes));
  // Fuse relative to a reference to keep magnitudes small (base is ~1.8e12 ms).
  const ref = ivs[0].center;
  const f = fuse(ivs.map((iv) => ({ offset: iv.center - ref, bound: iv.half })));
  if (!f) return null;
  let at = 0;
  for (const i of f.members) at += ivs[i].mid;
  at /= f.members.length;
  return {
    base: ref + f.offset,
    bound: f.bound,
    at,
    rtt: Math.min(...ivs.map((i) => i.rtt)),
    agree: f.agree,
    total: f.total,
    members: f.members,
  };
}

export interface DriftFit {
  /** d(base)/d(p): + means the monotonic clock runs slow. Dimensionless (1e-6 = 1 ppm). */
  slope: number;
  sigma: number;
}

const DRIFT_MIN_POINTS = 3;
const DRIFT_MIN_SPAN_MS = 120_000;
const DRIFT_MAX_SIGMA = 5e-6;
const DRIFT_MAX_ABS = 500e-6;

/** Weighted least-squares fit of base over monotonic time. Bounds are worst-case, so sigma_i = bound/2. */
export function fitDrift(points: ReadonlyArray<{ at: number; base: number; bound: number }>): DriftFit | null {
  if (points.length < DRIFT_MIN_POINTS) return null;
  const x0 = points[0].at;
  const y0 = points[0].base;
  const span = points[points.length - 1].at - x0;
  if (span < DRIFT_MIN_SPAN_MS) return null;

  const weight = (b: number) => 1 / Math.max((b / 2) ** 2, 1e-6);
  let sw = 0;
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    const w = weight(p.bound);
    sw += w;
    sx += w * (p.at - x0);
    sy += w * (p.base - y0);
  }
  const mx = sx / sw;
  const my = sy / sw;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    const w = weight(p.bound);
    const dx = p.at - x0 - mx;
    const dy = p.base - y0 - my;
    sxx += w * dx * dx;
    sxy += w * dx * dy;
  }
  if (!(sxx > 0)) return null;
  const slope = sxy / sxx;
  const sigma = Math.sqrt(1 / sxx);
  if (!(sigma <= DRIFT_MAX_SIGMA) || Math.abs(slope) > DRIFT_MAX_ABS) return null;
  return { slope, sigma };
}

export interface EngineDeps {
  perfNow(): number;
  wallNow(): number;
  exchange(seq: number): Promise<Exchange>;
  isVisible(): boolean;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  sleep(ms: number): Promise<void>;
  /** Called after every burst (the browser clears its Resource Timing buffer here). */
  afterBurst?(): void;
}

export interface EngineConfig {
  /** Client timestamp resolution (ms). */
  clientRes: number;
  firstBurst: number;
  burst: number;
  intervalMs: number;
  burstGapMs: number;
  /** Assumed worst-case drift of the monotonic clock until drift has been measured (ppm). */
  assumedDriftPpm: number;
}

export const DEFAULT_CONFIG: Omit<EngineConfig, 'clientRes'> = {
  firstBurst: 8,
  burst: 6,
  intervalMs: 60_000,
  burstGapMs: 25,
  assumedDriftPpm: 20,
};

const GAP_MS = 2_000;
const JUMP_MS = 250;
const SLEEP_HINT_MS = 5_000;
const MAX_HISTORY = 30;
const HISTORY_WINDOW_MS = 30 * 60_000;

export interface ServerInfo {
  src: ClockSource;
  err: number;
  ntp: NtpInfo | null;
  region: string | null;
  pop: string | null;
}

interface Estimate extends BurstEstimate {
  /** Device wall clock when the sync completed (for "synced N s ago"; survives sleep). */
  wallAt: number;
  timing: 'resource' | 'fetch';
  server: ServerInfo;
  /** Device clock minus UTC (ms): + means the device clock is ahead. */
  deviceOffset: number;
}

export interface Snapshot {
  synced: boolean;
  syncing: boolean;
  /** Showing device-clock fallback after a sleep or clock jump, until the next sync. */
  degraded: boolean;
  bound: number | null;
  syncBound: number | null;
  ageMs: number | null;
  deviceOffset: number | null;
  rtt: number | null;
  agree: number;
  total: number;
  timing: 'resource' | 'fetch' | null;
  server: ServerInfo | null;
  driftPpm: number | null;
  driftSigmaPpm: number | null;
  clientRes: number;
  nextSyncInMs: number | null;
  failures: number;
  error: string | null;
}

function plausible(x: Exchange): boolean {
  const { t0, t3, reply } = x;
  return (
    [t0, t3, reply.t1, reply.t2, reply.res, reply.err].every(Number.isFinite) &&
    t3 >= t0 &&
    t3 - t0 < 30_000 &&
    reply.t2 >= reply.t1 - 1 &&
    reply.res >= 0 &&
    reply.err >= 0
  );
}

export class TimeSyncEngine {
  private est: Estimate | null = null;
  private history: Array<{ at: number; base: number; bound: number }> = [];
  private drift: DriftFit | null = null;
  private wallMinusPerf: number;
  private fallback = false;
  private resumeHint = false;
  private lastTick: { perf: number; wall: number } | null = null;
  private inflight: Promise<void> | null = null;
  private timer: unknown = null;
  private nextAt: number | null = null;
  private failures = 0;
  private error: string | null = null;
  private seq = 0;
  private stopped = true;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly deps: EngineDeps,
    private readonly cfg: EngineConfig,
  ) {
    this.wallMinusPerf = deps.wallNow() - deps.perfNow();
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.syncNow();
  }

  stop(): void {
    this.stopped = true;
    this.cancelTimer();
    this.nextAt = null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** Best estimate of UTC (ms since epoch) at monotonic time `p`. */
  utcAt(p: number): number {
    const est = this.est;
    if (!est || this.fallback) return p + this.wallMinusPerf - (est ? est.deviceOffset : 0);
    return p + est.base + (this.drift ? this.drift.slope : 0) * (p - est.at);
  }

  /** Guaranteed precision (ms) at monotonic time `p`, growing with time since the last sync. */
  boundAt(p: number): number | null {
    const est = this.est;
    if (!est || this.fallback) return null;
    const rate = this.drift ? Math.max(3 * this.drift.sigma, 1e-6) : this.cfg.assumedDriftPpm * 1e-6;
    return est.bound + rate * Math.abs(p - est.at);
  }

  /** Call once per frame with performance.now() and Date.now() read back to back. */
  tick(perf: number, wall: number): void {
    const prev = this.lastTick;
    this.lastTick = { perf, wall };
    this.wallMinusPerf = wall - perf;
    if (!prev) return;

    const dPerf = perf - prev.perf;
    const mismatch = wall - prev.wall - dPerf;
    if (Math.abs(mismatch) > JUMP_MS) {
      // The two clocks disagree about how much time passed. Either the monotonic
      // clock paused while the device slept (macOS/iOS/Android do this), or the
      // device clock was stepped.
      const sleepLikely = this.resumeHint || dPerf > GAP_MS || mismatch > SLEEP_HINT_MS;
      this.resumeHint = false;
      if (sleepLikely) {
        // Trust the device clock (minus its last known error) until a fresh sync.
        this.fallback = true;
        this.history = [];
        this.drift = null;
      }
      // Otherwise the device clock stepped: the monotonic estimate still holds,
      // only the displayed device offset is stale.
      void this.syncNow();
      this.emit();
      return;
    }
    if (dPerf > GAP_MS || this.resumeHint) {
      this.resumeHint = false;
      this.resyncIfStale();
    }
  }

  /** Page became visible again or was restored from the back/forward cache. */
  resume(): void {
    this.resumeHint = true;
    this.resyncIfStale();
  }

  /** Page hidden: stop polling (timers would be throttled anyway). */
  suspend(): void {
    this.cancelTimer();
    this.nextAt = null;
  }

  private ageMs(): number | null {
    return this.est ? Math.max(0, this.deps.wallNow() - this.est.wallAt) : null;
  }

  private resyncIfStale(): void {
    if (this.stopped || this.inflight) return;
    const age = this.ageMs();
    if (age === null || age > this.cfg.intervalMs / 2) void this.syncNow();
    else this.schedule(this.cfg.intervalMs - age);
  }

  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.inflight) return this.inflight;
    this.cancelTimer();
    this.nextAt = null;
    this.inflight = this.runSync().finally(() => {
      this.inflight = null;
      this.emit();
    });
    this.emit();
    return this.inflight;
  }

  private async runSync(): Promise<void> {
    const n = this.est ? this.cfg.burst : this.cfg.firstBurst;
    const xs: Exchange[] = [];
    let errors = 0;
    for (let i = 0; i < n && errors < 3 && !this.stopped; i++) {
      try {
        const x = await this.deps.exchange(++this.seq);
        if (plausible(x)) xs.push(x);
        else errors++;
      } catch (e) {
        errors++;
        this.error = e instanceof Error ? e.message : String(e);
      }
      if (i < n - 1) await this.deps.sleep(this.cfg.burstGapMs);
    }
    this.deps.afterBurst?.();
    if (this.stopped) return;

    const b = estimateBurst(xs, this.cfg.clientRes);
    if (!b) {
      this.failures++;
      this.schedule(Math.min(60_000, 2_000 * 2 ** (this.failures - 1)));
      return;
    }
    this.accept(b, xs);
  }

  private accept(b: BurstEstimate, xs: Exchange[]): void {
    // If the new interval is incompatible with the extrapolated old one, the
    // monotonic timeline jumped (e.g. an undetected sleep): start a new drift epoch.
    if (this.est && !this.fallback) {
      const predictedBase = this.utcAt(b.at) - b.at;
      const tolerance = (this.boundAt(b.at) ?? Infinity) + b.bound;
      if (Math.abs(predictedBase - b.base) > tolerance) {
        this.history = [];
        this.drift = null;
      }
    }
    this.history.push({ at: b.at, base: b.base, bound: b.bound });
    const cutoff = b.at - HISTORY_WINDOW_MS;
    this.history = this.history.filter((p) => p.at >= cutoff).slice(-MAX_HISTORY);
    this.drift = fitDrift(this.history);

    const members = b.members.map((i) => xs[i]);
    const latest = members[members.length - 1];
    const perf = this.deps.perfNow();
    const wall = this.deps.wallNow();
    this.wallMinusPerf = wall - perf;
    this.est = {
      ...b,
      wallAt: wall,
      timing: members.every((x) => x.timing === 'resource') ? 'resource' : 'fetch',
      server: {
        src: latest.reply.src,
        err: Math.max(...members.map((x) => x.reply.err)),
        ntp: latest.reply.ntp,
        region: latest.reply.region,
        pop: latest.pop,
      },
      deviceOffset: 0,
    };
    this.fallback = false;
    // Date.now() is floor(device ms); +0.5 centres it.
    this.est.deviceOffset = wall + 0.5 - this.utcAt(perf);
    this.failures = 0;
    this.error = null;
    this.schedule(this.cfg.intervalMs);
  }

  private schedule(ms: number): void {
    this.cancelTimer();
    if (this.stopped || !this.deps.isVisible()) {
      this.nextAt = null;
      return;
    }
    this.nextAt = this.deps.perfNow() + ms;
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      void this.syncNow();
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timer !== null) {
      this.deps.clearTimer(this.timer);
      this.timer = null;
    }
  }

  snapshot(p: number): Snapshot {
    const est = this.est;
    return {
      synced: est !== null,
      syncing: this.inflight !== null,
      degraded: this.fallback,
      bound: this.boundAt(p),
      syncBound: est ? est.bound : null,
      ageMs: this.ageMs(),
      deviceOffset: est ? est.deviceOffset : null,
      rtt: est ? est.rtt : null,
      agree: est ? est.agree : 0,
      total: est ? est.total : 0,
      timing: est ? est.timing : null,
      server: est ? est.server : null,
      driftPpm: this.drift ? -this.drift.slope * 1e6 : null,
      driftSigmaPpm: this.drift ? this.drift.sigma * 1e6 : null,
      clientRes: this.cfg.clientRes,
      nextSyncInMs: this.nextAt !== null ? Math.max(0, this.nextAt - p) : null,
      failures: this.failures,
      error: this.error,
    };
  }
}
