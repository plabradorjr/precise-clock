/**
 * Browser-only pieces of the sync: the HTTP exchange (timed with the Resource
 * Timing API when possible) and timer-resolution measurement.
 */

import type { Exchange, NtpInfo, ServerReply } from './time-sync';

/**
 * Smallest observable step of performance.now(). Browsers coarsen timers:
 * 100 µs in Chromium, 5 µs when cross-origin isolated, 1 ms or worse elsewhere.
 */
export function measureTimerResolution(): number {
  let min = Infinity;
  let last = performance.now();
  const deadline = last + 25;
  let steps = 0;
  while (steps < 40) {
    const t = performance.now();
    if (t !== last) {
      const d = t - last;
      if (d > 0 && d < min) min = d;
      last = t;
      steps++;
    }
    if (t > deadline) break;
  }
  return Number.isFinite(min) ? Math.max(0.001, Math.min(min, 100)) : 1;
}

function num(o: Record<string, unknown>, k: string): number {
  const v = o[k];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`bad field ${k}`);
  return v;
}

function parseNtp(v: unknown): NtpInfo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  try {
    return {
      offset: num(o, 'offset'),
      bound: num(o, 'bound'),
      agree: num(o, 'agree'),
      total: num(o, 'total'),
      age: num(o, 'age'),
      servers: Array.isArray(o.servers) ? o.servers.filter((s): s is string => typeof s === 'string') : [],
    };
  } catch {
    return null;
  }
}

export function parseReply(json: unknown): ServerReply {
  if (!json || typeof json !== 'object') throw new Error('bad reply');
  const o = json as Record<string, unknown>;
  return {
    t1: num(o, 't1'),
    t2: num(o, 't2'),
    res: num(o, 'res'),
    err: num(o, 'err'),
    src: o.src === 'ntp' ? 'ntp' : 'platform',
    ntp: parseNtp(o.ntp),
    region: typeof o.region === 'string' ? o.region : null,
  };
}

/** x-vercel-id looks like "cle1::iad1::abcde-1700000000000-0123456789ab"; the first part is the edge PoP. */
export function parsePop(id: string | null): string | null {
  if (!id) return null;
  const parts = id.split('::');
  return parts.length >= 2 && /^[a-z]{3}\d$/.test(parts[0]) ? parts[0] : null;
}

/**
 * The last part of x-vercel-id holds the time the request reached the edge (UTC ms). This isn't
 * documented by Vercel, so anything unexpected counts as "not reported".
 */
export function parseEdgeTime(id: string | null): number | null {
  const m = id?.match(/::[a-z0-9]+-(\d{13})-[0-9a-f]+$/);
  return m ? Number(m[1]) : null;
}

async function resourceEntry(href: string): Promise<PerformanceResourceTiming | null> {
  for (let i = 0; i < 4; i++) {
    const list = performance.getEntriesByName(href, 'resource');
    const e = list[list.length - 1];
    if (e) return e as PerformanceResourceTiming;
    await new Promise((r) => setTimeout(r, i === 0 ? 0 : 4));
  }
  return null;
}

/**
 * One request/response exchange. Prefers Resource Timing's requestStart /
 * responseStart, which are stamped by the network stack and exclude DNS, TLS,
 * connection setup and main-thread scheduling delays.
 */
export function createExchange(endpoint: string): (seq: number) => Promise<Exchange> {
  return async (seq) => {
    const url = new URL(endpoint, location.href);
    url.searchParams.set('s', `${seq}-${Math.random().toString(36).slice(2, 8)}`);
    const href = url.href;
    const init: RequestInit & { priority?: 'high' | 'low' | 'auto' } = {
      cache: 'no-store',
      credentials: 'omit',
      priority: 'high',
    };

    const js0 = performance.now();
    const res = await fetch(href, init);
    const js3 = performance.now();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reply = parseReply(await res.json());

    let t0 = js0;
    let t3 = js3;
    let timing: Exchange['timing'] = 'fetch';
    const e = await resourceEntry(href);
    if (
      e &&
      e.requestStart > 0 &&
      e.responseStart > e.requestStart &&
      e.requestStart >= js0 - 1 &&
      e.responseStart <= js3 + 1
    ) {
      t0 = e.requestStart;
      t3 = e.responseStart;
      timing = 'resource';
    }
    const id = res.headers.get('x-vercel-id');
    return { t0, t3, reply, timing, pop: parsePop(id), edgeAt: parseEdgeTime(id) };
  };
}
