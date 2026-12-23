// Gives a flat drawing a body. Closed lines swell like a cushion, other lines stay lines. No browser, no clock, no randomness.
import { box, dist, inside, length, type Point, type Stroke } from "../engine/geometry.ts";
import type { RigStroke } from "../engine/rig.ts";

/** Compared to a real ball: a circle becomes a thick cushion. */
const FAT = 0.78;
/** How much of its own height something has that lies on something else. */
const LOW = 0.5;
const PEN = 6;

/** The front half of a cushion. The back is the same, mirrored. */
export interface Skin {
  xy: Point[];
  z: number[];
  normal: [number, number, number][];
  tri: number[];
}
export interface Body {
  /** Stroke number. */
  n: number;
  skin: Skin;
  /** Pen colour of the surface. Null is blank paper. */
  colour: number | null;
  /** Its edge gets a contour, seen from every side, in the colour of this stroke. */
  contour: boolean;
  line: number;
  /** How far from the middle it sits. Wheels are there twice, once on each side. */
  off: number;
  twice: boolean;
}
export interface Wire {
  n: number;
  /** Which points of the stroke it uses, how far each is from the middle, and how thick it is there. */
  at: number[];
  z: number[];
  r: number[];
  /** It lies on a body, so it is there on both sides. */
  twice: boolean;
}

export const isClosed = (s: Stroke) => {
  if (s.u) return true;
  if (s.p.length < 6) return false;
  const l = length(s);
  // A scribble that comes back to where it began has no inside worth the name.
  return dist(s.p[0], s.p.at(-1)!) < l * 0.18 && Math.abs(area(s.p)) > l * l * 0.012;
};
const area = (p: Point[]) => p.reduce((n, a, i) => n + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) / 2;

function toSegment(q: Point, a: Point, b: Point) {
  const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * x + (q[1] - a[1]) * y) / (x * x + y * y || 1)));
  return Math.hypot(q[0] - a[0] - x * t, q[1] - a[1] - y * t);
}

/** A soap film blown up over the outline: its square is the height, so the edge is round and not sharp. */
function field(outline: Point[]) {
  const b = box([{ p: outline }]), big = Math.max(b.w, b.h), small = Math.min(b.w, b.h);
  const cell = Math.max(big / 90, Math.min(big / Math.max(12, Math.min(48, big / 3)), small / 10)), cols = Math.ceil(b.w / cell) + 3, rows = Math.ceil(b.h / cell) + 3;
  const x0 = b.cx - ((cols - 1) * cell) / 2, y0 = b.cy - ((rows - 1) * cell) / 2;
  const every = Math.max(1, Math.floor(outline.length / 140)), edge = outline.filter((_, i) => i % every === 0);
  const d = new Float64Array(cols * rows), u = new Float64Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const q: Point = [x0 + i * cell, y0 + j * cell];
      let near = 1e9;
      for (let k = 0; k < edge.length; k++) near = Math.min(near, toSegment(q, edge[k], edge[(k + 1) % edge.length]));
      d[j * cols + i] = inside(q, edge) ? near : -near;
    }
  for (let n = Math.max(cols, rows) * 2; n--; )
    for (let k = cols; k < d.length - cols; k++)
      if (d[k] > 0) u[k] += 1.8 * ((u[k - 1] + u[k + 1] + u[k - cols] + u[k + cols] + 4 * cell * cell) / 4 - u[k]);
  /** Square of the height, and its slopes. */
  const sample = (q: Point) => {
    const x = (q[0] - x0) / cell, y = (q[1] - y0) / cell, i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= cols - 1 || j >= rows - 1) return [0, 0, 0];
    const s = x - i, t = y - j, k = j * cols + i, [a, c, e, f] = [u[k], u[k + 1], u[k + cols], u[k + cols + 1]];
    return [(a * (1 - s) + c * s) * (1 - t) + (e * (1 - s) + f * s) * t, ((c - a) * (1 - t) + (f - e) * t) / cell, ((e - a) * (1 - s) + (f - c) * s) / cell];
  };
  /** Distance to the edge, positive inside. */
  const away = (q: Point) => {
    const x = Math.max(0, Math.min(cols - 1.001, (q[0] - x0) / cell)), y = Math.max(0, Math.min(rows - 1.001, (q[1] - y0) / cell)), i = Math.floor(x), j = Math.floor(y), k = j * cols + i;
    return (d[k] * (1 - x + i) + d[k + 1] * (x - i)) * (1 - y + j) + (d[k + cols] * (1 - x + i) + d[k + cols + 1] * (x - i)) * (y - j);
  };
  return { d, cols, rows, cell, x0, y0, sample, away };
}

interface Shape {
  n: number;
  s: RigStroke;
  size: number;
  f: ReturnType<typeof field>;
  lies: boolean;
  off: number;
  /** The stroke that is its outline, and the one that colours it. */
  line: number;
  fill: RigStroke;
}

export function puff(ss: RigStroke[]): { bodies: Body[]; wires: Wire[] } {
  const shapes: Shape[] = [];
  const closed = ss.map((s, n) => ({ s, n, size: isClosed(s) ? Math.abs(area(s.p)) : 0 })).filter((e) => e.size > 0).sort((a, b) => b.size - a.size);
  /** How high the surface is at a spot, counting only the first shapes, which are the largest. */
  const top = (q: Point, first = shapes.length): number => {
    let z = 0;
    for (let i = 0; i < first; i++) {
      const o = shapes[i];
      const h = FAT * Math.sqrt(Math.max(0, o.f.sample(q)[0]));
      if (h > 0) z = Math.max(z, o.lies ? top(q, i) + h * LOW : o.off + h);
    }
    return z;
  };
  /** Points right on the edge count as inside, so each is moved a little towards the middle. */
  const within = (p: Point[], o: Shape) => {
    const b = box([{ p }]);
    return p.filter((q) => inside([q[0] + (b.cx - q[0]) * 0.04, q[1] + (b.cy - q[1]) * 0.04], o.s.p)).length > p.length * 0.6;
  };
  /** Legs and arms do not all start in the middle: half of them are a little nearer. */
  const aside = (s: RigStroke) => {
    const e = s.seg[0];
    return !e || e.kind === "hair" ? 0 : (e.ph ? -1 : 1) * top([e.x, e.y]) * 0.45;
  };
  const filled = (s: Stroke) => s.in !== undefined || !!s.f || !!s.u, outlines = new Set<number>();
  for (const { s, n, size } of closed) {
    // A shape, and then the same line again as its outline: that is one body, not two.
    const same = shapes.find((o) => size > o.size * 0.8 && !(filled(s) && filled(o.fill)) && within(s.p, o) && o.s.seg[0]?.kind === s.seg[0]?.kind);
    if (same) {
      outlines.add(n);
      if (filled(s)) same.fill = s;
      else same.line = n;
      continue;
    }
    const wheel = !!s.wheel && !shapes.some((o) => o.s.wheel === s.wheel), lies = !wheel && shapes.some((o) => within(s.p, o));
    const f = field(s.p), b = box([s]);
    shapes.push({ n, s, size, f, lies, off: lies ? 0 : wheel ? top([b.cx, b.cy - b.h * 0.3]) * 0.9 : aside(s), line: n, fill: s });
  }

  const lines = ss.some((s) => !s.u);
  const bodies = shapes.map(({ n, s, f, lies, off, line, fill }, first): Body => {
    const { d, cols, rows, cell, x0, y0, sample, away } = f, skin: Skin = { xy: [], z: [], normal: [], tri: [] }, known = new Map<number, number>();
    const add = (key: number, q: Point, rim: boolean) => {
      const old = known.get(key);
      if (old !== undefined) return old;
      const [u, ux, uy] = sample(q), own = rim ? 0 : FAT * Math.sqrt(Math.max(u, 0)), k = lies ? LOW : 1;
      let normal: [number, number, number] = [-ux * FAT * FAT * k, -uy * FAT * FAT * k, 2 * own + 1e-3];
      if (rim) {
        // At the seam it looks straight outwards, along the slope of the distance to the edge.
        const e = cell * 1.4, gx = away([q[0] + e, q[1]]) - away([q[0] - e, q[1]]), gy = away([q[0], q[1] + e]) - away([q[0], q[1] - e]);
        normal = [-gx, -gy, 1e-3];
      }
      if (lies) {
        // It follows the slope of what it lies on.
        const e = cell, gx = (top([q[0] + e, q[1]], first) - top([q[0] - e, q[1]], first)) / (2 * e), gy = (top([q[0], q[1] + e], first) - top([q[0], q[1] - e], first)) / (2 * e);
        normal = [normal[0] - gx * normal[2], normal[1] - gy * normal[2], normal[2]];
      }
      const l = Math.hypot(...normal) || 1;
      skin.normal.push([normal[0] / l, normal[1] / l, normal[2] / l]);
      skin.z.push(lies ? top(q, first) + own * LOW + 0.6 : own);
      known.set(key, skin.xy.push(q) - 1);
      return skin.xy.length - 1;
    };
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        const ring: number[] = [], corner = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        corner.forEach(([x, y], c) => {
          const [v, w] = corner[(c + 1) % 4], a = y * cols + x, b = w * cols + v;
          if (d[a] > 0) ring.push(add(a * 3, [x0 + x * cell, y0 + y * cell], false));
          if (d[a] > 0 !== d[b] > 0) {
            const t = d[a] / (d[a] - d[b]), across = y === w;
            ring.push(add(Math.min(a, b) * 3 + (across ? 1 : 2), [x0 + (x + (v - x) * t) * cell, y0 + (y + (w - y) * t) * cell], true));
          }
        });
        for (let k = 2; k < ring.length; k++) skin.tri.push(ring[0], ring[k - 1], ring[k]);
      }
    const b = box([s]), dot = Math.min(b.w, b.h) < PEN * 2.7;
    return { n, skin, off, twice: lies || !!s.wheel, contour: !lies && (!s.u || lines), line, colour: fill.in ?? (fill.f || fill.u || dot ? fill.c : null) };
  });

  const wires = ss.flatMap((s, n): Wire[] => {
    const shape = shapes.find((o) => o.line === n);
    // The edge of a body is its contour. A line that lies on a body is drawn there.
    if (s.u || (shape ? !shape.lies : outlines.has(n) || shapes.some((o) => o.n === n))) return [];
    const at = s.p.flatMap((_, i) => (i ? [] : [0]));
    s.p.forEach((q, i) => (dist(q, s.p[at.at(-1)!]) >= 2.5 || (i === s.p.length - 1 && i > 0 && dist(q, s.p[at.at(-1)!]) > 0.4)) && at.push(i));
    const r = at.map((i) => Math.max(0.6, (PEN / 2) * (s.s ?? 1) * (s.w?.[i] ?? 1)));
    const twice = shapes.some((o, i) => (!shape || i < shapes.indexOf(shape)) && within(s.p, o));
    const aloft = aside(s), high = at.map((i, k) => (twice ? top(s.p[i], shape ? shapes.indexOf(shape) : undefined) + r[k] * 0.35 : aloft));
    // No jumps where it leaves the body.
    const z = high.map((_, k) => { const near = high.slice(Math.max(0, k - 1), k + 2); return near.reduce((a, b) => a + b, 0) / near.length; });
    return [{ n, at, z, r, twice }];
  });
  return { bodies, wires };
}
