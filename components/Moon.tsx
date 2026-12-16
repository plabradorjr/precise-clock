'use client';

import { useEffect, useRef } from 'react';
import { moonElongation, moonIllumination, moonPhaseName, readMoonTexture, shadeMoon, type MoonTexture } from '@/lib/moon';

/** The Moon moves 0.1° in about 12 minutes; redrawing more often wouldn't show. */
const REDRAW_MS = 10 * 60_000;
/** Rows shaded per frame: well under a millisecond on a computer, so the hands never wait. */
const ROWS_PER_FRAME = 24;

async function loadTexture(): Promise<MoonTexture> {
  const img = new Image();
  img.src = '/moon.webp';
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return readMoonTexture(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.height);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * The face of the clock: the Moon right now, lit as it is in the sky. The name of its phase
 * curves under the XII and the lit share over the VI, in the units of the dial (radius 100).
 */
export default function Moon({ now }: { now: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nameRef = useRef<SVGTextPathElement>(null);
  const litRef = useRef<SVGTextPathElement>(null);

  useEffect(() => {
    let texture: MoonTexture | null = null;
    let run = 0;
    const draw = async () => {
      const mine = ++run;
      const elongation = moonElongation(now());
      const name = moonPhaseName(elongation);
      const lit = `${Math.round(moonIllumination(elongation) * 100)}% lit`;
      if (nameRef.current) nameRef.current.textContent = name;
      if (litRef.current) litRef.current.textContent = lit;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.setAttribute('aria-label', `The Moon: ${name}, ${lit}`);
      if (!texture) return;

      const { size } = texture;
      const pixels = new Uint8ClampedArray(size * size * 4);
      for (let y = 0; y < size; y += ROWS_PER_FRAME) {
        shadeMoon(texture, elongation, pixels, y, Math.min(size, y + ROWS_PER_FRAME));
        await nextFrame();
        if (mine !== run) return; // a newer drawing has started, or the clock is gone
      }
      canvas.width = canvas.height = size;
      canvas.getContext('2d')!.putImageData(new ImageData(pixels, size, size), 0, 0);
      canvas.classList.add('drawn');
    };
    void draw();
    loadTexture().then(
      (t) => {
        texture = t;
        if (run > 0) void draw();
      },
      () => {
        /* picture unavailable: the plain face and the name of the phase are still shown */
      },
    );
    const timer = window.setInterval(draw, REDRAW_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void draw();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      run = -Infinity;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [now]);

  return (
    <>
      <canvas ref={canvasRef} className="moon" width={1} height={1} role="img" aria-label="The Moon" />
      <svg className="moon-label" viewBox="-100 -100 200 200" aria-hidden>
        <path id="moon-over" d="M-73.5 0A73.5 73.5 0 0 1 73.5 0" fill="none" />
        <path id="moon-under" d="M-79.5 0A79.5 79.5 0 0 0 79.5 0" fill="none" />
        <text>
          <textPath ref={nameRef} href="#moon-over" startOffset="50%" />
        </text>
        <text>
          <textPath ref={litRef} href="#moon-under" startOffset="50%" />
        </text>
      </svg>
    </>
  );
}
