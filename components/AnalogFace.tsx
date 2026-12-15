import type { Ref } from 'react';

interface Props {
  svgRef: Ref<SVGSVGElement>;
  hourRef: Ref<SVGGElement>;
  minuteRef: Ref<SVGGElement>;
  secondRef: Ref<SVGGElement>;
}

const TICKS = Array.from({ length: 60 }, (_, i) => i);

/**
 * Static dial. Hands are rotated imperatively every frame by the parent; ticks
 * use integer-degree rotations so server and client markup are identical.
 */
export default function AnalogFace({ svgRef, hourRef, minuteRef, secondRef }: Props) {
  return (
    <svg ref={svgRef} className="face" viewBox="-100 -100 200 200" role="img" aria-label="Analog clock">
      <g>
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
      </g>
      <g className="hands">
        <g ref={hourRef}>
          <line className="hand hour" x1="0" y1="8" x2="0" y2="-50" />
        </g>
        <g ref={minuteRef}>
          <line className="hand minute" x1="0" y1="10" x2="0" y2="-77" />
        </g>
        <circle className="cap" r="4" />
        <g ref={secondRef}>
          <line className="hand second" x1="0" y1="18" x2="0" y2="-88" />
          <line className="hand tail" x1="0" y1="18" x2="0" y2="7" />
        </g>
        <circle className="cap accent" r="2.5" />
        <circle className="pin" r="0.9" />
      </g>
    </svg>
  );
}
