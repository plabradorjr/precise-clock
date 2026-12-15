/**
 * Sub-millisecond wall clock for the server.
 *
 * Date.now() only has 1 ms resolution. We anchor the monotonic high-resolution
 * timer (process.hrtime) to the instant Date.now() ticks over to a new
 * millisecond. Each Date.now() read is bracketed by monotonic reads, so the
 * tick is pinned to a window of a few microseconds; windows widened by thread
 * preemption are rejected and the calibration retries on the next tick.
 * The result: wall-clock timestamps with ~10 µs error, locked to the system
 * clock. A consistency check re-anchors if the system clock is ever stepped.
 */

let anchorWall = 0;
let anchorHr = BigInt(0);
let hiRes = false;
let calibrated = false;
let lastCalibration = -Infinity;

const RECALIBRATE_EVERY_MS = 10 * 60_000;
/** After a failed calibration (heavy CPU contention), retry this often from background work. */
const RETRY_FAILED_MS = 1_000;
const MAX_EDGE_WINDOW_NS = BigInt(20_000); // accept a tick pinned to within 20 µs
const CALIBRATION_BUDGET_NS = BigInt(8_000_000); // never spin more than 8 ms
/** Allowed disagreement with Date.now() before re-anchoring (ms). */
const TOLERANCE_MS = 0.05;

const hr = () => process.hrtime.bigint();

/** Monotonic milliseconds (arbitrary origin). */
export function monotonicMs(): number {
  return Number(hr()) / 1e6;
}

export function recalibrate(): void {
  calibrate();
}

function calibrate(): void {
  calibrated = true;
  lastCalibration = monotonicMs();
  const deadline = hr() + CALIBRATION_BUDGET_NS;
  let prevA = hr();
  let prevW = Date.now();
  for (;;) {
    const a = hr();
    const w = Date.now();
    const b = hr();
    if (w !== prevW) {
      // The tick to `w` happened between the previous Date.now() call (after prevA)
      // and this one (before b).
      if (w === prevW + 1 && b - prevA <= MAX_EDGE_WINDOW_NS) {
        anchorWall = w;
        anchorHr = prevA + (b - prevA) / BigInt(2);
        hiRes = true;
        return;
      }
      // Preempted or skipped a tick: try again on the next one.
    }
    if (b > deadline) break;
    prevA = a;
    prevW = w;
  }
  hiRes = false; // fall back to Date.now() with honest 0.5 ms resolution
}

/** Current UTC (per the system clock) in ms, with sub-millisecond resolution. */
export function preciseNow(): number {
  if (!calibrated) calibrate();
  if (!hiRes) return Date.now() + 0.5; // centre of the 1 ms bucket
  // Bracket the monotonic read with wall reads so preemption can't fake an inconsistency.
  const w1 = Date.now();
  const h = hr();
  const w2 = Date.now();
  const t = anchorWall + Number(h - anchorHr) / 1e6;
  if (t >= w1 - TOLERANCE_MS && t < w2 + 1 + TOLERANCE_MS) return t;
  // The system clock was stepped (or the anchor is stale): re-anchor.
  calibrate();
  return hiRes ? anchorWall + Number(hr() - anchorHr) / 1e6 : Date.now() + 0.5;
}

/** Worst-case error of preciseNow() from timestamp resolution alone (ms). */
export function resolutionMs(): number {
  if (!calibrated) calibrate();
  return hiRes ? 0.01 : 0.5;
}

/** Re-anchor occasionally, or retry a failed calibration. Call outside the timing-critical path. */
export function recalibrateIfDue(): void {
  const since = monotonicMs() - lastCalibration;
  if (since > RECALIBRATE_EVERY_MS || (!hiRes && since > RETRY_FAILED_MS)) calibrate();
}
