import { describe, expect, it } from 'vitest';
import { formatAgo, formatBound, formatClock, formatSigned } from '../lib/format';
import { DEFAULT_PREFS, colorOf, decimalsOf, nextColor, sanitizePrefs, shownParts } from '../lib/prefs';
import { allTimeZones, cityName, formatUtcOffset, zoneAbbreviation, zoneOffsetMs } from '../lib/tz';

const H = 3_600_000;

describe('zoneOffsetMs', () => {
  it('handles standard and daylight time', () => {
    expect(zoneOffsetMs('America/Chicago', Date.UTC(2026, 11, 15, 12))).toBe(-6 * H);
    expect(zoneOffsetMs('America/Chicago', Date.UTC(2026, 6, 1, 12))).toBe(-5 * H);
    expect(zoneOffsetMs('Asia/Tokyo', Date.UTC(2026, 11, 15))).toBe(9 * H);
    expect(zoneOffsetMs('Asia/Kolkata', Date.UTC(2026, 11, 15))).toBe(5.5 * H);
    expect(zoneOffsetMs('Asia/Kathmandu', Date.UTC(2026, 11, 15))).toBe(5.75 * H);
    expect(zoneOffsetMs('UTC', Date.UTC(2026, 11, 15))).toBe(0);
  });

  it('switches exactly at a DST transition (Chicago, 2026-03-08 02:00 CST = 08:00 UTC)', () => {
    const t = Date.UTC(2026, 2, 8, 8, 0, 0);
    expect(zoneOffsetMs('America/Chicago', t - 1)).toBe(-6 * H);
    expect(zoneOffsetMs('America/Chicago', t)).toBe(-5 * H);
  });

  it('handles a 30-minute DST zone (Lord Howe)', () => {
    expect(zoneOffsetMs('Australia/Lord_Howe', Date.UTC(2026, 0, 15))).toBe(11 * H);
    expect(zoneOffsetMs('Australia/Lord_Howe', Date.UTC(2026, 6, 15))).toBe(10.5 * H);
  });
});

describe('labels', () => {
  it('formats offsets and names', () => {
    expect(formatUtcOffset(-6 * H)).toBe('UTC−6');
    expect(formatUtcOffset(5.5 * H)).toBe('UTC+5:30');
    expect(formatUtcOffset(0)).toBe('UTC+0');
    expect(cityName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
    expect(cityName('Etc/UTC')).toBe('UTC');
    // Chromium reports legacy ids; we show current names.
    expect(cityName('Asia/Calcutta')).toBe('Kolkata');
    expect(cityName('Europe/Kiev')).toBe('Kyiv');
    expect(cityName('Asia/Saigon')).toBe('Ho Chi Minh');
    expect(allTimeZones()[0]).toBe('UTC');
    expect(allTimeZones().length).toBeGreaterThan(300);
    expect(zoneAbbreviation('UTC', Date.now())).toBe('');
  });

  it('formats the clock', () => {
    const ms = ((13 * 60 + 5) * 60 + 9) * 1000 + 7.9;
    expect(formatClock(ms, false)).toEqual({ hms: '13:05:09', ms: '.007', suffix: '' });
    expect(formatClock(ms, true)).toEqual({ hms: '1:05:09', ms: '.007', suffix: 'PM' });
    expect(formatClock(0, true)).toEqual({ hms: '12:00:00', ms: '.000', suffix: 'AM' });
    expect(formatClock(86_399_999.9, false).hms).toBe('23:59:59');
  });

  it('formats sync numbers', () => {
    expect(formatBound(2.345)).toBe('±2.3 ms');
    expect(formatBound(38.4)).toBe('±38 ms');
    expect(formatBound(1200)).toBe('±1.20 s');
    expect(formatSigned(134.2)).toBe('+134 ms');
    expect(formatSigned(-2345)).toBe('−2.35 s');
    expect(formatSigned(0.2)).toBe('±0 ms');
    expect(formatAgo(500)).toBe('just now');
    expect(formatAgo(42_000)).toBe('42s ago');
    expect(formatAgo(185_000)).toBe('3m ago');
  });
});

describe('prefs', () => {
  it('sanitises stored values', () => {
    expect(sanitizePrefs({ tz: 'Asia/Tokyo', hour: '24', wake: true, chosenDecimals: 0, shown: { date: true, analog: false, moon: true } })).toEqual({
      tz: 'Asia/Tokyo',
      hour: '24',
      wake: true,
      chosenDecimals: 0,
      chosenColor: null,
      shown: { date: true, analog: false },
    });
    expect(sanitizePrefs({ tz: 'Mars/Olympus', hour: 'x', wake: 'yes', chosenDecimals: 4, shown: { date: 'yes' } })).toEqual({
      tz: 'auto',
      hour: 'auto',
      wake: false,
      chosenDecimals: null,
      chosenColor: null,
      shown: {},
    });
    expect(sanitizePrefs(null).tz).toBe('auto');
    // Never chosen, or damaged: follows the default.
    for (const chosenDecimals of [undefined, null, -1, 1.5, '2', NaN]) {
      expect(sanitizePrefs({ chosenDecimals }).chosenDecimals).toBe(null);
    }
    expect(decimalsOf(sanitizePrefs({}))).toBe(1);
    expect(decimalsOf(sanitizePrefs({ chosenDecimals: 3 }))).toBe(3);
    expect(decimalsOf(sanitizePrefs({ chosenDecimals: 0 }))).toBe(0);
    // The old name held the default saved on a first visit, not a choice.
    expect(decimalsOf(sanitizePrefs({ decimals: 3 }))).toBe(1);
  });
});

describe('shown parts', () => {
  it('starts with the digital clock alone', () => {
    expect(shownParts(DEFAULT_PREFS)).toEqual({
      date: false,
      zone: false,
      analog: false,
      digital: true,
      sync: false,
    });
  });

  it('follows the choices and keeps one clock', () => {
    const shown = (s: object) => shownParts(sanitizePrefs({ shown: s }));
    expect(shown({ date: true, analog: true })).toMatchObject({ date: true, analog: true, digital: true });
    expect(shown({ analog: true, digital: false })).toMatchObject({ analog: true, digital: false });
    expect(shown({ digital: false })).toMatchObject({ analog: false, digital: true });
    expect(shown({ analog: false, digital: false })).toMatchObject({ analog: false, digital: true });
  });

  it('keeps the sync readouts on for anyone who had the accuracy line on', () => {
    const shown = (s: object) => shownParts(sanitizePrefs({ shown: s }));
    expect(shown({ accuracy: true })).toMatchObject({ sync: true });
    expect(shown({ accuracy: true, sync: false })).toMatchObject({ sync: true });
    expect(shown({ accuracy: false, sync: true })).toMatchObject({ sync: true });
    expect(shown({ accuracy: false })).toMatchObject({ sync: false });
  });
});

describe('digital clock color', () => {
  it('starts orange and goes through all six in turn', () => {
    let color = colorOf(DEFAULT_PREFS);
    const seen = [color];
    for (let i = 0; i < 6; i++) seen.push((color = nextColor(color)));
    expect(seen).toEqual(['orange', 'red', 'green', 'orange-on-black', 'red-on-black', 'green-on-black', 'orange']);
  });

  it('keeps a saved color and drops an unknown one', () => {
    expect(colorOf(sanitizePrefs({ chosenColor: 'red-on-black' }))).toBe('red-on-black');
    expect(sanitizePrefs({ chosenColor: 'blue' }).chosenColor).toBe(null);
  });
});
