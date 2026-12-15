/** Time-zone helpers built on Intl (full IANA database in every modern browser). */

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();
const nameFormatters = new Map<string, Intl.DateTimeFormat>();

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** UTC offset of `tz` at instant `utcMs`, in ms (e.g. -21_600_000 for Chicago in winter). */
export function zoneOffsetMs(tz: string, utcMs: number): number {
  let f = offsetFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    offsetFormatters.set(tz, f);
  }
  const whole = Math.floor(utcMs / 1000) * 1000;
  let y = 1970;
  let mo = 1;
  let d = 1;
  let h = 0;
  let mi = 0;
  let s = 0;
  for (const p of f.formatToParts(whole)) {
    switch (p.type) {
      case 'year':
        y = Number(p.value);
        break;
      case 'month':
        mo = Number(p.value);
        break;
      case 'day':
        d = Number(p.value);
        break;
      case 'hour':
        h = Number(p.value) % 24;
        break;
      case 'minute':
        mi = Number(p.value);
        break;
      case 'second':
        s = Number(p.value);
        break;
    }
  }
  return Date.UTC(y, mo - 1, d, h, mi, s) - whole;
}

/** "UTC−6", "UTC+5:30", "UTC+0" (true minus sign). */
export function formatUtcOffset(ms: number): string {
  const total = Math.round(ms / 60_000);
  const sign = total < 0 ? '−' : '+';
  const abs = Math.abs(total);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/**
 * Chromium still reports some pre-2022 identifiers (Asia/Calcutta, Europe/Kiev…).
 * They stay valid as stored values; we only display the current names.
 */
const MODERN_IDS: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
};

export function displayId(tz: string): string {
  return MODERN_IDS[tz] ?? tz;
}

export function cityName(tz: string): string {
  if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'Etc/GMT') return 'UTC';
  return (displayId(tz).split('/').pop() ?? tz).replace(/_/g, ' ');
}

export function regionName(tz: string): string {
  const parts = displayId(tz).split('/');
  return parts.length > 1 ? parts.slice(0, -1).join(' · ').replace(/_/g, ' ') : '';
}

/** Localised zone name ("CST", "Central Standard Time", "GMT+9", …). */
export function zoneName(tz: string, utcMs: number, style: 'short' | 'long'): string {
  const key = `${tz}|${style}`;
  let f = nameFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, { timeZone: tz, timeZoneName: style });
    nameFormatters.set(key, f);
  }
  return f.formatToParts(utcMs).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/** Short abbreviation only when it adds information beyond the numeric offset. */
export function zoneAbbreviation(tz: string, utcMs: number): string {
  const short = zoneName(tz, utcMs, 'short');
  return /^(GMT|UTC)([+\-−]|$)/.test(short) ? '' : short;
}

const FALLBACK_ZONES = [
  'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver', 'America/Phoenix',
  'America/Chicago', 'America/New_York', 'America/Toronto', 'America/Mexico_City', 'America/Sao_Paulo',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Moscow',
  'Africa/Cairo', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Bangkok', 'Asia/Shanghai',
  'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Manila', 'Asia/Seoul', 'Asia/Tokyo', 'Australia/Sydney',
  'Pacific/Auckland',
];

/** Every IANA zone the browser knows, plus UTC. */
export function allTimeZones(): string[] {
  let list: string[] = [];
  try {
    list = Intl.supportedValuesOf('timeZone');
  } catch {
    /* very old browser */
  }
  if (list.length === 0) list = FALLBACK_ZONES;
  return [...new Set(['UTC', ...list])];
}
