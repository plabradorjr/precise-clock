/** Preferences live only in this browser (localStorage). Nothing is sent to the server. */

import { isValidTimeZone } from './tz';

export type HourMode = 'auto' | '12' | '24';

export interface Prefs {
  /** 'auto' follows the device's time zone; otherwise an IANA zone id. */
  tz: string;
  hour: HourMode;
  /** Keep the screen awake while the clock is visible. */
  wake: boolean;
  /** Show frame rate, missed frames and hand accuracy at the bottom of the screen. */
  showStats: boolean;
  /** Digits after the seconds on the digital clock: 0 (whole seconds) to MAX_DECIMALS. */
  decimals: number;
}

export const PREFS_KEY = 'precise-clock:prefs';
/** Three decimals are milliseconds. */
export const MAX_DECIMALS = 3;
export const DEFAULT_PREFS: Prefs = {
  tz: 'auto',
  hour: 'auto',
  wake: false,
  showStats: true,
  /** Hundredths: both buttons have somewhere to go. */
  decimals: 2,
};

export function sanitizePrefs(v: unknown): Prefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const tz = typeof o.tz === 'string' && (o.tz === 'auto' || isValidTimeZone(o.tz)) ? o.tz : 'auto';
  const hour = o.hour === '12' || o.hour === '24' ? o.hour : 'auto';
  const decimals =
    Number.isInteger(o.decimals) && (o.decimals as number) >= 0 && (o.decimals as number) <= MAX_DECIMALS
      ? (o.decimals as number)
      : DEFAULT_PREFS.decimals;
  return { tz, hour, wake: o.wake === true, showStats: o.showStats !== false, decimals };
}

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? sanitizePrefs(JSON.parse(raw)) : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs): void {
  try {
    const next = JSON.stringify(p);
    // Skip identical writes so two open tabs don't ping-pong storage events.
    if (localStorage.getItem(PREFS_KEY) !== next) localStorage.setItem(PREFS_KEY, next);
  } catch {
    /* storage disabled (private mode, quota): the choice lasts for this visit only */
  }
}
