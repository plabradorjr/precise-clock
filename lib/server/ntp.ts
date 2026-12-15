/**
 * Minimal SNTPv4 client (RFC 5905) used to verify, and if needed correct, the
 * server's own clock against several public time servers.
 */

import dgram from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { fuse } from '../interval';
import { monotonicMs, preciseNow, resolutionMs } from './hrclock';

export const NTP_UNIX_EPOCH_DELTA_S = 2_208_988_800;
const TWO_32 = 4_294_967_296;
const ERA_MS = TWO_32 * 1000;

export interface ServerSpec {
  host: string;
  port: number;
}

/**
 * Non-leap-smearing sources only: Google and AWS smear leap seconds, and mixing
 * smeared with unsmeared servers is explicitly discouraged by both.
 */
export const DEFAULT_SERVERS: ServerSpec[] = [
  { host: 'time.cloudflare.com', port: 123 },
  { host: '0.pool.ntp.org', port: 123 },
  { host: '1.pool.ntp.org', port: 123 },
];

/** Parse "host[:port],host[:port]" (IPv4 or hostnames). */
export function parseServerList(spec: string | undefined, fallback: ServerSpec[] = DEFAULT_SERVERS): ServerSpec[] {
  if (!spec) return fallback;
  const out: ServerSpec[] = [];
  for (const raw of spec.split(',')) {
    const s = raw.trim();
    if (!s) continue;
    const i = s.lastIndexOf(':');
    const port = i > 0 ? Number(s.slice(i + 1)) : 123;
    const host = i > 0 ? s.slice(0, i) : s;
    if (host && Number.isInteger(port) && port > 0 && port < 65536) out.push({ host, port });
  }
  return out.length ? out : fallback;
}

/** NTP timestamp -> Unix ms, choosing the NTP era (2036 rollover) nearest `nearMs`. */
export function ntpToUnixMs(seconds: number, fraction: number, nearMs: number): number {
  const ms = (seconds - NTP_UNIX_EPOCH_DELTA_S) * 1000 + (fraction / TWO_32) * 1000;
  return ms + Math.round((nearMs - ms) / ERA_MS) * ERA_MS;
}

/** Unix ms -> NTP [seconds, fraction] (wraps correctly past 2036). */
export function unixMsToNtp(ms: number): [number, number] {
  const s = Math.floor(ms / 1000);
  const frac = Math.floor((ms / 1000 - s) * TWO_32);
  return [(s + NTP_UNIX_EPOCH_DELTA_S) >>> 0, Math.min(frac, TWO_32 - 1) >>> 0];
}

export interface NtpPacket {
  leap: number;
  version: number;
  mode: number;
  stratum: number;
  precision: number;
  rootDelay: number;
  rootDispersion: number;
  refId: string;
  origin: Buffer;
  receive: number;
  transmit: number;
  transmitIsZero: boolean;
}

/** Client request: LI=0, VN=4, Mode=3, random transmit timestamp (echoed back as origin). */
export function buildRequest(nonce: Buffer): Buffer {
  if (nonce.length !== 8) throw new Error('nonce must be 8 bytes');
  const b = Buffer.alloc(48);
  b[0] = (0 << 6) | (4 << 3) | 3;
  nonce.copy(b, 40);
  return b;
}

export function parsePacket(b: Buffer, nearMs: number): NtpPacket {
  if (b.length < 48) throw new Error('short NTP packet');
  const stratum = b[1];
  const ref = b.subarray(12, 16);
  return {
    leap: b[0] >> 6,
    version: (b[0] >> 3) & 7,
    mode: b[0] & 7,
    stratum,
    precision: b.readInt8(3),
    rootDelay: (b.readUInt32BE(4) / 65536) * 1000,
    rootDispersion: (b.readUInt32BE(8) / 65536) * 1000,
    refId: stratum <= 1 ? ref.toString('latin1').replace(/\0+$/, '') : Array.from(ref).join('.'),
    origin: Buffer.from(b.subarray(24, 32)),
    receive: ntpToUnixMs(b.readUInt32BE(32), b.readUInt32BE(36), nearMs),
    transmit: ntpToUnixMs(b.readUInt32BE(40), b.readUInt32BE(44), nearMs),
    transmitIsZero: b.readUInt32BE(40) === 0 && b.readUInt32BE(44) === 0,
  };
}

/** Returns a reason string if the reply must be discarded, else null. */
export function rejectReason(p: NtpPacket, nonce: Buffer): string | null {
  if (!p.origin.equals(nonce)) return 'origin mismatch';
  if (p.mode !== 4) return `unexpected mode ${p.mode}`;
  if (p.version < 3 || p.version > 4) return `unexpected version ${p.version}`;
  if (p.stratum === 0) return `kiss-o'-death ${p.refId || '?'}`;
  if (p.stratum > 15) return 'server unsynchronised (stratum 16)';
  if (p.leap === 3) return 'server unsynchronised (leap indicator 3)';
  if (p.transmitIsZero) return 'zero transmit timestamp';
  if (p.rootDelay / 2 + p.rootDispersion > 1000) return 'root distance too large';
  return null;
}

export interface NtpSample {
  server: string;
  address: string;
  /** UTC minus local system clock (ms). */
  offset: number;
  /** Network round trip excluding server hold time (ms). */
  delay: number;
  /** Root distance: guaranteed half-width around `offset` (ms). */
  bound: number;
  stratum: number;
  refId: string;
}

export function computeSample(server: string, address: string, t1: number, t4: number, p: NtpPacket): NtpSample {
  const offset = (p.receive - t1 + (p.transmit - t4)) / 2;
  const delay = Math.max(0, t4 - t1 - (p.transmit - p.receive));
  const precision = 2 ** p.precision * 1000;
  const bound = delay / 2 + p.rootDelay / 2 + p.rootDispersion + precision + resolutionMs();
  return { server, address, offset, delay, bound, stratum: p.stratum, refId: p.refId };
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} timeout`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

interface RawExchange {
  t1: number;
  t4: number;
  packet: NtpPacket;
  nonce: Buffer;
}

function exchangeOnce(socket: dgram.Socket, address: string, port: number, timeoutMs: number): Promise<RawExchange> {
  return new Promise((resolve, reject) => {
    const nonce = randomBytes(8);
    let t1 = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('error', onError);
      fn();
    };
    const onMessage = (msg: Buffer, rinfo: dgram.RemoteInfo) => {
      const t4 = preciseNow();
      if (rinfo.address !== address || rinfo.port !== port) return;
      if (msg.length < 48 || !msg.subarray(24, 32).equals(nonce)) return; // stray or late reply
      try {
        const packet = parsePacket(msg, t4);
        finish(() => resolve({ t1, t4, packet, nonce }));
      } catch (e) {
        finish(() => reject(e));
      }
    };
    const onError = (err: Error) => finish(() => reject(err));

    timer = setTimeout(() => finish(() => reject(new Error('timeout'))), timeoutMs);
    socket.on('message', onMessage);
    socket.on('error', onError);
    t1 = preciseNow();
    socket.send(buildRequest(nonce), port, address, (err) => {
      if (err) finish(() => reject(err));
    });
  });
}

export interface QueryOptions {
  attempts: number;
  timeoutMs: number;
}

/** Query one server a few times and keep the lowest-delay valid reply. */
export async function queryServer(spec: ServerSpec, opts: QueryOptions): Promise<NtpSample> {
  const address = isIP(spec.host)
    ? spec.host
    : (await withTimeout(lookup(spec.host, { family: 4 }), opts.timeoutMs, 'dns')).address;
  const name = spec.port === 123 ? spec.host : `${spec.host}:${spec.port}`;
  const socket = dgram.createSocket('udp4');
  socket.unref();
  try {
    let best: NtpSample | null = null;
    let lastError: unknown = null;
    for (let i = 0; i < opts.attempts; i++) {
      try {
        const { t1, t4, packet, nonce } = await exchangeOnce(socket, address, spec.port, opts.timeoutMs);
        const reason = rejectReason(packet, nonce);
        if (reason) {
          lastError = new Error(reason);
          if (packet.stratum === 0) break; // kiss-o'-death: stop asking
          continue;
        }
        const s = computeSample(name, address, t1, t4, packet);
        if (!best || s.delay < best.delay) best = s;
      } catch (e) {
        lastError = e;
      }
    }
    if (!best) throw lastError instanceof Error ? lastError : new Error('no valid reply');
    return best;
  } finally {
    socket.close();
  }
}

export interface NtpResult {
  /** UTC minus local system clock (ms). */
  offset: number;
  bound: number;
  agree: number;
  total: number;
  /** All valid samples; `agreeing` lists the ones that support the estimate. */
  samples: NtpSample[];
  agreeing: string[];
  measuredAtMono: number;
}

export interface MeasureOutcome {
  result: NtpResult | null;
  errors: string[];
}

/** Query all servers in parallel and fuse them with Marzullo's algorithm. */
export async function measure(
  servers: ServerSpec[],
  opts: QueryOptions = { attempts: 2, timeoutMs: 400 },
): Promise<MeasureOutcome> {
  const settled = await Promise.allSettled(servers.map((s) => queryServer(s, opts)));
  const samples: NtpSample[] = [];
  const errors: string[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') samples.push(r.value);
    else errors.push(`${servers[i].host}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
  });
  if (samples.length === 0) return { result: null, errors };

  const ref = samples[0].offset;
  const f = fuse(samples.map((s) => ({ offset: s.offset - ref, bound: s.bound })));
  if (!f) return { result: null, errors };
  return {
    result: {
      offset: ref + f.offset,
      bound: f.bound,
      agree: f.agree,
      total: f.total,
      samples,
      agreeing: f.members.map((i) => samples[i].server),
      measuredAtMono: monotonicMs(),
    },
    errors,
  };
}
