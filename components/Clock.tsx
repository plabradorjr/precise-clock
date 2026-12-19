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
import { GlassText } from '@/lib/glass';
import { digitPath } from '@/lib/segments';
import { REPO_URL } from '@/lib/site';
import { DEFAULT_CONFIG, TimeSyncEngine, type Snapshot } from '@/lib/time-sync';
import { cityName, formatUtcOffset, systemTimeZone, zoneAbbreviation, zoneOffsetMs } from '@/lib/tz';

const DAY_MS = 86_400_000;
/** Small orbit for the whole layout, one step per minute, to spare OLED panels from burn-in. */
const ORBIT = [
  [0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
] as const;

/** "Tue" and "Dec 15, 2026" in the reader's language. */
const dateFormats = new Map<string, [Intl.DateTimeFormat, Intl.DateTimeFormat]>();
function formatDate(tz: string, utc: number): [weekday: string, date: string] {
  let f = dateFormats.get(tz);
  if (!f) {
    f = [
      new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: tz }),
      new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz }),
    ];
    dateFormats.set(tz, f);
  }
  return [f[0].format(utc), f[1].format(utc)];
}

function zoneLabel(tz: string, utc: number, offset: number): string {
  if (tz === 'UTC') return 'UTC';
  return [cityName(tz), zoneAbbreviation(tz, utc), formatUtcOffset(offset)].filter(Boolean).join(' · ');
}

function statusLevel(s: Snapshot): 'ok' | 'warn' | 'bad' | 'idle' {
  if (!s.synced) return s.failures > 0 ? 'bad' : 'idle';
  return s.degraded || s.failures > 0 || (s.bound ?? 0) > 25 ? 'warn' : 'ok';
}

/**
 * The headline: what the time rests on right now, and how far off it can be.
 * It only speaks of atomic clocks while that holds: the server is in Vercel's data center, or
 * its clock has been checked against time servers.
 */
function sourceLine(s: Snapshot): [text: string, accuracy: string] {
  if (!s.synced) return [s.failures > 0 ? 'Using your device’s clock' : 'Syncing…', ''];
  if (s.degraded) return ['Re-syncing, using your device’s clock', ''];
  const atomic = s.server !== null && (s.server.region !== null || s.server.ntp !== null);
  return [atomic ? 'Synced to atomic clock time' : 'Synced to the server’s clock', formatBound(s.bound ?? 0)];
}

/** Labels of the strip at the bottom of the screen; syncStats fills in the values. */
const SYNC_LABELS = ['Last sync', 'Device clock'] as const;

function syncStats(s: Snapshot): string[] {
  if (!s.synced) return [s.failures > 0 ? 'failed, retrying' : 'syncing…', s.failures > 0 ? 'in use' : '—'];
  if (s.degraded) return ['re-syncing…', 'in use'];
  return [`${formatAgo(s.ageMs ?? 0)}${s.failures > 0 ? ', retrying' : ''}`, deviceClockText(s.deviceOffset ?? 0)];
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
  const weekdayRef = useRef<HTMLSpanElement>(null);
  const dateRef = useRef<HTMLSpanElement>(null);
  const zoneRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLSpanElement>(null);
  const accuracyRef = useRef<HTMLSpanElement>(null);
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
    // Also when a part is shown again, so the headline is measured now rather than next second.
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
    let labelShape = '';
    const glass = {
      weekday: new GlassText(weekdayRef.current!, { weight: 400, outline: 0.052 }),
      date: new GlassText(dateRef.current!, { weight: 500, outline: 0.06 }),
    };
    let offset = 0;
    let live = false;

    const slow = (utc: number, perf: number) => {
      const zone = tzRef.current;
      const [weekday, date] = formatDate(zone, utc);
      // The stylesheet sizes the header from this, so it has to be set before drawing.
      const dateEm = (glass.weekday.widthOf(weekday) + glass.date.widthOf(date)).toFixed(3);
      mainRef.current?.style.setProperty('--date-em', dateEm);
      glass.weekday.draw(weekday);
      glass.date.draw(date);
      headerRef.current?.setAttribute('aria-label', `${weekday}, ${date}`);
      setText(zoneRef.current, zoneLabel(zone, utc, offset));

      const s = engine.snapshot(perf);
      const f = frames.snapshot();
      if (dotRef.current) dotRef.current.className = `dot ${statusLevel(s)}${s.syncing ? ' busy' : ''}`;
      const [source, accuracy] = sourceLine(s);
      setText(sourceRef.current, source);
      setText(accuracyRef.current, accuracy);
      // All digits are equally wide, so the width only changes with the wording or the length.
      const label = labelRef.current;
      const shape = source + accuracy.length;
      // Only while it is shown: a hidden headline measures 0 wide.
      if (label && shape !== labelShape && label.getClientRects().length > 0) {
        labelShape = shape;
        // Fonts space their letters differently at each size, and this changes the size; three
        // rounds settle it.
        for (let round = 0; round < 3; round++) {
          const em = label.getBoundingClientRect().width / parseFloat(getComputedStyle(label).fontSize);
          mainRef.current?.style.setProperty('--label-em', em.toFixed(3));
        }
      }
      const stats = syncStats(s);
      statsRef.current?.querySelectorAll('.stat-value').forEach((el, i) => setText(el, stats[i]));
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
      for (const line of Object.values(glass)) line.invalidate();
      labelShape = '';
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
    // The room for the date also changes in full screen, where the exit button takes some.
    const dateSize = new ResizeObserver(onResize);
    dateSize.observe(headerRef.current!);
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
      dateSize.disconnect();
    };
  }, []);

  // Screen Wake Lock: re-acquired whenever the page becomes visible again.
  useEffect(() => {
    if (!prefs.wake || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (cancelled || sentinel || document.visibilityState !== 'visible') return;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void s.release();
          return;
        }
        sentinel = s;
        s.addEventListener('release', () => {
          sentinel = null;
        });
      } catch {
        /* denied, e.g. battery saver */
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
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
        <div className="headline">
          <button
            ref={labelRef}
            type="button"
            className="sync-source"
            onClick={() => setAboutOpen(true)}
            aria-haspopup="dialog"
            title="How accurate this is (?)"
          >
            <span ref={dotRef} className="dot idle" />
            <span ref={sourceRef}>Syncing…</span> <span ref={accuracyRef} />
          </button>
        </div>
        <div ref={headerRef} className="date" role="img" aria-label="Date">
          <span ref={weekdayRef} className="glass" />
          <span ref={dateRef} className="glass" />
        </div>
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
        {SYNC_LABELS.map((label) => (
          <span key={label} className="stat">
            <span className="stat-label">{label}</span>{' '}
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
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="12" r="11" />
            <path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" />
          </svg>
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
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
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
          <svg className="question" viewBox="0 0 24 24" aria-hidden>
            <path d="M6.6 8.4C6.5 4.9 8.9 2.6 12.3 2.6c3.3 0 5.6 2 5.6 4.9 0 2.3-1.2 3.6-2.8 4.8-1.5 1.1-2.2 1.9-2.3 3.8 0 .4-.3.7-.7.7s-.7-.3-.7-.7c0-2.6 1-3.8 2.3-5 1.2-1.1 1.8-2.1 1.8-3.7 0-2-1.3-3.4-3.3-3.4-1.7 0-2.9.9-3 2.1-.1.7.6 1 .6 2 0 .9-.7 1.6-1.6 1.6-1 0-1.6-.6-1.6-1.3z" />
            <circle cx="12.1" cy="20" r="1.5" />
          </svg>
        </Link>
      </nav>

      <a className="source" href={REPO_URL} target="_blank" rel="noopener">
        Open source
      </a>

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
