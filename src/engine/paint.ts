// What the drawing tools do to strokes: smooth, mirror, fill and rub out.
import { box, dist, inside, length, type Point, type Stroke } from "./geometry.ts";

/** Ends this close are taken to meet. */
const GAP = 18;
const meets = (s: Stroke) => dist(s.p[0], s.p.at(-1)!) < Math.max(GAP, length(s) * 0.18);
const area = (p: Point[]) => Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;

/** Takes the tremble out of a line. Sharp corners stay. */
export function smooth(points: Point[]): Point[] {
  const n = points.length;
  if (n < 6) return points;
  const closed = dist(points[0], points[n - 1]) < GAP && length({ p: points }) > GAP * 4;
  const corner = points.map((q, i) => {
    const a = points[i - 4], b = points[i + 4];
    if (!a || !b) return false;
    const u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]];
    return u[0] * v[0] + u[1] * v[1] < 0.3 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]);
  });
  let p = points;
  for (let round = 0; round < 12; round++)
    p = p.map((q, i): Point => {
      if (corner[i] || (!closed && (i === 0 || i === n - 1))) return q;
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
      return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4];
    });
  return closed ? [...p.slice(0, -1), p[0]] : p;
}

/** The end of a brush line gets thin. */
export function taper(w: number[]): number[] {
  const n = Math.min(6, Math.floor(w.length / 3));
  return w.map((v, i) => (i < w.length - n ? v : v * (0.25 + (0.75 * (w.length - 1 - i)) / n)));
}

/**
 * The stroke and its mirror image. Half a shape, drawn from the axis back to the axis, becomes one closed shape.
 * Something drawn across the axis is whole already and stays as it is.
 */
export function mirrored(s: Stroke, axis: number): Stroke[] {
  const left = s.p.filter((q) => q[0] < axis).length / s.p.length;
  if ((left > 0.25 && left < 0.75) || s.p.every((q) => Math.abs(q[0] - axis) < 8)) return [s];
  const twin: Stroke = { ...s, p: s.p.map((q) => [2 * axis - q[0], q[1]]) };
  const near = (q: Point) => Math.abs(q[0] - axis) < 16;
  if (!near(s.p[0]) || !near(s.p.at(-1)!) || length(s) < 40) return [s, twin];
  return [{ ...s, p: [...s.p, ...twin.p.toReversed()], ...(s.w && { w: [...s.w, ...s.w.toReversed()] }) }];
}

/** Which of the lines the eraser touches on its way. `reach` adds to half the line's own width. */
export function touched(lines: { p: Point[]; half: number }[], path: Point[], reach: number): number[] {
  const way = path.flatMap((q, i): Point[] => {
    if (!i) return [q];
    const a = path[i - 1], n = Math.max(1, Math.ceil(dist(a, q) / reach));
    return Array.from({ length: n }, (_, j) => [a[0] + ((q[0] - a[0]) * (j + 1)) / n, a[1] + ((q[1] - a[1]) * (j + 1)) / n]);
  });
  const toSegment = (q: Point, a: Point, b: Point) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dy * t);
  };
  return lines.flatMap(({ p, half }, i) => (way.some((q) => p.some((b, j) => toSegment(q, p[Math.max(0, j - 1)], b) < reach + half)) ? [i] : []));
}

/** Colour inside one closed line, a new patch between several lines, or an existing patch in another colour. */
export type Fill = { inside: number } | { patch: Point[] } | { again: number };

/** Like a paint bucket: what does a tap at q fill? Null when the colour would run out. */
export function fillAt(strokes: Stroke[], q: Point): Fill | null {
  const lines = strokes.filter((s) => !s.u && s.p.length > 1);
  if (!lines.length) return null;
  const shape = region(lines, q);
  const closed = strokes
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !s.u && s.p.length > 5 && meets(s) && inside(q, s.p))
    .map(({ s, i }) => ({ i, a: area(s.p) }))
    .sort((a, b) => a.a - b.a);
  if (!shape) return closed.length ? { inside: closed[0].i } : null;
  const size = area(shape), same = (a: number) => size > a * 0.8 && size < a * 1.3;
  const one = closed.find((c) => same(c.a));
  if (one) return { inside: one.i };
  const old = strokes.findIndex((s) => s.u && inside(q, s.p) && same(area(s.p)));
  return old >= 0 ? { again: old } : { patch: shape };
}

/** Floods a grid from q until it meets lines. Small gaps between the ends of lines are closed. Returns the outer edge. */
function region(lines: Stroke[], q: Point): Point[] | null {
  const b = box(lines), cell = Math.max(1.5, Math.max(b.w, b.h) / 300);
  const cols = Math.ceil(b.w / cell) + 7, rows = Math.ceil(b.h / cell) + 7;
  const X = (x: number) => Math.round((x - b.x) / cell) + 3, Y = (y: number) => Math.round((y - b.y) / cell) + 3;
  const wall = new Uint8Array(cols * rows), wet = new Uint8Array(cols * rows);
  const mark = (a: Point, c: Point) => {
    const n = Math.max(1, Math.ceil((dist(a, c) / cell) * 2));
    for (let i = 0; i <= n; i++) wall[Y(a[1] + ((c[1] - a[1]) * i) / n) * cols + X(a[0] + ((c[0] - a[0]) * i) / n)] = 1;
  };
  for (const s of lines) {
    for (let i = 1; i < s.p.length; i++) mark(s.p[i - 1], s.p[i]);
    if (s.p.length > 5 && meets(s)) mark(s.p[0], s.p.at(-1)!);
    for (const end of [s.p[0], s.p.at(-1)!]) {
      let best: Point | null = null, d = GAP;
      for (const o of lines) if (o !== s) for (const r of o.p) if (dist(r, end) < d) [d, best] = [dist(r, end), r];
      if (best) mark(end, best);
    }
  }

  // A tap right on a line counts for the free spot beside it.
  const x0 = X(q[0]), y0 = Y(q[1]);
  if (x0 < 1 || y0 < 1 || x0 >= cols - 1 || y0 >= rows - 1) return null;
  const spot = [[0, 0], [0, 2], [2, 0], [0, -2], [-2, 0]].map(([x, y]) => (y0 + y) * cols + x0 + x).find((i) => wall[i] === 0);
  if (spot === undefined) return null;
  const todo = [spot];
  wet[spot] = 1;
  while (todo.length) {
    const i = todo.pop()!, x = i % cols, y = (i - x) / cols;
    if (!x || !y || x === cols - 1 || y === rows - 1) return null; // it ran out
    for (const j of [i - 1, i + 1, i - cols, i + cols])
      if (!wet[j] && !wall[j]) {
        wet[j] = 1;
        todo.push(j);
      }
  }

  // Reach under the lines, then walk around the edge.
  const wide = new Uint8Array(cols * rows);
  wet.forEach((v, i) => {
    if (v) for (const dy of [-cols, 0, cols]) for (const dx of [-1, 0, 1]) wide[i + dy + dx] = 1;
  });
  const start = wide.indexOf(1), turns = [1, 1 + cols, cols, cols - 1, -1, -1 - cols, -cols, 1 - cols];
  const edge: Point[] = [];
  let at = start, way = 0;
  for (let n = 0; n < cols * rows; n++) {
    edge.push([((at % cols) - 3) * cell + b.x, (Math.floor(at / cols) - 3) * cell + b.y]);
    const next = turns.findIndex((_, k) => wide[at + turns[(way + 5 + k) % 8]]);
    way = (way + 5 + next) % 8;
    at += turns[way];
    if (at === start) break;
  }
  return edge.length < 8 ? edge : smooth([...edge, edge[0]]).filter((_, i) => i % 3 === 0);
}

/** The strokes after a fill. */
export function filled(strokes: Stroke[], fill: Fill, c: number): Stroke[] {
  if ("patch" in fill) return [...strokes, { c, u: true, p: fill.patch }];
  return strokes.map((s, i) => ("inside" in fill && i === fill.inside ? { ...s, in: c } : "again" in fill && i === fill.again ? { ...s, c } : s));
}
