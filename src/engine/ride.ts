// Boats, horses, cars, clouds: the character gets in or on, and from then on the thing carries it, until it gets off.
// It stands inside what has a hull, so that the hull hides its legs, and sits on everything else.
import { box, type Point, type Stroke } from "./geometry.ts";
import { type Form, PACE } from "./form.ts";
import type { Prop, World } from "./world.ts";

export interface Ride {
  thing: Prop;
  since: number;
  /** Where the feet, or the seat, are on the thing: to the side, and up from its lowest point. */
  x: number;
  up: number;
  /** The outline that hides the legs. Null: it sits on top. */
  hull: Point[] | null;
}

const INSIDE: Form[] = ["ship", "car"];
const RIDEABLE: Form[] = ["ship", "car", "animal", "flyer", "snake", "fish", "hopper"];
export const rideable = (o: Prop) => !!o.body && RIDEABLE.includes(o.body.form!);

const area = (p: Point[]) => Math.abs(p.reduce((a, q, i) => { const n = p[(i + 1) % p.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;
/** The highest and the lowest place where lines cross this x. */
function crossed(lines: Point[][], x: number): [number, number] | null {
  let top = Infinity, low = -Infinity;
  for (const p of lines)
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]];
      if (Math.min(a[0], b[0]) > x || Math.max(a[0], b[0]) < x) continue;
      const y = a[0] === b[0] ? Math.min(a[1], b[1]) : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
      [top, low] = [Math.min(top, y), Math.max(low, y)];
    }
  return top < Infinity ? [top, low] : null;
}

/** The largest wide shape. A hull that was drawn with an open side counts as closed. */
function hullOf(o: Prop): Point[] | null {
  const wide = o.ss.filter((s) => s.p.length > 2 && box([s]).w > o.w * 0.55 && area(s.p) > box([s]).w * box([s]).h * 0.25);
  const best = wide.sort((a, b) => area(b.p) - area(a.p))[0];
  return best ? [...best.p, best.p[0]] : null;
}

/** `tall` is the character, in the measure of the thing. */
function seatOf(o: Prop, tall: number): Pick<Ride, "x" | "up" | "hull"> {
  const hull = o.body && INSIDE.includes(o.body.form!) ? hullOf(o) : null;
  if (hull) {
    // Beside a mast, if there is one in the middle.
    const [top, low] = crossed([hull], 0) ?? [-o.h * 0.5, 0], sunk = Math.min((low - top) * 0.75, tall * (o.body!.form === "car" ? 0.45 : 0.3));
    const mast = o.ss.some((s: Stroke) => { const b = box([s]); return b.w < o.w * 0.12 && b.h > o.h * 0.4 && Math.abs(b.cx) < o.w * 0.1; });
    return { x: mast ? -o.w * 0.16 : 0, up: -top - sunk, hull };
  }
  // The saddle: the lowest place on top, somewhere in the middle, and on an animal rather behind the neck.
  const lines = o.ss.map((s) => s.p);
  let x = 0, up = Infinity;
  for (const u of o.body?.form === "animal" ? [-0.12, -0.06, -0.18, 0] : [0, -0.06, 0.06, -0.12, 0.12, -0.18, 0.18]) {
    const near = [-0.05, 0, 0.05].flatMap((d) => crossed(lines, (u + d) * o.w)?.[0] ?? []);
    if (near.length && -Math.min(...near) < up - 6) [x, up] = [u * o.w, -Math.min(...near)];
  }
  return { x, up: up < Infinity ? up : o.h, hull: null };
}

/** From now on it rides. */
export function board(w: World, o: Prop) {
  const h = w.hero;
  if (!h || h.roll || o.treasure || !w.props.includes(o)) return;
  if (w.riding && w.riding.thing !== o) getOff(w, true);
  const wide = h.w * h.k, tall = h.h * h.k, inside = !!o.body && INSIDE.includes(o.body.form!);
  // A nutshell grows until somebody fits in, but nobody's head may leave the page.
  const fit = Math.max(1, Math.min(1.8, Math.max((wide * (inside ? 1.7 : 1.5)) / o.w, inside ? 0 : (tall * 0.75) / o.h)));
  const { up } = seatOf(o, tall / fit), room = (w.G - 60 - tall * (inside ? 1 : 0.65)) / Math.max(1, up), k = Math.max(0.5, Math.min(fit, room));
  Object.assign(o, { held: "feet", vy: 0, free: true, tilt: undefined, size: k });
  w.riding = { thing: o, since: w.T, ...seatOf(o, tall / k) };
}

/** Down on the ground, beside it. */
export function getOff(w: World, quiet = false) {
  const r = w.riding, h = w.hero;
  w.riding = null;
  if (!r) return;
  const o = r.thing;
  if (o.held === "feet") Object.assign(o, { held: undefined, vy: o.y < w.G - 2 && !o.body ? 1 : 0 });
  o.due = w.T + 50;
  if (!h) return;
  Object.assign(h, { rides: undefined, sits: undefined });
  w.perch = 0;
  if (!quiet && !h.air && !w.leaving) w.leap(h, 330, (o.w * (o.k ?? 1)) * 0.7 + 60);
}

/** Before the character moves: how high it is, and whether it still rides at all. */
export function beforeRide(w: World, dt: number) {
  const h = w.hero!;
  if (w.boarding && w.T > w.boarding.until) w.boarding = null;
  if (w.boarding && !w.answer && !w.leaving && !w.turn && !w.mood && (!w.beat || w.beat.auto)) {
    const { thing } = w.boarding;
    w.boarding = null;
    if (w.props.includes(thing)) w.ride(thing);
  }
  const r = w.riding;
  if (!r) return;
  const o = r.thing;
  if (h.roll || w.away || o.held !== "feet" || o.gone !== undefined || !w.props.includes(o)) return getOff(w);
  const k = (o.k = (o.k ?? 1) + ((o.size ?? 1) - (o.k ?? 1)) * Math.min(1, dt * 7));
  h.rides = true;
  h.sits = r.hull ? undefined : 1;
  w.perch = r.up * k + (o.body?.alt ?? 0);
}

/** After it has moved: the thing is under it, and both sway together. */
export function afterRide(w: World) {
  const r = w.riding, h = w.hero!;
  if (!r) return;
  const o = r.thing, b = o.body, k = o.k ?? 1, sway = b ? b.bob - (b.alt ?? 0) : 0;
  h.bob += sway * k;
  h.tilt += (b?.tilt ?? 0) * 0.8;
  o.x = h.x - r.x * k * (b?.face ?? 1);
  o.y = h.y + r.up * k;
}

/** How much faster than on its own feet. */
export const pull = (w: World) => (w.riding ? (w.riding.thing.body?.form ? PACE[w.riding.thing.body.form] * 1.15 : 1) : 1);

/** The hull where it is now, for whoever draws the legs. */
export function hullNow(w: World): Point[] | null {
  const r = w.riding;
  if (!r?.hull) return null;
  const { thing: o } = r, b = o.body, k = o.k ?? 1, a = b?.tilt ?? 0, c = Math.cos(a), s = Math.sin(a), y0 = o.y - (b ? b.bob - (b.alt ?? 0) : 0) * k;
  return r.hull.map(([x, y]): Point => { const u = x * k * (b?.face ?? 1), v = y * k; return [o.x + u * c - v * s, y0 + u * s + v * c]; });
}
