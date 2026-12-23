// A page that has popped up: where the camera is, and where things in the depth are seen. The story itself stays in one plane.
import { box, type Point, type Stroke } from "./geometry.ts";
import type { Prop, World } from "./world.ts";

/** Seconds until a page has popped up, and until it is flat again. */
export const POP = 1.8, SINK = 0.8;
/** The near edge of the ground, and the farthest layer of the place. */
export const NEAR = 150, FAR = -700;

const ease = (u: number) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

/** How far the page has popped up, from 0 (flat) to 1. */
export function popped(w: World) {
  if (w.mode !== "live" || !w.hero || w.pop === null) return 0;
  const t = w.T - w.pop;
  return w.calm ? (w.deep ? 1 : 0) : w.deep ? ease(t / POP) : 1 - ease(t / SINK);
}

export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];
export interface Camera {
  /** Distance of the eye when it looks straight on. */
  D: number;
  yaw: number;
  pitch: number;
  /** What it turns around, from the middle of the view, y downwards. */
  pivot: Point;
  amount: number;
  /** Where a spot of the flat page is seen when it lies at depth z. With the camera straight on, exactly where it was. */
  project(q: Point, z?: number): Point;
  /** The spot in the story's plane that is seen here. */
  unproject(q: Point): Point;
  /** A whole sheet at depth z, for a canvas. Exact at both ends of the ground. */
  sheet(z: number): Affine;
  /** The story's plane, exact around the character. */
  story: Affine;
}

/** The camera follows from the world alone. So it stands still while the world waits, and is the same in every replay. */
export function cameraOf(w: World): Camera {
  const { W, H, G, T } = w, D = Math.max(W, H) * 1.5, e = popped(w), h = w.hero;
  const swing = w.calm || !w.deep || w.pop === null ? 0 : Math.sin(Math.PI * Math.max(0, Math.min(1, (T - w.pop) / (POP * 1.5))));
  const yaw = e * (w.calm ? 0.12 : 0.18 * Math.sin(T * 0.33)) + swing * 0.38, pitch = e * (w.calm ? 0.12 : 0.12 + 0.03 * Math.sin(T * 0.21)) + swing * 0.1;
  const pivot: Point = [(w.away || !h ? W / 2 : h.x) - W / 2, G - H / 2];
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Coordinates here: x right, y down, z towards the eye, which rests at (0, 0, D).
  const project = (q: Point, z = 0): Point => {
    const near = (D - z) / D, x = (q[0] - W / 2) * near - pivot[0], y = (q[1] - H / 2) * near - pivot[1];
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy, y2 = y * cp + z1 * sp, z2 = z1 * cp - y * sp;
    const k = D / (D - z2);
    return [(x1 + pivot[0]) * k + W / 2, (y2 + pivot[1]) * k + H / 2];
  };
  const back = (x: number, y: number, z: number) => {
    const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
    return [x * cy + z1 * sy, y1, z1 * cy - x * sy];
  };
  const unproject = (q: Point): Point => {
    const eye = back(-pivot[0], -pivot[1], D), ray = back(q[0] - W / 2, q[1] - H / 2, -D), t = -eye[2] / ray[2];
    return [eye[0] + ray[0] * t + pivot[0] + W / 2, eye[1] + ray[1] * t + pivot[1] + H / 2];
  };
  const through = (a: Point, b: Point, c: Point, z: number): Affine => {
    // a and b lie side by side, and c straight above the middle between them.
    const [A, B, C] = [project(a, z), project(b, z), project(c, z)], long = b[0] - a[0], high = c[1] - a[1];
    const m = [(B[0] - A[0]) / long, (B[1] - A[1]) / long], n = [(C[0] - (A[0] + B[0]) / 2) / high, (C[1] - (A[1] + B[1]) / 2) / high];
    return [m[0], m[1], n[0], n[1], A[0] - m[0] * a[0] - n[0] * a[1], A[1] - m[1] * a[0] - n[1] * a[1]];
  };
  const x = pivot[0] + W / 2;
  return {
    D, yaw, pitch, pivot, amount: e, project, unproject,
    sheet: (z) => through([0, G], [W, G], [W / 2, G * 0.2], z),
    story: through([x - 60, G], [x + 60, G], [x, G - 200], 0),
  };
}

/** Where a spot of the page is seen now, and which spot is under the pointer. */
export const seenAt = (w: World, q: Point): Point => (popped(w) ? cameraOf(w).project(q) : q);
export const pageAt = (w: World, q: Point): Point => (popped(w) ? cameraOf(w).unproject(q) : q);

/** How far back something stands that is not the character. The newest is in front, as on a flat page. What the character carries or sits on is with it. */
export const lane = (w: World, o: Prop) => (o.held ? 0 : -50 - 28 * Math.min(4, w.props.length - 1 - w.props.indexOf(o)));

/** Below the ground: it is seen where the ground is cut off. */
export const isLow = (s: Stroke) => s.p.every((q) => q[1] > 56);

/** The place, sorted into sheets from far to near. What belongs to a large shape stays with it. Strokes in page units. */
export function sheets(backdrop: Stroke[]) {
  let known = sorted.get(backdrop);
  if (!known) sorted.set(backdrop, (known = sort(backdrop)));
  return known;
}
const sorted = new WeakMap<Stroke[], ReturnType<typeof sort>>();
function sort(backdrop: Stroke[], most = 6): { z: number; ss: { s: Stroke; n: number }[] }[] {
  type Sheet = { b: ReturnType<typeof box>; whole: boolean; ss: { s: Stroke; n: number }[] };
  const all: Sheet[] = [];
  backdrop.forEach((s, n) => {
    if (isLow(s)) return;
    const b = box([s]), whole = b.w > 80 && b.h > 30;
    const host = whole ? undefined : all.findLast((o) => !o.whole && s.p.filter((q) => q[0] > o.b.x - 2 && q[0] < o.b.r + 2 && q[1] > o.b.y - 2 && q[1] < o.b.b + 2).length >= s.p.length * 0.7);
    if (host) return void host.ss.push({ s, n });
    // The outline of something that fills the page.
    const twin = whole && all.at(-1)?.whole ? all.at(-1) : undefined;
    if (twin && !s.f) return void twin.ss.push({ s, n });
    all.push({ b, whole, ss: [{ s, n }] });
  });
  while (all.length > most) {
    // The two neighbours with the least in them become one.
    let at = 0;
    for (let i = 1; i < all.length - 1; i++) if (all[i].ss.length + all[i + 1].ss.length < all[at].ss.length + all[at + 1].ss.length) at = i;
    const [a, b] = all.splice(at, 2);
    all.splice(at, 0, { b: box([...a.ss, ...b.ss].map((e) => e.s)), whole: a.whole || b.whole, ss: [...a.ss, ...b.ss].sort((x, y) => x.n - y.n) });
  }
  return all.map(({ ss }, i) => ({ z: all.length < 2 ? -400 : FAR + 80 + (i / (all.length - 1)) * 400, ss }));
}

/** Lines that end at the edge of the page go on beyond it, because the camera can look there. Page units. */
export function beyond(p: Point[]): Point[] {
  const out = (q: Point): Point | null => {
    const x = q[0] <= 1 ? q[0] - 40 : q[0] >= 99 ? q[0] + 40 : q[0], y = q[1] <= 1 ? q[1] - 25 : q[1];
    return x === q[0] && y === q[1] ? null : [x, y];
  };
  return p.flatMap((q, i) => {
    const o = out(q);
    if (!o) return [q];
    return [...(i && !out(p[i - 1]) ? [q] : []), o, ...(i < p.length - 1 && !out(p[i + 1]) ? [q] : [])];
  });
}
