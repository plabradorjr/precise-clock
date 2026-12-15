import { after, connection } from 'next/server';
import { preciseNow, recalibrateIfDue, resolutionMs } from '@/lib/server/hrclock';
import { currentCorrection, ntpDiagnostics, pendingWork } from '@/lib/server/ntp-state';

/**
 * Time endpoint for the browser's NTP-style exchange.
 *
 * t1 is taken as the very first thing the handler does and t2 as the last, so
 * anything in between (including a cold instance's first NTP check) counts as
 * server hold time and is excluded from the measured round trip.
 */

export const maxDuration = 10;

const REGION = process.env.VERCEL_REGION ?? null;
const HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex',
};

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export async function GET(request: Request): Promise<Response> {
  const t1 = preciseNow();
  await connection(); // never prerender or cache this route

  const c = await currentCorrection();
  after(async () => {
    recalibrateIfDue();
    await pendingWork();
  });

  const debug = new URL(request.url).searchParams.has('debug');
  const body = {
    t1: round3(t1 + c.offset),
    t2: 0,
    res: resolutionMs(),
    err: round3(c.err),
    src: c.src,
    ntp: c.ntp,
    region: REGION,
    ...(debug ? { diagnostics: ntpDiagnostics() } : {}),
  };
  body.t2 = round3(preciseNow() + c.offset);
  return Response.json(body, { headers: HEADERS });
}
