/** Preferences live only in this browser (localStorage). Nothing is sent to the server. */

import { isValidTimeZone } from './tz';

export type HourMode = 'auto' | '12' | '24';

/** Colors of the digital clock, in the order a tap goes through them. */
export const LCD_COLORS = ['orange', 'red', 'green', 'orange-on-black', 'red-on-black', 'green-on-black'] as const;
export type LcdColor = (typeof LCD_COLORS)[number];

/** Parts of the screen that can be shown or hidden, top to bottom. */
export const PARTS = ['date', 'zone', 'analog', 'digital', 'sync'] as const;
export type Part = (typeof PARTS)[number];

/** The first view is the digital clock alone; settings turn the rest on. */
export const DEFAULT_SHOWN: Readonly<Record<Part, boolean>> = {
  date: false,
  zone: false,
  analog: false,
  digital: true,
  sync: false,
};

export interface Prefs {
  /** 'auto' follows the device's time zone; otherwise an IANA zone id. */
  tz: string;
  hour: HourMode;
  /** Keep the screen awake while the clock is visible. */
  wake: boolean;
  /**
   * Digits after the seconds on the digital clock, 0 (whole seconds) to MAX_DECIMALS, once − or +
   * has been pressed; until then null, which follows DEFAULT_DECIMALS. Earlier versions saved the
   * default as `decimals` on every first visit, so that name is ignored: it wasn't a choice.
   */
  chosenDecimals: number | null;
  /** Color of the digital clock once it has been changed; until then null, the first of LCD_COLORS. */
  chosenColor: LcdColor | null;
  /** Parts switched on or off in settings. The rest follow DEFAULT_SHOWN, which may change. */
  shown: Partial<Record<Part, boolean>>;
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
  chosenDecimals: null,
  chosenColor: null,
  shown: {},
};

export function sanitizePrefs(v: unknown): Prefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const tz = typeof o.tz === 'string' && (o.tz === 'auto' || isValidTimeZone(o.tz)) ? o.tz : 'auto';
  const hour = o.hour === '12' || o.hour === '24' ? o.hour : 'auto';
  const d = o.chosenDecimals;
  const chosenDecimals = Number.isInteger(d) && (d as number) >= 0 && (d as number) <= MAX_DECIMALS ? (d as number) : null;
  const s = o.shown && typeof o.shown === 'object' ? (o.shown as Record<string, unknown>) : {};
  const shown: Prefs['shown'] = {};
  for (const part of PARTS) if (typeof s[part] === 'boolean') shown[part] = s[part];
  // The accuracy had a switch of its own before it joined the sync readouts: on, it keeps them on.
  if (s.accuracy === true) shown.sync = true;
  const chosenColor = LCD_COLORS.find((c) => c === o.chosenColor) ?? null;
  return { tz, hour, wake: o.wake === true, chosenDecimals, chosenColor, shown };
}

export function colorOf(p: Prefs): LcdColor {
  return p.chosenColor ?? LCD_COLORS[0];
}

export function nextColor(color: LcdColor): LcdColor {
  return LCD_COLORS[(LCD_COLORS.indexOf(color) + 1) % LCD_COLORS.length];
}

/** What to show. One of the two clocks always stays. */
export function shownParts(p: Prefs): Record<Part, boolean> {
  const shown = { ...DEFAULT_SHOWN, ...p.shown };
  if (!shown.analog && !shown.digital) shown.digital = true;
  return shown;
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
