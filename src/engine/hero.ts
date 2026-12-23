import { bent, type Form, holds } from "./form.ts";
import type { Point, Stroke } from "./geometry.ts";
import { type Limb, rig, type Rig, type RigFix } from "./rig.ts";

export type Act = "walk" | "stand" | "dance" | "panic";

export interface Hero extends Rig {
  x: number;
  y: number;
  /** Scale now, and the scale it grows or shrinks to. */
  k: number;
  goal: number;
  vy: number;
  /** Walking phase. */
  t: number;
  age: number;
  face: number;
  act: Act;
  state: "wake" | "fall" | "live";
  sq: number;
  tilt: number;
  bob: number;
  twitch: number;
  dx: number;
  air: boolean;
  jx: number;
  spin: number;
  /** It is a ball: angle, turning speed and speed, and what keeps it from getting stuck. See physics.ts. */
  roll?: { a: number; v: number; vx: number; since: number; x: number; y: number; stuck: number; through: number };
  /** What kind of body it is. Unset: two legs, or hopping without any. See form.ts. */
  form?: Form;
  /** How far it has gone, how fast it is and wants to be, and how high it flies. */
  way?: number;
  v?: number;
  want?: number;
  ahead?: number;
  alt?: number;
  /** What it does with its hands, how far it leans over, and how far it has sat down. See beats.ts. */
  hands?: "up" | "out" | "down" | "talk" | "hips";
  /** Which way its body is turned on a popped-up page: 0 to the right, half a turn to the left. */
  yaw?: number;
  /** How far back it stands (below 0) on a popped-up page, and at which angle it walks away from us. See roam.ts. */
  z?: number;
  away?: number;
  lean?: number;
  sits?: number;
  /** Something carries it, so its own legs are still. See ride.ts. */
  rides?: boolean;
  /** Running off the page. */
  gone?: boolean;
}

export function birth(view: { W: number; H: number }, strokes: Stroke[], small = false, fix: RigFix = {}): Hero {
  const r = rig(strokes, fix);
  return {
    ...r,
    x: r.B.cx, y: r.B.b,
    k: 1, goal: small ? Math.min(1, 70 / r.h) : Math.min(1.1, (view.H * 0.36) / r.h, (view.W * 0.34) / r.w),
    vy: 0, t: 0, age: 0, face: 1, act: "walk", state: "wake",
    sq: 0, tilt: 0, bob: 0, twitch: 0, dx: 0, air: false, jx: 0, spin: 0,
  };
}

/** The little one who waits on the empty page, and may come back later. */
export function potato(x: number, y: number): Stroke[] {
  const o = (cx: number, cy: number, a: number, b: number, n = 26): Stroke => ({
    c: 0,
    p: Array.from({ length: n + 1 }, (_, i): Point => [
      cx + Math.cos((i / n) * 6.28) * a * (1 + 0.06 * Math.sin(i)),
      cy + Math.sin((i / n) * 6.28) * b,
    ]),
  });
  const l = (...p: Point[]): Stroke => ({ c: 0, p });
  return [
    o(x, y, 24, 20), o(x + 6, y - 5, 2, 2, 8), o(x + 16, y - 5, 2, 2, 8),
    l([x + 4, y + 6], [x + 11, y + 9], [x + 18, y + 5]),
    l([x - 8, y + 18], [x - 9, y + 28], [x - 9, y + 40], [x - 3, y + 40]),
    l([x + 8, y + 18], [x + 9, y + 28], [x + 9, y + 40], [x + 15, y + 40]),
    l([x - 22, y], [x - 31, y + 6], [x - 36, y + 13]),
  ];
}

/** Angle of a limb. */
function pose(e: Limb, h: Hero) {
  const own = holds(h, e.kind, e.side, e.ph);
  if (own !== null) return own;
  const s = Math.sin(h.t + e.ph), m = h.rides ? (h.act === "dance" ? "dance" : "stand") : h.air ? "air" : h.act;
  if (h.sits && e.kind === "leg") return (e.ph ? -1.05 : -1.3) * h.sits;
  if (h.hands && e.kind === "arm" && m !== "air") {
    const front = e.side > 0;
    if (h.hands === "up") return -e.side * 1.15 + s * 0.04;
    if (h.hands === "out") return front ? -0.55 : -1.1;
    if (h.hands === "down") return front ? 0.35 : -0.8;
    if (h.hands === "talk") return -e.side * 0.45 + Math.sin(h.t * 3.4 + e.ph) * 0.4;
    return e.side * 0.3;
  }
  if (m === "stand" && e.kind !== "hair") return e.kind === "leg" ? 0 : s * 0.06;
  if (e.kind === "leg") return m === "air" ? (e.ph ? -0.5 : 0.5) : m === "dance" ? s * 0.3 : s * (m === "panic" ? 0.75 : 0.45);
  if (e.kind === "arm") {
    if (m === "air") return -e.side * 0.9;
    if (m === "dance") return -e.side * 0.6 + Math.sin(h.t * 2 + e.ph) * 0.5;
    if (m === "panic") return -e.side * 0.9 + Math.sin(h.t * 2 + e.ph) * 0.6;
    return s * 0.35;
  }
  return Math.sin(h.t * 1.3) * 0.14;
}

/** The points of stroke n where they are now, with the limbs in motion. Or other points that move with it; `along` tells at which point of the stroke each of them is. */
export function posed(h: Hero, n: number, T: number, points = h.ss[n].p, along = (i: number) => i): Point[] {
  const s = h.ss[n], live = h.state === "live";
  if (!s.seg.length) return live && h.form ? bent(h, s, points) : points;
  const swung = points.map((q, i): Point => {
    const e = s.seg.find((e) => along(i) <= e.to) || s.seg[0];
    const r = live ? pose(e, h) : h.twitch * Math.sin(T * 40 + n);
    const c = Math.cos(r), d = Math.sin(r), x = q[0] - e.x, y = q[1] - e.y;
    return [e.x + x * c - y * d, e.y + x * d + y * c];
  });
  return live && h.form ? bent(h, s, swung) : swung;
}
