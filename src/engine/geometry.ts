export type Point = [number, number];
/** One pen stroke: colour index and points. */
export interface Stroke {
  c: number;
  p: Point[];
  /** Filled with its colour. */
  f?: boolean;
  /** Width compared to the ordinary pen. */
  s?: number;
  /** Width at every point, on top of that: a brush. */
  w?: number[];
  /** Colour of the area inside a closed line. */
  in?: number;
  /** Not a line but a patch of colour under the lines, made by filling the space between them. */
  u?: boolean;
}
export interface Box {
  x: number;
  y: number;
  r: number;
  b: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mod = (a: number, n: number) => ((a % n) + n) % n;

export function box(strokes: { p: Point[] }[]): Box {
  let x = 1e9, y = 1e9, r = -1e9, b = -1e9;
  for (const s of strokes)
    for (const [px, py] of s.p) {
      x = Math.min(x, px);
      y = Math.min(y, py);
      r = Math.max(r, px);
      b = Math.max(b, py);
    }
  return { x, y, r, b, w: r - x, h: b - y, cx: (x + r) / 2, cy: (y + b) / 2 };
}

export const length = (s: { p: Point[] }) => s.p.reduce((n, q, i) => (i ? n + dist(q, s.p[i - 1]) : 0), 0);

export function inside(q: Point, polygon: Point[]) {
  let k = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) k = !k;
  }
  return k;
}

/** Repeatable noise in -0.5..0.5 from two numbers. */
export const jitter = (a: number, b: number) => {
  const n = Math.sin(a * 12.99 + b * 78.23) * 43758.5;
  return n - Math.floor(n) - 0.5;
};

export const oval = (x: number, y: number, a: number, b: number, n = 16): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => [x + Math.cos((i / n) * 6.283) * a, y + Math.sin((i / n) * 6.283) * b]);

/** Repeats every point, which keeps corners sharp when a line is smoothed. */
export const sharp = (points: Point[]): Point[] => points.flatMap((p) => [p, p]);

/** Seeded random numbers (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A line through some corners, with a point every few pixels so that it bends and shivers like a drawn one. */
export function through(...corners: Point[]): Point[] {
  const out: Point[] = [corners[0]];
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]], n = Math.max(1, Math.round(dist(a, b) / 6));
    for (let j = 1; j <= n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}
