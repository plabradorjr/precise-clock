/** Glass lettering on a canvas (browser only), for text that rarely changes. */

const FONT = "ui-rounded, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif";
/** Height of capitals relative to the font size. */
const CAP_HEIGHT = 0.72;
/** Room around the letters for shadows and descenders, relative to the font size. */
const PAD = 0.3;
const TINT = '212 227 255';

export interface GlassStyle {
  weight: number;
  /**
   * Extra stroke around the letters, relative to the font size. It is drawn with round joins,
   * so a light weight with a wide outline gives thick letters with soft corners in any font.
   */
  outline: number;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  return [canvas, canvas.getContext('2d')!];
}

/** Glass text inside `host`, sized by the host's CSS font size. */
export class GlassText {
  private shown: string | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly style: GlassStyle,
  ) {}

  /** Width of `text` relative to the font size. */
  widthOf(text: string): number {
    const [, probe] = makeCanvas(1, 1);
    probe.font = `${this.style.weight} 100px ${FONT}`;
    return probe.measureText(text).width / 100 + this.style.outline * [...text].length;
  }

  /** Redraw at the current font size and screen density on the next draw(). */
  invalidate(): void {
    this.shown = null;
  }

  draw(text: string): void {
    if (text === this.shown) return;
    this.shown = text;

    const dpr = window.devicePixelRatio;
    const px = Math.max(1, parseFloat(getComputedStyle(this.host).fontSize) * dpr);
    const font = `${this.style.weight} ${px}px ${FONT}`;
    const outline = this.style.outline * px;
    const [, probe] = makeCanvas(1, 1);
    probe.font = font;
    // Where each letter starts: kerned as usual, plus room for the outline.
    const chars = [...text];
    const starts = chars.map((char, i) => {
      const end = probe.measureText(chars.slice(0, i + 1).join('')).width;
      return end - probe.measureText(char).width + outline * (i + 0.5);
    });
    const textWidth = probe.measureText(text).width + outline * chars.length;
    const textHeight = px * CAP_HEIGHT + outline;
    const pad = Math.ceil(px * PAD);
    const width = textWidth + pad * 2;
    const height = textHeight + pad * 2;

    // The letters as one solid shape.
    const [letters, l] = makeCanvas(width, height);
    l.font = font;
    l.lineWidth = outline;
    l.lineJoin = 'round';
    l.lineCap = 'round';
    chars.forEach((char, i) => {
      const [x, y] = [pad + starts[i], pad + textHeight - outline / 2];
      l.fillText(char, x, y);
      l.strokeText(char, x, y);
    });

    // Everything except the letters: its shadow falls inwards, onto their edges.
    const [outside, o] = makeCanvas(width, height);
    o.fillStyle = '#fff';
    o.fillRect(0, 0, width, height);
    o.globalCompositeOperation = 'destination-out';
    o.drawImage(letters, 0, 0);

    // Thickness: light gathers along the edges, strongest at the top left and bottom right,
    // with a darker line just inside, as where real glass bends what is behind it.
    const [edges, e] = makeCanvas(width, height);
    const inner = (color: string, dx: number, dy: number, blur: number) => {
      e.shadowColor = color;
      e.shadowOffsetX = dx * px;
      e.shadowOffsetY = dy * px;
      e.shadowBlur = blur * px;
      e.drawImage(outside, 0, 0);
    };
    inner(`rgb(${TINT} / 0.35)`, 0.01, 0.03, 0.07);
    inner('rgb(18 34 84 / 0.34)', -0.012, -0.02, 0.026);
    inner('rgb(255 255 255 / 0.95)', 0.009, 0.013, 0.01);
    inner('rgb(255 255 255 / 0.9)', -0.006, -0.009, 0.006);
    inner('rgb(255 255 255 / 0.75)', 0, 0, 0.008);
    e.shadowColor = 'transparent';
    e.globalCompositeOperation = 'destination-in';
    e.drawImage(letters, 0, 0);

    // Clear body, then the edges on top so they stay bright.
    const [canvas, c] = makeCanvas(width, height);
    const fill = c.createLinearGradient(0, pad, 0, pad + textHeight);
    fill.addColorStop(0, `rgb(${TINT} / 0.82)`);
    fill.addColorStop(1, `rgb(${TINT} / 0.5)`);
    c.drawImage(letters, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = fill;
    c.fillRect(0, 0, width, height);
    c.globalCompositeOperation = 'source-over';
    c.drawImage(edges, 0, 0);

    // The host takes the size of the letters; the canvas is larger, for descenders.
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    canvas.style.margin = `${-pad / dpr}px`;
    this.host.style.width = `${textWidth / dpr}px`;
    this.host.style.height = `${textHeight / dpr}px`;
    this.host.replaceChildren(canvas);
  }
}
