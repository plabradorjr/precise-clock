'use client';

import { useEffect, useRef, type Ref } from 'react';
import type { Prefs } from '@/lib/prefs';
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

export default function Settings(p: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { open, prefs } = p;

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="panel"
      aria-labelledby="settings-title"
      onClose={p.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) p.onClose();
      }}
    >
      <div className="panel-head">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="done" onClick={p.onClose}>
          Done
        </button>
      </div>

      <div className="panel-body">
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
          <label className="row">
            <span>Show frame stats at the bottom</span>
            <input type="checkbox" checked={prefs.showStats} onChange={(e) => p.onChange({ showStats: e.target.checked })} />
          </label>
          {p.fullscreenSupported && (
            <button type="button" className="row" onClick={p.onFullscreen}>
              <span>Full screen</span>
              <span className="row-value">
                <kbd>F</kbd>
              </span>
            </button>
          )}
        </section>

        <section aria-labelledby="settings-display">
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
      </div>
    </dialog>
  );
}
