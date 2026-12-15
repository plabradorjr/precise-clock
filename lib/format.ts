const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const pad3 = (n: number) => (n < 10 ? `00${n}` : n < 100 ? `0${n}` : `${n}`);

export interface ClockText {
  hms: string;
  ms: string;
  suffix: string;
}

/** Digital readout from milliseconds since local midnight (truncated, like any clock). */
export function formatClock(msOfDay: number, hour12: boolean): ClockText {
  const t = Math.floor(msOfDay);
  const h = Math.floor(t / 3_600_000) % 24;
  const m = Math.floor(t / 60_000) % 60;
  const s = Math.floor(t / 1000) % 60;
  const ms = `.${pad3(t % 1000)}`;
  if (hour12) return { hms: `${h % 12 || 12}:${pad2(m)}:${pad2(s)}`, ms, suffix: h < 12 ? 'AM' : 'PM' };
  return { hms: `${pad2(h)}:${pad2(m)}:${pad2(s)}`, ms, suffix: '' };
}

/** "±2.4 ms", "±38 ms", "±1.20 s". */
export function formatBound(ms: number): string {
  if (ms < 10) return `±${ms.toFixed(1)} ms`;
  if (ms < 1000) return `±${Math.round(ms)} ms`;
  return `±${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

/** Signed duration for the device-clock error: "+134 ms", "−2.35 s", "+4.0 min". */
export function formatSigned(ms: number): string {
  const a = Math.abs(ms);
  if (a < 0.5) return '±0 ms';
  const sign = ms > 0 ? '+' : '−';
  if (a < 1000) return `${sign}${Math.round(a)} ms`;
  if (a < 60_000) return `${sign}${(a / 1000).toFixed(a < 10_000 ? 2 : 1)} s`;
  if (a < 3_600_000) return `${sign}${(a / 60_000).toFixed(1)} min`;
  return `${sign}${(a / 3_600_000).toFixed(1)} h`;
}

export function formatAgo(ms: number): string {
  if (ms < 2000) return 'just now';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

/** Precise duration for the details panel: "9.62 ms", "180 µs". */
export function formatDuration(ms: number): string {
  if (ms < 1) return `${Math.round(ms * 1000)} µs`;
  if (ms < 100) return `${ms.toFixed(2)} ms`;
  return `${Math.round(ms)} ms`;
}

export function prefers12Hour(): boolean {
  try {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    return hc === 'h12' || hc === 'h11';
  } catch {
    return false;
  }
}
