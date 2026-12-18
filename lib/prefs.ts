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
  /**
   * Digits after the seconds on the digital clock, 0 (whole seconds) to MAX_DECIMALS, once − or +
   * has been pressed; until then null, which follows DEFAULT_DECIMALS. Earlier versions saved the
   * default as `decimals` on every first visit, so that name is ignored: it wasn't a choice.
   */
  chosenDecimals: number | null;
}

export const PREFS_KEY = 'precise-clock:prefs';
/** Three decimals are milliseconds. */
export const MAX_DECIMALS = 3;
/** Tenths: both buttons have somewhere to go. */
export const DEFAULT_DECIMALS = 1;
export const DEFAULT_PREFS: Prefs = {
  tz: 'auto',
  hour: 'auto',
  wake: false,
  showStats: true,
  chosenDecimals: null,
};

export function sanitizePrefs(v: unknown): Prefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const tz = typeof o.tz === 'string' && (o.tz === 'auto' || isValidTimeZone(o.tz)) ? o.tz : 'auto';
  const hour = o.hour === '12' || o.hour === '24' ? o.hour : 'auto';
  const d = o.chosenDecimals;
  const chosenDecimals = Number.isInteger(d) && (d as number) >= 0 && (d as number) <= MAX_DECIMALS ? (d as number) : null;
  return { tz, hour, wake: o.wake === true, showStats: o.showStats !== false, chosenDecimals };
}

/** Digits to show after the seconds. */
export function decimalsOf(p: Prefs): number {
  return p.chosenDecimals ?? DEFAULT_DECIMALS;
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
