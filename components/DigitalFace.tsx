import type { Ref } from 'react';
import { DIGIT_HEIGHT, digitPath } from '@/lib/segments';

interface Props {
  svgRef: Ref<SVGSVGElement>;
}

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
 * Orange LCD. The parent sets the `d` of each `.lit` path (in SLOTS order) and
 * `data-mode` on the svg; the faint `.ghost` shapes are the segments that are off.
 */
export default function DigitalFace({ svgRef }: Props) {
  return (
    <div className="lcd">
      <svg ref={svgRef} viewBox="-30 -20 560 136" role="img" aria-label="Digital clock">
        <g transform="skewX(-5)">
          {SLOTS.map((transform) => (
            <g key={transform} transform={transform}>
              <path className="ghost" d={digitPath('8')} />
              <path className="lit" d={digitPath('-')} />
            </g>
          ))}
          <path d="M129 25h11v11h-11zM129 60h11v11h-11z" />
          <path d={`M373 ${DIGIT_HEIGHT - 8}h8v8h-8z`} />
          {MODES.map(({ mode, x }) => (
            <text key={mode} className={`mode mode-${mode}`} x={x} y="20">
              {mode}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
