/**
 * Per-instance NTP verification state. Fluid compute keeps instances warm, so a
 * measurement is reused for many requests and refreshed in the background.
 */

import { monotonicMs } from './hrclock';
import { DEFAULT_SERVERS, measure, parseServerList, type NtpResult } from './ntp';

const REFRESH_AFTER_MS = 5 * 60_000;
const EXPIRE_AFTER_MS = 30 * 60_000;
const RETRY_AFTER_MS = 60_000;
/** A cold instance waits this long for its first NTP check (between t1 and t2, so it never inflates the measured RTT). */
const COLD_WAIT_MS = 250;

/**
 * Vercel's clocks are disciplined by AWS; allow them 1 ms. Anywhere else (such as a laptop
 * running `next dev`) the clock can't be taken on trust: use NTP, or admit not knowing.
 */
const VERCEL_CLOCK_ERR_MS = 1;
const UNVERIFIED_CLOCK_ERR_MS = 50;

const servers = parseServerList(process.env.NTP_SERVERS, DEFAULT_SERVERS);
const disabled = process.env.NTP_DISABLE === '1';

let last: NtpResult | null = null;
let inflight: Promise<NtpResult | null> | null = null;
let lastAttempt = -Infinity;
let attempts = 0;
let lastErrors: string[] = [];

function refresh(): Promise<NtpResult | null> {
  if (inflight) return inflight;
  lastAttempt = monotonicMs();
  attempts++;
  inflight = measure(servers)
    .then(({ result, errors }) => {
      lastErrors = errors;
      if (result) last = result;
      return result;
    })
    .catch((e: unknown) => {
      lastErrors = [e instanceof Error ? e.message : String(e)];
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export interface NtpSummary {
  offset: number;
  bound: number;
  agree: number;
  total: number;
  age: number;
  servers: string[];
}

export interface Correction {
  /** Added to the platform clock (ms). */
  offset: number;
  /** How far the resulting time can be from UTC (ms). */
  err: number;
  src: 'ntp' | 'platform';
  ntp: NtpSummary | null;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * On Vercel the platform clock is trusted unless NTP proves it wrong: a correction is applied
 * only when the sources agree and the measured offset exceeds its own error bound. Elsewhere
 * NTP is used whenever the sources agree.
 */
export function toCorrection(
  r: NtpResult | null,
  nowMono: number,
  trustPlatform = process.env.VERCEL === '1',
): Correction {
  const platformErr = trustPlatform ? VERCEL_CLOCK_ERR_MS : UNVERIFIED_CLOCK_ERR_MS;
  if (!r) return { offset: 0, err: platformErr, src: 'platform', ntp: null };
  const ntp: NtpSummary = {
    offset: round3(r.offset),
    bound: round3(r.bound),
    agree: r.agree,
    total: r.total,
    age: Math.round(nowMono - r.measuredAtMono),
    servers: r.agreeing,
  };
  const consensus = r.total < 2 || r.agree >= 2;
  if (consensus && (!trustPlatform || Math.abs(r.offset) > r.bound)) {
    return { offset: r.offset, err: r.bound, src: 'ntp', ntp };
  }
  return { offset: 0, err: platformErr, src: 'platform', ntp };
}

export async function currentCorrection(): Promise<Correction> {
  if (disabled) return toCorrection(null, 0);
  const now = monotonicMs();
  const age = last ? now - last.measuredAtMono : Infinity;
  if (age > REFRESH_AFTER_MS && !inflight && now - lastAttempt > RETRY_AFTER_MS) void refresh();

  let r = age <= EXPIRE_AFTER_MS ? last : null;
  if (!r && inflight && attempts === 1) {
    r = await Promise.race([inflight, new Promise<null>((res) => setTimeout(() => res(null), COLD_WAIT_MS))]);
  }
  return toCorrection(r, monotonicMs());
}

/** In-flight background work, for `after()` to keep the instance alive until it finishes. */
export function pendingWork(): Promise<unknown> | null {
  return inflight;
}

export function ntpDiagnostics(): { servers: string[]; errors: string[]; attempts: number } {
  return { servers: servers.map((s) => s.host), errors: lastErrors, attempts };
}
