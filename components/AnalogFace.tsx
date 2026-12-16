import type { Ref } from 'react';
import Moon from './Moon';

interface Props {
  svgRef: Ref<SVGSVGElement>;
  hourRef: Ref<SVGGElement>;
  minuteRef: Ref<SVGGElement>;
  secondRef: Ref<SVGGElement>;
  /** Best estimate of UTC in ms, for the phase of the Moon. */
  now: () => number;
}

/** Numerals replace the ticks at 12, 3, 6 and 9, and the ones XII and VI would touch. */
const UNDER_NUMERALS = [59, 0, 1, 15, 29, 30, 31, 45];
const TICKS = Array.from({ length: 60 }, (_, i) => i).filter((i) => !UNDER_NUMERALS.includes(i));

/** Upright, with their outer edges level with the ends of the ticks. `y` is the baseline. */
const NUMERALS = [
  { text: 'XII', x: 0, y: -84.7, anchor: 'middle' },
  { text: 'III', x: 95, y: 5.2, anchor: 'end' },
  { text: 'VI', x: 0, y: 95, anchor: 'middle' },
  { text: 'IX', x: -95, y: 5.2, anchor: 'start' },
] as const;

/**
 * Hour and minute hands are obelisks: tall, slightly narrowing and pointed at the top, with a
 * flat face inside a border of dark polished steel. `base` and `top` are half widths.
 */
function Obelisk({ base, top, foot, shoulder, tip }: Record<'base' | 'top' | 'foot' | 'shoulder' | 'tip', number>) {
  const d = `M0 ${tip}L${top} ${shoulder}L${base} ${foot}H${-base}L${-top} ${shoulder}Z`;
  return (
    <>
      <path className="hand-rim" d={d} />
      <path className="hand" d={d} />
    </>
  );
}

/** Second hand: a fine needle with a sharp tip and a leaf-shaped tail. */
const SECOND_HAND =
  'M0 -90C0.3 -87 0.38 -84 0.38 -80C0.42 -50 0.5 -20 0.5 9C0.6 12 2.1 14 2.1 17C2.1 19.5 0.8 20.5 0 23C-0.8 20.5 -2.1 19.5 -2.1 17C-2.1 14 -0.6 12 -0.5 9C-0.5 -20 -0.42 -50 -0.38 -80C-0.38 -84 -0.3 -87 0 -90Z';

const VIEW_BOX = '-100 -100 200 200';

/**
 * The Moon, the printed dial and the hands, stacked. Only the hands are redrawn every frame, by
 * the parent; the rest keeps still underneath. Ticks use integer-degree rotations so server and
 * client markup are identical.
 */
export default function AnalogFace({ svgRef, hourRef, minuteRef, secondRef, now }: Props) {
  return (
    <div className="analog">
      <Moon now={now} />
      <svg className="print" viewBox={VIEW_BOX} aria-hidden>
        {TICKS.map((i) => {
          const major = i % 5 === 0;
          return (
            <line
              key={i}
              className={major ? 'tick major' : 'tick'}
              x1="0"
              y1="-95"
              x2="0"
              y2={major ? '-84' : '-90.5'}
              transform={`rotate(${i * 6})`}
            />
          );
        })}
        <g className="numerals">
          {NUMERALS.map((n) => (
            <text key={n.text} x={n.x} y={n.y} textAnchor={n.anchor}>
              {n.text}
            </text>
          ))}
        </g>
      </svg>
      <svg ref={svgRef} className="face" viewBox={VIEW_BOX} role="img" aria-label="Analog clock">
        <defs>
          {/* Slanted, so the two edges of a hand catch the light at different places. */}
          <linearGradient id="steel" gradientUnits="userSpaceOnUse" x1="-8" y1="0" x2="6" y2="-26" spreadMethod="reflect">
            <stop offset="0" stopColor="#15181c" />
            <stop offset="0.3" stopColor="#3b424a" />
            <stop offset="0.46" stopColor="#7d8791" />
            <stop offset="0.54" stopColor="#f2f6fa" />
            <stop offset="0.62" stopColor="#6a737d" />
            <stop offset="0.8" stopColor="#2a2f35" />
            <stop offset="1" stopColor="#4c545d" />
          </linearGradient>
          {/* Nearly one red, with a soft shine every now and then. */}
          <linearGradient id="red-metal" gradientUnits="userSpaceOnUse" x1="-5" y1="4" x2="5" y2="-42" spreadMethod="reflect">
            <stop offset="0" stopColor="#e23c12" />
            <stop offset="0.35" stopColor="#f24a1c" />
            <stop offset="0.5" stopColor="#ff8660" />
            <stop offset="0.65" stopColor="#f24a1c" />
            <stop offset="1" stopColor="#e23c12" />
          </linearGradient>
        </defs>
        <g className="hands">
          <g ref={hourRef}>
            <Obelisk base={4.2} top={3.3} foot={10} shoulder={-46.5} tip={-53} />
          </g>
          <g ref={minuteRef}>
            <Obelisk base={3.2} top={2.4} foot={12} shoulder={-74.5} tip={-80} />
          </g>
          <circle className="cap" r="4" />
          <g ref={secondRef}>
            <path className="hand-second" d={SECOND_HAND} />
          </g>
          <circle className="cap accent" r="2.5" />
          <circle className="pin" r="0.9" />
        </g>
      </svg>
    </div>
  );
}
