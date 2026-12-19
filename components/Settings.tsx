'use client';

import type { Ref } from 'react';
import Panel from './Panel';
import { PARTS, shownParts, type Part, type Prefs } from '@/lib/prefs';
import { cityName } from '@/lib/tz';

interface Props {
  open: boolean;
  prefs: Prefs;
  systemTz: string;
  localeHour12: boolean;
  wakeSupported: boolean;
  fullscreenSupported: boolean;
  /** Filled in by the render loop once a second while the panel is open. */
  syncRowsRef: Ref<HTMLDivElement>;
  displayRowsRef: Ref<HTMLDivElement>;
  onChange: (patch: Partial<Prefs>) => void;
  onZone: () => void;
  onSync: () => void;
  onFullscreen: () => void;
  onClose: () => void;
}

/** Switches for the parts of the screen, in the order they appear on it. */
const PART_LABELS: Record<Part, string> = {
  accuracy: 'Accuracy',
  date: 'Date',
  zone: 'Time zone name',
  analog: 'Analog clock and Moon',
  digital: 'Digital clock',
  sync: 'Last sync and device clock',
};

export default function Settings(p: Props) {
  const { prefs } = p;
  const shown = shownParts(prefs);
  // The last clock showing can't be switched off.
  const locked = (part: Part) =>
    (part === 'analog' && !shown.digital) || (part === 'digital' && !shown.analog);

  return (
    <Panel open={p.open} title="Settings" onClose={p.onClose}>
      <section aria-labelledby="settings-show">
        <div className="section-head">
          <h3 id="settings-show">Show</h3>
        </div>
        {PARTS.map((part) => (
          <label key={part} className={locked(part) ? 'row locked' : 'row'}>
            <span>{PART_LABELS[part]}</span>
            <input
              type="checkbox"
              checked={shown[part]}
              disabled={locked(part)}
              onChange={(e) => p.onChange({ shown: { ...prefs.shown, [part]: e.target.checked } })}
            />
          </label>
        ))}
        <p className="hint">One of the two clocks always stays on.</p>
      </section>

      <section aria-label="Clock">
        <button type="button" className="row" onClick={p.onZone} aria-haspopup="dialog">
          <span>Time zone</span>
          <span className="row-value">
            {prefs.tz === 'auto' ? `${cityName(p.systemTz)} (this device)` : cityName(prefs.tz)}
            <span className="chevron" aria-hidden>
              ›
            </span>
          </span>
        </button>
        <div className="row">
          <span>Format</span>
          <div className="seg" role="radiogroup" aria-label="Clock format">
            {(['auto', '12', '24'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={prefs.hour === m}
                onClick={() => p.onChange({ hour: m })}
              >
                {m === 'auto' ? `Auto (${p.localeHour12 ? '12h' : '24h'})` : `${m}h`}
              </button>
            ))}
          </div>
        </div>
        {p.wakeSupported && (
          <label className="row">
            <span>Keep screen on</span>
            <input type="checkbox" checked={prefs.wake} onChange={(e) => p.onChange({ wake: e.target.checked })} />
          </label>
        )}
        {p.fullscreenSupported && (
          <button type="button" className="row" onClick={p.onFullscreen}>
            <span>Full screen</span>
            <span className="row-value">
              <kbd>F</kbd>
            </span>
          </button>
        )}
      </section>

      {/* Hidden rather than removed with the analog clock: the render loop fills in its rows. */}
      <section aria-labelledby="settings-display" hidden={!shown.analog}>
        <div className="section-head">
          <h3 id="settings-display">Analog accuracy</h3>
        </div>
        <div ref={p.displayRowsRef} className="details" />
        <p className="hint">
          Frame rate covers the last second, the rest the last 10 seconds. Delay inside the monitor can’t be measured
          from a web page.
        </p>
      </section>

      <section aria-labelledby="settings-sync">
        <div className="section-head">
          <h3 id="settings-sync">Time sync</h3>
          <button type="button" className="resync" onClick={p.onSync}>
            Sync now
          </button>
        </div>
        <div ref={p.syncRowsRef} className="details" />
      </section>
    </Panel>
  );
}
