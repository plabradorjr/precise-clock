import type { Ref } from 'react';
import { MAX_DECIMALS, type LcdColor } from '@/lib/prefs';
import { DIGIT_HEIGHT, digitPath } from '@/lib/segments';

interface Props {
  svgRef: Ref<SVGSVGElement>;
  /** Digits shown after the seconds, 0 to MAX_DECIMALS. */
  decimals: number;
  onDecimals: (decimals: number) => void;
  color: LcdColor;
  /** Goes on to the next color. */
  onColor: () => void;
  hour12: boolean;
  onHour12: (hour12: boolean) => void;
}

const COLOR_NAMES: Record<LcdColor, string> = {
  orange: 'orange',
  red: 'red',
  green: 'green',
  'orange-on-black': 'orange on black',
  'red-on-black': 'red on black',
  'green-on-black': 'green on black',
};

/** Seconds and milliseconds are smaller than the hours and minutes, as on a watch. */
const SMALL = 0.62;
const SMALL_Y = DIGIT_HEIGHT * (1 - SMALL);

/** HH MM SS mmm, left to right. */
const SLOTS = [
  ...[0, 66, 148, 214].map((x) => `translate(${x} 0)`),
  ...[290, 331, 388, 429, 470].map((x) => `translate(${x} ${SMALL_Y.toFixed(2)}) scale(${SMALL})`),
];

const MODES = [
  { mode: 'AM', x: 290 },
  { mode: 'PM', x: 336 },
  { mode: '24H', x: 382 },
];

/**
 * Seven-segment display in one of four colors. The parent sets the `d` of each `.lit` path (in
 * SLOTS order) and `data-mode` on the svg; the faint `.ghost` shapes are the segments that are off.
 * Decimals that are turned off stay as ghosts, so nothing moves. − and + are in the free space
 * above them, and 24H switches between 12- and 24-hour time. A tap anywhere else changes the
 * color, like the light button of a watch.
 */
export default function DigitalFace({ svgRef, decimals, onDecimals, color, onColor, hour12, onHour12 }: Props) {
  // aria-disabled instead of disabled, which would drop the keyboard focus at either end.
  const button = (next: number, label: string, icon: string) => {
    const off = next < 0 || next > MAX_DECIMALS;
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-disabled={off}
        onClick={() => {
          if (!off) onDecimals(next);
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d={icon} />
        </svg>
      </button>
    );
  };

  return (
    <div className="lcd" data-color={color}>
      <div className="lcd-screen">
        <svg ref={svgRef} className="lcd-digits" viewBox="-30 -20 560 136" role="img" aria-label="Digital clock">
          <g transform="skewX(-5)">
            {SLOTS.map((transform) => (
              <g key={transform} transform={transform}>
                <path className="ghost" d={digitPath('8')} />
                <path className="lit" d={digitPath('-')} />
              </g>
            ))}
            <path d="M129 25h11v11h-11zM129 60h11v11h-11z" />
            <path className={decimals === 0 ? 'ghost' : undefined} d={`M373 ${DIGIT_HEIGHT - 8}h8v8h-8z`} />
            {MODES.map(({ mode, x }) => (
              <text key={mode} className={`mode mode-${mode}`} x={x} y="20">
                {mode}
              </text>
            ))}
          </g>
        </svg>
        <button
          type="button"
          className="lcd-color"
          onClick={onColor}
          aria-label={`Change the color, now ${COLOR_NAMES[color]}`}
          title="Tap to change the color (C)"
        />
        <button
          type="button"
          className="lcd-hour"
          onClick={() => onHour12(!hour12)}
          aria-label="24-hour clock"
          aria-pressed={!hour12}
          title={hour12 ? 'Switch to 24-hour time' : 'Switch to 12-hour time'}
        />
        <div className="decimals" role="group" aria-label={`Digits after the seconds: ${decimals}`}>
          {button(decimals - 1, 'Fewer digits after the seconds', 'M2 8h12')}
          {button(decimals + 1, 'More digits after the seconds', 'M2 8h12M8 2v12')}
        </div>
      </div>
    </div>
  );
}
