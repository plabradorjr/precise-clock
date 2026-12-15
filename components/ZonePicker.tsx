'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { allTimeZones, cityName, displayId, formatUtcOffset, regionName, zoneName, zoneOffsetMs } from '@/lib/tz';

interface Row {
  id: string;
  city: string;
  sub: string;
  offsetLabel: string;
  hay: string;
}

interface Props {
  open: boolean;
  value: string;
  systemTz: string;
  now: () => number;
  onSelect: (tz: string) => void;
  onClose: () => void;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_/]/g, ' ')
    .replace(/−/g, '-');

const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('');

function buildRows(now: number): Row[] {
  const rows = allTimeZones().map((id) => {
    const offsetLabel = formatUtcOffset(zoneOffsetMs(id, now));
    const short = zoneName(id, now, 'short');
    const long = zoneName(id, now, 'long');
    const city = cityName(id);
    const region = regionName(id);
    const named = /^(GMT|UTC)/.test(long) ? '' : long;
    // Initials let people type abbreviations the locale doesn't print: "Japan Standard Time" -> jst,
    // "Central European Standard Time" -> cest / cet, "Hong Kong Standard Time" -> hkt.
    const abbrs = named ? `${initials(named)} ${initials(named.replace(/\bStandard\s/, ''))}` : '';
    return {
      id,
      city,
      sub: named || region,
      offsetLabel,
      hay: fold(
        [id, displayId(id), city, region, short, long, abbrs, offsetLabel, offsetLabel.replace('UTC', 'GMT')].join(' '),
      ),
    };
  });
  const [utc, ...rest] = rows;
  rest.sort((a, b) => a.city.localeCompare(b.city));
  return [utc, ...rest];
}

/** Offsets and names only change at DST transitions; reuse a recent build. */
let cache: { at: number; rows: Row[] } | null = null;
function getRows(now: number): Row[] {
  if (!cache || Math.abs(now - cache.at) > 10 * 60_000) cache = { at: now, rows: buildRows(now) };
  return cache.rows;
}

export default function ZonePicker(p: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const { open, now } = p;

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery('');
      d.showModal();
      // Desktop: type to search immediately. Touch: don't pop the keyboard over the list.
      if (matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
      else listRef.current?.focus({ preventScroll: true });
      // Build after the sheet has painted (~400 zones x 3 Intl lookups, cached for 10 min).
      const id = requestAnimationFrame(() => setRows(getRows(now())));
      return () => cancelAnimationFrame(id);
    }
    if (!open && d.open) d.close();
  }, [open, now]);

  // Bring the current selection into view when the list first appears.
  useEffect(() => {
    if (!open || rows.length === 0) return;
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
  }, [open, rows]);

  const tokens = useMemo(() => fold(query).split(/\s+/).filter(Boolean), [query]);
  const filtered = useMemo(() => rows.filter((r) => tokens.every((t) => r.hay.includes(t))), [rows, tokens]);

  const systemRow = rows.find((r) => r.id === p.systemTz);
  const showLocal =
    tokens.length === 0 || tokens.every((t) => 'local auto device'.includes(t) || (systemRow?.hay.includes(t) ?? false));

  const choose = (tz: string) => {
    p.onSelect(tz);
    p.onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-label="Time zone"
      onClose={p.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) p.onClose();
      }}
    >
      <div className="sheet-head">
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search city, zone or offset"
          aria-label="Search time zones"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (showLocal && tokens.length) choose('auto');
            else if (filtered[0]) choose(filtered[0].id);
          }}
        />
        <button type="button" className="done" onClick={p.onClose}>
          Done
        </button>
      </div>

      <ul ref={listRef} className="zones" aria-label="Time zones" tabIndex={-1}>
        {showLocal && (
          <li>
            <button type="button" aria-current={p.value === 'auto'} onClick={() => choose('auto')}>
              <span className="z-main">
                <span className="z-city">Local time</span>
                <span className="z-sub">{cityName(p.systemTz)} · follows this device</span>
              </span>
              <span className="z-off">{systemRow?.offsetLabel ?? ''}</span>
              <span className="z-check" aria-hidden>
                {p.value === 'auto' ? '✓' : ''}
              </span>
            </button>
          </li>
        )}
        {filtered.map((r) => (
          <li key={r.id}>
            <button type="button" aria-current={p.value === r.id} onClick={() => choose(r.id)}>
              <span className="z-main">
                <span className="z-city">{r.city}</span>
                <span className="z-sub">{r.sub}</span>
              </span>
              <span className="z-off">{r.offsetLabel}</span>
              <span className="z-check" aria-hidden>
                {p.value === r.id ? '✓' : ''}
              </span>
            </button>
          </li>
        ))}
        {rows.length > 0 && filtered.length === 0 && !showLocal && <li className="empty">No matching time zone</li>}
      </ul>
    </dialog>
  );
}
