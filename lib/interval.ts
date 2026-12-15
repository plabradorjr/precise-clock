/**
 * Interval fusion for clock synchronisation.
 *
 * Every timing exchange yields an interval that must contain the true clock
 * offset if the exchange obeyed causality (a reply cannot arrive before the
 * request was sent). Intersecting the intervals of many exchanges gives a
 * tighter guaranteed bound than any single exchange. Marzullo's algorithm does
 * this while tolerating a minority of bad intervals ("falsetickers").
 *
 * Used by the server (combining NTP sources) and the browser (combining HTTP
 * samples of one sync burst).
 */

export interface Measurement {
  /** Centre of the interval: the offset estimate, in ms. */
  offset: number;
  /** Half-width of the interval, in ms (>= 0). */
  bound: number;
}

export interface Fusion {
  /** Best estimate: the midpoint of the agreed region (the minimax estimate). */
  offset: number;
  /** Guaranteed half-width around `offset`, if the agreeing intervals are correct. */
  bound: number;
  lo: number;
  hi: number;
  /** Number of intervals covering the chosen region. */
  agree: number;
  /** Number of valid intervals considered. */
  total: number;
  /** Indexes (into the input array) of the intervals covering the region. */
  members: number[];
}

interface Region {
  lo: number;
  hi: number;
}

/** Regions covered by the largest number of intervals (Marzullo's algorithm). */
export function marzulloRegions(items: readonly Measurement[]): { regions: Region[]; count: number } {
  const edges: Array<[x: number, kind: 0 | 1]> = [];
  for (const m of items) edges.push([m.offset - m.bound, 0], [m.offset + m.bound, 1]);
  // Closed intervals: at equal positions, process starts (0) before ends (1).
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let count = 0;
  let best = 0;
  let regions: Region[] = [];
  for (let i = 0; i < edges.length; i++) {
    const [x, kind] = edges[i];
    if (kind === 1) {
      count--;
      continue;
    }
    count++;
    // A start edge is always followed by at least its own end edge.
    const next = edges[i + 1][0];
    if (count > best) {
      best = count;
      regions = [{ lo: x, hi: next }];
    } else if (count === best) {
      regions.push({ lo: x, hi: next });
    }
  }
  return { regions, count: best };
}

/**
 * Fuse measurements into one estimate. Among equally supported regions, the
 * one backed by the single tightest measurement wins.
 */
export function fuse(items: readonly Measurement[]): Fusion | null {
  const index: number[] = [];
  items.forEach((m, i) => {
    if (Number.isFinite(m.offset) && Number.isFinite(m.bound) && m.bound >= 0) index.push(i);
  });
  if (index.length === 0) return null;
  const list = index.map((i) => items[i]);

  const { regions } = marzulloRegions(list);
  let best: Fusion | null = null;
  let bestTightest = Infinity;

  for (const r of regions) {
    const members: number[] = [];
    let tightest = Infinity;
    const eps = 1e-9 * Math.max(1, Math.abs(r.lo), Math.abs(r.hi));
    list.forEach((m, j) => {
      if (m.offset - m.bound <= r.lo + eps && m.offset + m.bound >= r.hi - eps) {
        members.push(index[j]);
        tightest = Math.min(tightest, m.bound);
      }
    });
    if (members.length === 0 || tightest >= bestTightest) continue;
    bestTightest = tightest;
    best = {
      offset: (r.lo + r.hi) / 2,
      bound: Math.max(0, (r.hi - r.lo) / 2),
      lo: r.lo,
      hi: r.hi,
      agree: members.length,
      total: list.length,
      members,
    };
  }
  return best;
}
