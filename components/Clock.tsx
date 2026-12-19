'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import About from './About';
import AnalogFace from './AnalogFace';
import DigitalFace from './DigitalFace';
import Panel from './Panel';
import Settings from './Settings';
import ZonePicker from './ZonePicker';
import { createExchange, measureTimerResolution } from '@/lib/browser';
import { formatAgo, formatBound, formatClock, formatDuration, formatSigned, prefers12Hour } from '@/lib/format';
import { FrameStats, SECOND_HAND_DEG_PER_MS, handErrorMs, type FrameSnapshot } from '@/lib/frame-stats';
import {
  DEFAULT_DECIMALS,
  DEFAULT_PREFS,
  MAX_DECIMALS,
  PREFS_KEY,
  PARTS,
  colorOf,
  decimalsOf,
  nextColor,
  shownParts,
  loadPrefs,
  savePrefs,
  type Prefs,
} from '@/lib/prefs';
import { DIGIT_HEIGHT, DIGIT_WIDTH, SEGMENT_THICKNESS, digitPath } from '@/lib/segments';
import { DEFAULT_CONFIG, TimeSyncEngine, type Snapshot } from '@/lib/time-sync';
import { cityName, formatUtcOffset, systemTimeZone, zoneAbbreviation, zoneOffsetMs } from '@/lib/tz';

const DAY_MS = 86_400_000;
/** Small orbit for the whole layout, one step per minute, to spare OLED panels from burn-in. */
const ORBIT = [
  [0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
] as const;

/**
 * The date as weekday, month, day and year ("Tuesday", "Dec", "15", "2026"), each in the
 * reader's language, and the whole date as it is said ("Tuesday, December 15, 2026"), for screen
 * readers.
 */
const dateFormats = new Map<string, Intl.DateTimeFormat[]>();
function datePieces(tz: string, utc: number): [pieces: string[], spoken: string] {
  let f = dateFormats.get(tz);
  if (!f) {
    f = [
      ...(['weekday', 'month', 'day', 'year'] as const).map(
        (unit) =>
          new Intl.DateTimeFormat(undefined, {
            // The weekday in full, the month short.
            [unit]: unit === 'weekday' ? 'long' : unit === 'month' ? 'short' : 'numeric',
            timeZone: tz,
          }),
      ),
      new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: tz }),
    ];
    dateFormats.set(tz, f);
  }
  return [f.slice(0, 4).map((format) => format.format(utc)), f[4].format(utc)];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** From one digit to the next, with the gap the digital clock leaves between its own. */
const DIGIT_STEP = DIGIT_WIDTH + 12;
/** Height of the date's digits in font sizes: that of its capital letters. */
const DATE_DIGIT_EM = 0.72;
/** A 1 lights only the right edge of its cell; at the start of a number, the empty rest would read as a space. */
const LEADING_ONE_TRIM = DIGIT_WIDTH - SEGMENT_THICKNESS - 2;

/** A run of digits in the digital clock's seven segments, as tall as the date's capitals. */
function segmentDigits(digits: string): SVGSVGElement {
  const trim = digits.startsWith('1') ? LEADING_ONE_TRIM : 0;
  const width = digits.length * DIGIT_STEP - (DIGIT_STEP - DIGIT_WIDTH) - trim;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'date-digits');
  svg.setAttribute('viewBox', `${trim} 0 ${width} ${DIGIT_HEIGHT}`);
  svg.style.width = `${((width / DIGIT_HEIGHT) * DATE_DIGIT_EM).toFixed(3)}em`;
  svg.style.height = `${DATE_DIGIT_EM}em`;
  [...digits].forEach((char, i) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', digitPath(char));
    path.setAttribute('transform', `translate(${i * DIGIT_STEP} 0)`);
    svg.append(path);
  });
  return svg;
}

/**
 * The date in the look of the digital clock, as "TUESDAY DEC 15 2026": numbers in its
 * seven-segment digits, words in the capitals of its AM and PM (the stylesheet sets those, and the
 * slant), and an even gap between the pieces. Words around numbers, as in "15日", stay beside them.
 */
function renderDate(el: HTMLElement, pieces: string[]): void {
  el.replaceChildren(
    ...pieces.flatMap((piece, i) => {
      const gap = document.createElement('span');
      gap.className = 'date-gap';
      const runs = piece.split(/([0-9]+)/).filter(Boolean);
      const shown = runs.map((run): Element => {
        if (/^[0-9]+$/.test(run)) return segmentDigits(run);
        const span = document.createElement('span');
        span.textContent = run;
        return span;
      });
      return i === 0 ? shown : [gap, ...shown];
    }),
  );
}

function zoneLabel(tz: string, utc: number, offset: number): string {
  if (tz === 'UTC') return 'UTC';
  return [cityName(tz), zoneAbbreviation(tz, utc), formatUtcOffset(offset)].filter(Boolean).join(' · ');
}

function statusLevel(s: Snapshot): 'ok' | 'warn' | 'bad' | 'idle' {
  if (!s.synced) return s.failures > 0 ? 'bad' : 'idle';
  return s.degraded || s.failures > 0 || (s.bound ?? 0) > 25 ? 'warn' : 'ok';
}

/** Labels of the strip at the bottom of the screen until the first sync; syncStats takes over. */
const SYNC_LABELS = ['Atomic time', 'Last sync', 'Device clock'] as const;

/**
 * The strip at the bottom, as label and value. The first says what the time rests on and how far
 * off it can be. It only speaks of atomic time while that holds: the server is in Vercel's data
 * center, or its clock has been checked against time servers.
 */
function syncStats(s: Snapshot): Array<[label: string, value: string]> {
  if (!s.synced) {
    const failed = s.failures > 0;
    return [
      ['Atomic time', failed ? 'unavailable' : 'syncing…'],
      ['Last sync', failed ? 'failed, retrying' : '—'],
      ['Device clock', failed ? 'in use' : '—'],
    ];
  }
  if (s.degraded) {
    return [
      ['Atomic time', 're-syncing…'],
      ['Last sync', '—'],
      ['Device clock', 'in use'],
    ];
  }
  const atomic = s.server !== null && (s.server.region !== null || s.server.ntp !== null);
  return [
    [atomic ? 'Atomic time' : 'Server time', formatBound(s.bound ?? 0)],
    ['Last sync', `${formatAgo(s.ageMs ?? 0)}${s.failures > 0 ? ', retrying' : ''}`],
    ['Device clock', deviceClockText(s.deviceOffset ?? 0)],
  ];
}

function deviceClockText(offset: number): string {
  if (Math.abs(offset) < 0.5) return 'in sync';
  return `${formatSigned(Math.abs(offset)).slice(1)} ${offset > 0 ? 'fast' : 'slow'}`;
}

/**
 * How the server's clock compares with the public time servers (NTP), in plain words.
 * `total` counts the servers that answered, `agree` those that support the result.
 */
function serverClockText(s: Snapshot): string {
  const srv = s.server;
  if (!srv) return '—';
  const ntp = srv.ntp;
  // No answer, or the check is turned off on the server.
  if (!ntp) return 'Not checked against time servers';
  const servers = (n: number) => `${n} time server${n === 1 ? '' : 's'}`;
  const who = ntp.agree < ntp.total ? `${ntp.agree} of ${servers(ntp.total)}` : servers(ntp.agree);
  const within = `within ${formatBound(ntp.bound).slice(1)}`;
  if (srv.src === 'ntp') {
    // The offset is UTC minus the server's clock, so a negative one means the clock was fast.
    const was = deviceClockText(-ntp.offset);
    return `Corrected by ${who}, to ${within} (it was ${was === 'in sync' ? 'right' : was})`;
  }
  if (ntp.total >= 2 && ntp.agree < 2) return `Unconfirmed: the ${servers(ntp.total)} disagreed with each other`;
  return `Agrees with ${who}, to ${within}`;
}

/** Clock error plus frame hold, or null while the clock error itself is unknown. */
function handError(f: FrameSnapshot, s: Snapshot): number | null {
  return s.bound === null ? null : handErrorMs(s.bound, f);
}

function displayRows(f: FrameSnapshot | null, s: Snapshot, frameMs: number): Array<[string, string]> {
  if (!f) return [['Frame rate', 'measuring…']];
  const err = handError(f, s);
  return [
    ['Hand accuracy', err === null ? 'unknown until synced' : `within ${err.toFixed(1)} ms (${(err * SECOND_HAND_DEG_PER_MS).toFixed(2)}°)`],
    ['Frame rate', `${f.fps.toFixed(1)} fps · screen ≈ ${Math.round(1000 / f.frameMs)} Hz`],
    ['Frame time', `${f.frameMs.toFixed(2)} ms typical · ${f.longestMs.toFixed(1)} ms longest`],
    ['Missed frames', `${f.missed} of ${f.refreshes}`],
    ['Second hand', `moves ${(f.frameMs * SECOND_HAND_DEG_PER_MS).toFixed(3)}° per frame`],
    ['Latency', `+${frameMs.toFixed(1)} ms compensated (1 frame, assumed)`],
  ];
}

function syncRows(s: Snapshot): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (!s.synced) rows.push(['Status', s.failures > 0 ? 'Time server unreachable · showing device time' : 'Syncing…']);
  else if (s.degraded) rows.push(['Status', 'Re-syncing after sleep…']);
  else {
    rows.push(['Last sync', formatAgo(s.ageMs ?? 0)]);
    rows.push(['Clock accuracy', `${formatBound(s.bound ?? 0)} now · ${formatBound(s.syncBound ?? 0)} at sync`]);
    rows.push(['Samples', `${s.agree}/${s.total} consistent (Marzullo)`]);
    rows.push([
      'Round trip',
      `${formatDuration(s.rtt ?? 0)} best · ${s.timing === 'resource' ? 'network-stack timestamps' : 'JS timestamps'}`,
    ]);
    rows.push(['Device clock', deviceClockText(s.deviceOffset ?? 0)]);
    rows.push([
      'Server',
      [s.server?.region ?? 'local', s.server?.pop ? `via edge ${s.server.pop}` : ''].filter(Boolean).join(' '),
    ]);
    rows.push(['Server clock', serverClockText(s)]);
    rows.push([
      'Drift',
      s.driftPpm !== null
        ? `${s.driftPpm >= 0 ? '+' : '−'}${Math.abs(s.driftPpm).toFixed(1)} ppm, corrected (±${(3 * (s.driftSigmaPpm ?? 0)).toFixed(1)})`
        : 'measuring (needs a few minutes)',
    ]);
  }
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  rows.push(['Timer', `${formatDuration(s.clientRes)} resolution${isolated ? ' · cross-origin isolated' : ''}`]);
  rows.push([
    'Next sync',
    s.syncing ? 'now' : s.nextSyncInMs !== null ? `in ${Math.ceil(s.nextSyncInMs / 1000)} s` : 'paused while hidden',
  ]);
  if (s.error) rows.push(['Last error', s.error]);
  return rows;
}

function renderRows(el: HTMLElement, rows: Array<[string, string]>): void {
  if (el.childElementCount !== rows.length * 2) {
    el.replaceChildren(
      ...rows.flatMap(([k, v]) => {
        const a = document.createElement('span');
        a.className = 'k';
        a.textContent = k;
        const b = document.createElement('span');
        b.className = 'v';
        b.textContent = v;
        return [a, b];
      }),
    );
    return;
  }
  rows.forEach(([k, v], i) => {
    const a = el.children[i * 2];
    const b = el.children[i * 2 + 1];
    if (a.textContent !== k) a.textContent = k;
    if (b.textContent !== v) b.textContent = v;
  });
}

function setText(el: Element | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}

function canFullscreen(): boolean {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  return Boolean(root.requestFullscreen ?? root.webkitRequestFullscreen);
}

type FullscreenDocument = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };

function isFullscreen(): boolean {
  return Boolean(document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement);
}

function toggleFullscreen(): void {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (isFullscreen()) {
      if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
      else (document as FullscreenDocument).webkitExitFullscreen?.();
    } else if (root.requestFullscreen) {
      void root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    } else {
      root.webkitRequestFullscreen?.();
    }
  } catch {
    /* not supported (iPhone Safari): add to Home Screen instead */
  }
}

export default function Clock() {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [systemTz, setSystemTz] = useState('UTC');
  const [localeHour12, setLocaleHour12] = useState(false);
  const [wakeSupported, setWakeSupported] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const engineRef = useRef<TimeSyncEngine | null>(null);
  const tzRef = useRef('UTC');
  const hour12Ref = useRef(false);
  const decimalsRef = useRef(DEFAULT_DECIMALS);
  const settingsOpenRef = useRef(false);
  const refreshRef = useRef<() => void>(() => {});

  const mainRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hourRef = useRef<SVGGElement>(null);
  const minuteRef = useRef<SVGGElement>(null);
  const secondRef = useRef<SVGGElement>(null);
  const lcdRef = useRef<SVGSVGElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const zoneRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const statsRef = useRef<HTMLButtonElement>(null);
  const displayRowsRef = useRef<HTMLDivElement>(null);
  const syncRowsRef = useRef<HTMLDivElement>(null);

  const tz = prefs.tz === 'auto' ? systemTz : prefs.tz;
  const hour12 = prefs.hour === 'auto' ? localeHour12 : prefs.hour === '12';
  const decimals = decimalsOf(prefs);
  const color = colorOf(prefs);
  const shown = shownParts(prefs);
  // Hidden parts stay in the page, because the render loop holds on to them; the stylesheet hides them.
  const hidden = PARTS.filter((part) => !shown[part])
    .map((part) => `no-${part}`)
    .join(' ');

  // Load browser-only state after hydration (the server render is locale- and zone-agnostic).
  useEffect(() => {
    setPrefs(loadPrefs());
    setSystemTz(systemTimeZone());
    setLocaleHour12(prefers12Hour());
    setWakeSupported('wakeLock' in navigator);
    setFullscreenSupported(canFullscreen());
    const onFullscreen = () => setFullscreen(isFullscreen());
    onFullscreen();
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('webkitfullscreenchange', onFullscreen);
    setLoaded(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === PREFS_KEY) setPrefs(loadPrefs());
    };
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('webkitfullscreenchange', onFullscreen);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (loaded) savePrefs(prefs);
  }, [prefs, loaded]);

  useEffect(() => {
    tzRef.current = tz;
    hour12Ref.current = hour12;
    decimalsRef.current = decimals;
    settingsOpenRef.current = settingsOpen;
    refreshRef.current();
    // Also when a part is shown again, so the date is measured now rather than next second.
  }, [tz, hour12, settingsOpen, decimals, hidden]);

  // Sync engine + render loop.
  useEffect(() => {
    const engine = new TimeSyncEngine(
      {
        perfNow: () => performance.now(),
        wallNow: () => Date.now(),
        exchange: createExchange('/api/time'),
        isVisible: () => document.visibilityState === 'visible',
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (h) => window.clearTimeout(h as number),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        afterBurst: () => performance.clearResourceTimings?.(),
      },
      { ...DEFAULT_CONFIG, clientRes: measureTimerResolution() },
    );
    engineRef.current = engine;

    const frames = new FrameStats();
    let raf = 0;
    let lastTs = 0;
    let frameMs = 1000 / 60;
    let lastSec = NaN;
    let lastMin = NaN;
    let shiftMinute = NaN;
    let lastTz = '';
    const digits = lcdRef.current?.querySelectorAll('.lit') ?? [];
    let shown = '';
    let shownMode = '';
    let dateShown = '';
    let dateMeasured = false;
    let offset = 0;
    let live = false;

    const slow = (utc: number, perf: number) => {
      const zone = tzRef.current;
      const [pieces, spoken] = datePieces(zone, utc);
      const dateEl = headerRef.current;
      if (dateEl && spoken !== dateShown) {
        dateShown = spoken;
        renderDate(dateEl, pieces);
        dateEl.setAttribute('aria-label', spoken);
        dateMeasured = false;
      }
      // Its width in font sizes, from which the stylesheet sizes it. Only while it is shown: hidden,
      // it has none. Measuring changes its size, so it must never be what sets off a measurement:
      // the date would shake. Fonts space their letters a little differently at each size; three
      // rounds, all before the next frame is drawn, settle that.
      if (dateEl && !dateMeasured && dateEl.getClientRects().length > 0) {
        dateMeasured = true;
        for (let round = 0; round < 3; round++) {
          const { width, fontSize } = getComputedStyle(dateEl);
          mainRef.current?.style.setProperty('--date-em', (parseFloat(width) / parseFloat(fontSize)).toFixed(3));
        }
      }
      setText(zoneRef.current, zoneLabel(zone, utc, offset));

      const s = engine.snapshot(perf);
      const f = frames.snapshot();
      if (dotRef.current) dotRef.current.className = `dot ${statusLevel(s)}${s.syncing ? ' busy' : ''}`;
      const names = statsRef.current?.querySelectorAll('.stat-name');
      const values = statsRef.current?.querySelectorAll('.stat-value');
      syncStats(s).forEach(([label, value], i) => {
        setText(names?.[i] ?? null, label);
        setText(values?.[i] ?? null, value);
      });
      if (settingsOpenRef.current) {
        if (displayRowsRef.current) renderRows(displayRowsRef.current, displayRows(f, s, frameMs));
        if (syncRowsRef.current) renderRows(syncRowsRef.current, syncRows(s));
      }

      const minute = Math.floor(utc / 60_000);
      if (minute !== shiftMinute) {
        // Start centred; step along the orbit on each new minute after that.
        if (!Number.isNaN(shiftMinute)) {
          const [x, y] = ORBIT[((minute % ORBIT.length) + ORBIT.length) % ORBIT.length];
          mainRef.current?.style.setProperty('--shift-x', `${x * 2}px`);
          mainRef.current?.style.setProperty('--shift-y', `${y * 2}px`);
        }
        shiftMinute = minute;
      }
      if (minute !== lastMin) {
        lastMin = minute;
        const t = formatClock((((utc + offset) % DAY_MS) + DAY_MS) % DAY_MS, hour12Ref.current);
        const spoken = `${t.hms.slice(0, -3)} ${t.suffix}`.trim();
        svgRef.current?.setAttribute('aria-label', `Analog clock showing ${spoken}`);
        lcdRef.current?.setAttribute('aria-label', `Digital clock showing ${spoken}`);
      }
    };

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      engine.tick(performance.now(), Date.now());
      frames.push(ts);
      if (lastTs) {
        const dt = ts - lastTs;
        if (dt > 3 && dt < 70) frameMs += (dt - frameMs) * 0.05;
      }
      lastTs = ts;

      // Compute the time at which this frame will actually be on screen (~1 frame after rAF).
      const utc = engine.utcAt(ts + frameMs);
      const zone = tzRef.current;
      const sec = Math.floor(utc / 1000);
      if (sec !== lastSec || zone !== lastTz) {
        offset = zoneOffsetMs(zone, utc);
        lastSec = sec;
        lastTz = zone;
        slow(utc, ts);
      }

      const msOfDay = (((utc + offset) % DAY_MS) + DAY_MS) % DAY_MS;
      hourRef.current?.setAttribute('transform', `rotate(${(((msOfDay % 43_200_000) / 3_600_000) * 30).toFixed(3)})`);
      minuteRef.current?.setAttribute('transform', `rotate(${(((msOfDay % 3_600_000) / 60_000) * 6).toFixed(3)})`);
      secondRef.current?.setAttribute('transform', `rotate(${(((msOfDay % 60_000) / 1000) * 6).toFixed(3)})`);

      const t = formatClock(msOfDay, hour12Ref.current);
      // "4:37:03" + ".320" -> " 43703320", one character per LCD digit; blank where turned off.
      const fraction = t.ms.slice(1, 1 + decimalsRef.current).padEnd(MAX_DECIMALS);
      const text = t.hms.padStart(8).replaceAll(':', '') + fraction;
      for (let i = 0; i < digits.length; i++) {
        if (text[i] !== shown[i]) digits[i].setAttribute('d', digitPath(text[i]));
      }
      shown = text;
      const mode = t.suffix || '24H';
      if (mode !== shownMode) {
        shownMode = mode;
        lcdRef.current?.setAttribute('data-mode', mode);
      }
      if (!live) {
        live = true;
        svgRef.current?.classList.add('live');
      }
    };

    refreshRef.current = () => {
      lastSec = NaN;
      lastMin = NaN;
    };

    const onResize = () => {
      dateMeasured = false;
      refreshRef.current();
    };
    const onVisibility = () => {
      frames.reset();
      if (document.visibilityState === 'visible') {
        const sys = systemTimeZone();
        setSystemTz((prev) => (prev === sys ? prev : sys));
        engine.resume();
      } else {
        engine.suspend();
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) engine.resume();
    };
    const onOnline = () => void engine.syncNow();
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      if (k === 'f') toggleFullscreen();
      else if (k === 't') {
        e.preventDefault();
        setPickerOpen(true);
      } else if (k === 's') void engine.syncNow();
      else if (k === 'i') setSettingsOpen(true);
      else if (k === '?') setAboutOpen(true);
      else if (k === 'c') setPrefs((p) => ({ ...p, chosenColor: nextColor(colorOf(p)) }));
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    const unsubscribe = engine.subscribe(() => refreshRef.current());
    engine.start();
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      unsubscribe();
      engine.stop();
      engineRef.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Screen Wake Lock: re-acquired whenever the page becomes visible again. Safari grants it only
  // from a tap or a key press, not on page load or on coming back to the page, so when a request
  // is refused, the next tap or key press asks again. Other browsers grant it at once.
  useEffect(() => {
    if (!prefs.wake || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    // One tap fires several of these events: only one request at a time, so no lock is left over.
    let requesting = false;
    let cancelled = false;
    // The events that count as a user action; a tap ends with touchend and pointerup.
    const gestures = ['pointerup', 'touchend', 'click', 'keydown'] as const;
    const onGesture = () => void acquire();
    const waitForGesture = (wait: boolean) => {
      for (const type of gestures) {
        if (wait) window.addEventListener(type, onGesture, { capture: true, passive: true });
        else window.removeEventListener(type, onGesture, { capture: true });
      }
    };
    const acquire = async () => {
      if (cancelled || sentinel || requesting || document.visibilityState !== 'visible') return;
      requesting = true;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void s.release();
          return;
        }
        sentinel = s;
        waitForGesture(false);
        s.addEventListener('release', () => {
          sentinel = null;
        });
      } catch {
        // Refused: without a tap (Safari), or by battery saver. Try again at the next one.
        if (!cancelled) waitForGesture(true);
      } finally {
        requesting = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      waitForGesture(false);
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => {});
    };
  }, [prefs.wake]);

  const now = useCallback(() => engineRef.current?.utcAt(performance.now()) ?? Date.now(), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);
  const changePrefs = (patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch }));

  return (
    <main ref={mainRef} className={`app${fullscreen ? ' fullscreen' : ''} ${hidden}`.trim()}>
      <header className="header">
        <div ref={headerRef} className="date" role="img" aria-label="Date" />
      </header>

      <button
        type="button"
        className="zone"
        onClick={() => setPickerOpen(true)}
        aria-haspopup="dialog"
        title="Change time zone (T)"
      >
        <span ref={zoneRef}>&nbsp;</span>
      </button>

      <div className="dial" onDoubleClick={toggleFullscreen}>
        <AnalogFace
          svgRef={svgRef}
          hourRef={hourRef}
          minuteRef={minuteRef}
          secondRef={secondRef}
          now={now}
          moon={shown.analog}
        />
      </div>

      <section className="readout" aria-label="Digital time">
        <DigitalFace
          svgRef={lcdRef}
          decimals={decimals}
          onDecimals={(chosenDecimals) => changePrefs({ chosenDecimals })}
          color={color}
          onColor={() => changePrefs({ chosenColor: nextColor(color) })}
          hour12={hour12}
          onHour12={(h) => changePrefs({ hour: h ? '12' : '24' })}
        />
      </section>

      <button
        ref={statsRef}
        type="button"
        className="stats"
        onClick={() => setSettingsOpen(true)}
        aria-haspopup="dialog"
        title="Details (I)"
      >
        {SYNC_LABELS.map((label, i) => (
          <span key={label} className="stat">
            <span className="stat-label">
              {/* Green, amber or red: how the sync stands, beside the accuracy. */}
              {i === 0 && <span ref={dotRef} className="dot idle" />}
              <span className="stat-name">{label}</span>
            </span>{' '}
            <span className="stat-value">—</span>
          </span>
        ))}
      </button>

      {fullscreen && (
        <button
          type="button"
          className="corner-button exit-fullscreen"
          onClick={toggleFullscreen}
          aria-label="Exit full screen"
          title="Exit full screen (Esc)"
        >
          <span className="key">Exit</span>
        </button>
      )}

      <nav className="corner" aria-label="Settings and information">
        <button
          type="button"
          className="corner-button"
          onClick={() => setSettingsOpen(true)}
          aria-haspopup="dialog"
          aria-label="Settings"
          title="Settings (I)"
        >
          <span className="key">Settings</span>
        </button>
        <Link
          href="/about"
          prefetch={false}
          className="corner-button"
          onClick={(e) => {
            // Open in place so the clock keeps running, unless a new tab was asked for.
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            setAboutOpen(true);
          }}
          aria-haspopup="dialog"
          aria-label="About this clock and its accuracy"
          title="About (?)"
        >
          <span className="key">About</span>
        </Link>
      </nav>

      <Settings
        open={settingsOpen}
        prefs={prefs}
        systemTz={systemTz}
        localeHour12={localeHour12}
        wakeSupported={wakeSupported}
        fullscreenSupported={fullscreenSupported}
        syncRowsRef={syncRowsRef}
        displayRowsRef={displayRowsRef}
        onChange={changePrefs}
        onZone={() => setPickerOpen(true)}
        onSync={() => void engineRef.current?.syncNow()}
        onFullscreen={() => {
          setSettingsOpen(false);
          toggleFullscreen();
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <Panel open={aboutOpen} title="About this clock" onClose={() => setAboutOpen(false)}>
        {aboutOpen && <About heading="h3" />}
      </Panel>

      <ZonePicker
        open={pickerOpen}
        value={prefs.tz}
        systemTz={systemTz}
        now={now}
        onSelect={(value) => changePrefs({ tz: value })}
        onClose={closePicker}
      />
    </main>
  );
}
