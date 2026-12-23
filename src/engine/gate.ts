// Other ways to the next page than turning it: through a door, or by looking closer or from further away.
import { box, type Point } from "./geometry.ts";
import { beside, depthOf, drawnAt, seenAt } from "./depth.ts";
import { layout, type Page } from "./pages.ts";
import { apart } from "./roam.ts";
import type { Input, Prop, World } from "./world.ts";

export const WAYS = ["turn", "door", "zoom_in", "zoom_out"] as const;
export type Way = (typeof WAYS)[number];
type PageInput = Extract<Input, { type: "page" }>;

/** How a page hangs together with another one. The inner page is seen in a spot of the outer one. */
export interface Link {
  /** The page it was reached from. */
  page: number;
  way: Exclude<Way, "turn">;
  /** The spot, in pixels on the outer page. */
  at: Point;
  r: number;
}
/** The person's magnifying glass. It follows what it was held over. */
export interface Lens {
  at: Point;
  r: number;
  since: number;
  on: "hero" | Prop | null;
  off: Point;
  /** How far back the spot is, when it is held over nothing in particular. */
  z?: number;
}
/** On the way to a door. */
export interface Leaving {
  page: PageInput;
  door: Prop;
  since: number;
  phase: "walk" | "enter";
  k: number;
  x: number;
  y: number;
  /** What it had ridden here on. It gets off at the door, and is on it again behind. */
  mount?: Prop;
}

const HOLD = 30, ENTER = 0.45;
export const lensAt = (w: World, l: Lens): Point => {
  const o = l.on === "hero" ? w.hero : l.on;
  return o ? [o.x + l.off[0], o.y + l.off[1]] : l.at;
};

/** The same, where it is seen. */
export const lensSeen = (w: World, l: Lens) => seenAt(w, lensAt(w, l), l.on === "hero" ? undefined : l.on ? depthOf(w, l.on) : depthOf(w, l));

/** The person circles something with the magnifying glass, or taps on it. Returns what is there. */
export function look(w: World, points: Point[]) {
  const b = box([{ p: points }]), at: Point = [b.cx, b.cy], most = Math.min(w.W, w.H) * 0.3;
  const there = (o: { z?: number }) => beside(w, at, o);
  const r = Math.max(b.w, b.h) < 16 ? 60 : Math.max(26, Math.min(most, Math.max(b.w, b.h) / 2));
  const inside = (o: { x: number; y: number; z?: number }, wide: number, tall: number, at = there(o)) => Math.abs(at[0] - o.x) < wide / 2 + r * 0.3 && at[1] < o.y + r * 0.3 && at[1] > o.y - tall - r * 0.3;
  const h = w.away ? null : w.hero, prop = w.props.findLast((o) => inside(o, o.w, o.h));
  const on = prop ?? (h && inside(h, h.w * h.k, h.h * h.k) ? ("hero" as const) : null), o = on === "hero" ? h : on;
  w.lens = { at, r, since: w.T, on, off: o ? [there(o)[0] - o.x, there(o)[1] - o.y] : [0, 0], ...(w.roams && !o && { z: drawnAt(w) }) };
  return { what: prop ? "a thing" : on ? "the character" : at[1] > w.G ? "the ground" : at[1] < w.G * 0.4 ? "the sky" : "the scenery", ...(prop && { thing: prop.id }) };
}

/** Where the new page is seen in the old one, or the old one in the new one. */
export function linkTo(w: World, { way, thing, spot }: PageInput): Omit<Link, "page"> | null {
  const o = w.props.find((o) => o.id === thing), most = Math.min(w.W, w.H) * 0.3, size = (r: number) => Math.max(20, Math.min(most, r));
  if (way === "zoom_out") {
    const q = layout(w), at = q((spot?.at ?? [50, 30]) as Point), r = spot?.size ?? 12;
    return { way, at: inView(w, at), r: size(q([r, 0])[0] - q([0, 0])[0]) / 2 };
  }
  if (way === "door") return o ? { way, at: inView(w, spotOf(w, o)), r: size(Math.max(o.h, o.w) / 2) } : null;
  if (way !== "zoom_in") return null;
  if (o) return { way, at: inView(w, spotOf(w, o)), r: size(Math.min(o.w, o.h) / 3) };
  if (w.lens) return { way, at: inView(w, w.wide ? lensSeen(w, w.lens) : lensAt(w, w.lens)), r: size(w.lens.r) };
  const h = w.away ? null : w.hero;
  return { way, at: inView(w, h ? onPage(w, [h.x, h.y - h.h * h.k * 0.8], h) : [w.W / 2, w.G * 0.6]), r: 30 };
}
/** Where the view has to dive into it. */
const onPage = (w: World, q: Point, o: { z?: number }) => (w.wide ? seenAt(w, q, depthOf(w, o)) : q);
const spotOf = (w: World, o: Prop) => onPage(w, [o.x, o.y - o.h / 2], o);
const inView = (w: World, [x, y]: Point): Point => [Math.max(0, Math.min(w.W, x)), Math.max(0, Math.min(w.H, y))];

/** The link between two pages, and whether the way from the first to the second leads inwards. */
export function between(pages: Page[], from: number, to: number): { link: Link; inwards: boolean } | null {
  const there = pages[to]?.link, back = pages[from]?.link;
  const link = there?.page === from ? there : back?.page === to ? back : null;
  return link && { link, inwards: (link === there) !== (link.way === "zoom_out") };
}

/** Runs after the character has moved. */
export function stepGate(w: World, dt: number) {
  if (w.lens && w.T - w.lens.since > HOLD) w.lens = null;
  const l = w.leaving, h = w.hero;
  if (!l || !h) return;
  const o = l.door, t = w.T - l.since, far = Math.abs(o.x - h.x), to = o.x >= h.x ? 1 : -1;
  if (l.phase === "walk") {
    if (!w.props.includes(o)) return w.leave(); // rubbed out: then the page is just turned
    h.act = "walk";
    if (!h.air) h.face = to;
    if (far > 14 && t > 2.2) {
      // The road is long: the door comes to meet it.
      o.x -= to * Math.min(far, 520 * dt);
      o.y = l.y - Math.abs(Math.sin(t * 9)) * 24;
      if (w.roams) o.z = (o.z ?? 0) + ((h.z ?? 0) - (o.z ?? 0)) * Math.min(1, dt * 5);
    }
    if ((far > 14 || apart(w, o) || h.air) && t < 6) return;
    o.y = l.y;
    Object.assign(l, { phase: "enter", since: w.T, k: h.k, x: h.x });
    return;
  }
  const u = Math.min(1, t / ENTER);
  h.act = "stand";
  h.x = l.x + (o.x - l.x) * u;
  h.k = l.k * (1 - 0.75 * u);
  if (u < 1) return;
  h.k = l.k;
  h.act = "walk";
  w.leave();
}
