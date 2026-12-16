'use client';

import { useEffect, useRef } from 'react';
import { moonElongation, moonIllumination, moonPhaseName, readMoonTexture, shadeMoon, type MoonTexture } from '@/lib/moon';

/** The Moon moves 0.1° in about 12 minutes; redrawing more often wouldn't show. */
const REDRAW_MS = 10 * 60_000;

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

/** The Moon right now, lit as it is in the sky, with the name of its phase. */
export default function Moon({ now }: { now: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  const litRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let texture: MoonTexture | null = null;
    let cancelled = false;
    const draw = () => {
      const elongation = moonElongation(now());
      const name = moonPhaseName(elongation);
      const lit = `${Math.round(moonIllumination(elongation) * 100)}% lit`;
      if (nameRef.current) nameRef.current.textContent = name;
      if (litRef.current) litRef.current.textContent = lit;
      const canvas = canvasRef.current;
      if (!canvas || !texture) return;
      canvas.setAttribute('aria-label', `The Moon: ${name}, ${lit}`);

      const { size } = texture;
      const full = document.createElement('canvas');
      full.width = full.height = size;
      full.getContext('2d')!.putImageData(new ImageData(shadeMoon(texture, elongation), size, size), 0, 0);
      const px = Math.min(size, Math.round(canvas.clientWidth * window.devicePixelRatio));
      canvas.width = canvas.height = px;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(full, 0, 0, px, px);
    };
    draw();
    loadTexture().then(
      (t) => {
        if (cancelled) return;
        texture = t;
        draw();
      },
      () => {
        /* picture unavailable: the name of the phase is still shown */
      },
    );
    const timer = window.setInterval(draw, REDRAW_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') draw();
    };
    const resizes = new ResizeObserver(draw);
    if (canvasRef.current) resizes.observe(canvasRef.current);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      resizes.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [now]);

  return (
    <div className="moon">
      <canvas ref={canvasRef} width={1} height={1} role="img" aria-label="The Moon" />
      <p>
        <span ref={nameRef} className="moon-name">
          &nbsp;
        </span>{' '}
        <span ref={litRef} className="moon-lit">
          &nbsp;
        </span>
      </p>
    </div>
  );
}
