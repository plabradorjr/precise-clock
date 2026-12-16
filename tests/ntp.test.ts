import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { preciseNow, recalibrate, resolutionMs } from '../lib/server/hrclock';
import {
  buildRequest,
  measure,
  ntpToUnixMs,
  parsePacket,
  parseServerList,
  queryServer,
  rejectReason,
  unixMsToNtp,
} from '../lib/server/ntp';
import { toCorrection } from '../lib/server/ntp-state';

interface Fake {
  port: number;
  close(): void;
}

const running: Fake[] = [];
afterEach(() => {
  while (running.length) running.pop()!.close();
});

/** A local NTP server whose clock is `offsetMs` ahead of ours. */
async function fakeNtp(
  offsetMs: number,
  o: { stratum?: number; leap?: number; rootDelayMs?: number; rootDispMs?: number; kod?: string } = {},
): Promise<Fake> {
  const sock = dgram.createSocket('udp4');
  sock.on('message', (msg, rinfo) => {
    const rx = preciseNow() + offsetMs;
    const b = Buffer.alloc(48);
    b[0] = ((o.leap ?? 0) << 6) | (4 << 3) | 4;
    b[1] = o.kod ? 0 : (o.stratum ?? 2);
    b[2] = 6;
    b.writeInt8(-23, 3);
    b.writeUInt32BE(Math.round(((o.rootDelayMs ?? 1) / 1000) * 65536), 4);
    b.writeUInt32BE(Math.round(((o.rootDispMs ?? 0.5) / 1000) * 65536), 8);
    if (o.kod) b.write(o.kod, 12, 'latin1');
    msg.copy(b, 24, 40, 48);
    const [rs, rf] = unixMsToNtp(rx);
    b.writeUInt32BE(rs, 32);
    b.writeUInt32BE(rf, 36);
    const [ts, tf] = unixMsToNtp(preciseNow() + offsetMs);
    b.writeUInt32BE(ts, 40);
    b.writeUInt32BE(tf, 44);
    sock.send(b, rinfo.port, rinfo.address);
  });
  await new Promise<void>((r) => sock.bind(0, '127.0.0.1', () => r()));
  const fake = { port: sock.address().port, close: () => sock.close() };
  running.push(fake);
  return fake;
}

describe('hrclock', () => {
  it('calibrates to sub-millisecond resolution (retrying under CPU contention)', () => {
    for (let i = 0; i < 10 && resolutionMs() >= 0.1; i++) recalibrate();
    expect(resolutionMs()).toBeLessThan(0.1);
  });

  it('stays consistent with Date.now() in whichever mode it is in', () => {
    let prev = preciseNow();
    let bad = 0;
    for (let i = 0; i < 20_000; i++) {
      // Bracket the read: Date.now() is floor(true ms), so t must fall in [before, after + 1).
      // Bracketing keeps the check valid even if the thread is preempted mid-iteration.
      const tol = resolutionMs() < 0.1 ? 0.05 : 0.5;
      const before = Date.now();
      const t = preciseNow();
      const after = Date.now();
      if (t < prev - (tol > 0.1 ? 1 : 0) || t < before - tol || t >= after + 1 + tol) bad++;
      prev = t;
    }
    expect(bad).toBe(0);
  });
});

describe('NTP timestamps', () => {
  it('round-trips and handles the 2036 era rollover', () => {
    const now = Date.UTC(2026, 11, 15, 21, 0, 0, 123.456);
    const [s, f] = unixMsToNtp(now);
    expect(ntpToUnixMs(s, f, now)).toBeCloseTo(now, 3);

    const after2036 = Date.UTC(2036, 1, 7, 6, 28, 20); // just past era 0 -> 1
    const [s2, f2] = unixMsToNtp(after2036);
    expect(s2).toBeLessThan(10); // seconds field wrapped
    expect(ntpToUnixMs(s2, f2, after2036)).toBeCloseTo(after2036, 3);
  });

  it('validates replies', () => {
    const nonce = Buffer.from('0123456789abcdef', 'hex');
    const req = buildRequest(nonce);
    expect(req[0]).toBe(0x23);
    expect(req.subarray(40, 48).equals(nonce)).toBe(true);

    const reply = Buffer.alloc(48);
    reply[0] = (0 << 6) | (4 << 3) | 4;
    reply[1] = 2;
    nonce.copy(reply, 24);
    reply.writeUInt32BE(1, 40);
    const now = Date.now();
    expect(rejectReason(parsePacket(reply, now), nonce)).toBeNull();
    expect(rejectReason(parsePacket(reply, now), Buffer.alloc(8))).toBe('origin mismatch');
    reply[1] = 0;
    reply.write('RATE', 12, 'latin1');
    expect(rejectReason(parsePacket(reply, now), nonce)).toBe("kiss-o'-death RATE");
    reply[1] = 2;
    reply[0] = (3 << 6) | (4 << 3) | 4;
    expect(rejectReason(parsePacket(reply, now), nonce)).toMatch(/unsynchronised/);
  });

  it('parses server lists', () => {
    expect(parseServerList('a.example, 10.0.0.1:1234,,bad:0')).toEqual([
      { host: 'a.example', port: 123 },
      { host: '10.0.0.1', port: 1234 },
    ]);
    expect(parseServerList(undefined).length).toBeGreaterThan(0);
  });
});

describe('NTP client against a local server', () => {
  it('measures a known offset within its bound', async () => {
    const fake = await fakeNtp(37.25);
    const s = await queryServer({ host: '127.0.0.1', port: fake.port }, { attempts: 3, timeoutMs: 500 });
    expect(Math.abs(s.offset - 37.25)).toBeLessThanOrEqual(s.bound);
    expect(s.delay).toBeLessThan(5);
    expect(s.bound).toBeGreaterThan(1); // includes root delay/2 + root dispersion
  });

  it('fuses several servers and outvotes a falseticker', async () => {
    const a = await fakeNtp(-12);
    const b = await fakeNtp(-12, { rootDispMs: 2 });
    const liar = await fakeNtp(900);
    const { result } = await measure(
      [a, b, liar].map((f) => ({ host: '127.0.0.1', port: f.port })),
      { attempts: 2, timeoutMs: 500 },
    );
    expect(result).not.toBeNull();
    expect(result!.agree).toBe(2);
    expect(result!.total).toBe(3);
    expect(Math.abs(result!.offset + 12)).toBeLessThanOrEqual(result!.bound);

    // A provable 12 ms error is corrected; a consistent clock is left alone.
    const c = toCorrection(result, result!.measuredAtMono, true);
    expect(c.src).toBe('ntp');
    expect(c.offset).toBeCloseTo(result!.offset);
    const small = { ...result!, offset: 0.3, bound: 1.2 };
    const ok = toCorrection(small, 0, true);
    expect(ok).toMatchObject({ src: 'platform', offset: 0, err: 1 });

    // A computer that isn't known to keep good time always follows NTP, and never claims to be exact.
    expect(toCorrection(small, 0, false)).toMatchObject({ src: 'ntp', offset: 0.3, err: 1.2 });
    expect(toCorrection(null, 0, false)).toMatchObject({ src: 'platform', offset: 0, err: 50 });
  });

  it('rejects kiss-o-death and times out cleanly on silence', async () => {
    const kod = await fakeNtp(0, { kod: 'RATE' });
    await expect(queryServer({ host: '127.0.0.1', port: kod.port }, { attempts: 2, timeoutMs: 300 })).rejects.toThrow(
      /kiss/,
    );
    const silent = dgram.createSocket('udp4');
    await new Promise<void>((r) => silent.bind(0, '127.0.0.1', () => r()));
    const t = Date.now();
    await expect(
      queryServer({ host: '127.0.0.1', port: silent.address().port }, { attempts: 1, timeoutMs: 200 }),
    ).rejects.toThrow(/timeout/);
    expect(Date.now() - t).toBeLessThan(400);
    silent.close();
  });
});
