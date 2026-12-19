/** Seven-segment digits as SVG path data, shaped like the LCD of an old digital watch. */

/** Size of one digit, in the units the paths are drawn in. */
export const DIGIT_WIDTH = 54;
export const DIGIT_HEIGHT = 96;

/** Segment thickness. */
export const SEGMENT_THICKNESS = 13;

const W = DIGIT_WIDTH;
const H = DIGIT_HEIGHT;
const T = SEGMENT_THICKNESS;
/** Half the gap between neighbouring segments. */
const G = 1.2;
const MID = H / 2;

type Points = ReadonlyArray<readonly [number, number]>;
const flipX = (p: Points): Points => p.map(([x, y]) => [W - x, y]);
const flipY = (p: Points): Points => p.map(([x, y]) => [x, H - y]);
const toPath = (p: Points) => `M${p.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L')}Z`;

const top: Points = [[G, 0], [W - G, 0], [W - T - G, T], [T + G, T]];
const upperRight: Points = [[W, G], [W, MID - G], [W - T / 2, MID - G], [W - T, MID - T / 2 - G], [W - T, T + G]];
const middle: Points = [
  [T / 2 + G, MID],
  [T + G, MID - T / 2],
  [W - T - G, MID - T / 2],
  [W - T / 2 - G, MID],
  [W - T - G, MID + T / 2],
  [T + G, MID + T / 2],
];

/** Segments by their usual letters: a = top, then clockwise to f, g = middle. */
const SEGMENTS: Record<string, string> = {
  a: toPath(top),
  b: toPath(upperRight),
  c: toPath(flipY(upperRight)),
  d: toPath(flipY(top)),
  e: toPath(flipX(flipY(upperRight))),
  f: toPath(flipX(upperRight)),
  g: toPath(middle),
};

const LIT: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
};

const PATHS = Object.fromEntries(
  Object.entries(LIT).map(([char, segments]) => [char, [...segments].map((s) => SEGMENTS[s]).join('')]),
);

/** Path data for a digit, '-' or ' ' (blank). */
export function digitPath(char: string): string {
  return PATHS[char] ?? '';
}
