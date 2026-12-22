// What kind of body the drawing is, and how that kind moves. The engine guesses from the shape, at once; the agent, who
// has seen the drawing, may know better.
import { box, dist, length, type Point, type Stroke } from "./geometry.ts";
import type { Hero } from "./hero.ts";
import type { RigStroke } from "./rig.ts";

export const FORMS = ["biped", "animal", "car", "ship", "flyer", "snake", "fish", "hopper"] as const;
export type Form = (typeof FORMS)[number];
export const FORM_NOTES: Record<Form | "ball", string> = {
  biped: "steps on its legs",
  animal: "trots on three or more legs",
  car: "anything with wheels: its wheels turn",
  ship: "boats and whatever floats: it rocks, and brings its own water",
  flyer: "birds, planes, rockets, ghosts, balloons, butterflies: it is in the air, and its arms are wings",
  snake: "snakes, worms, trains of loops: a wave runs through it on the ground",
  fish: "swims through the air in a wave",
  hopper: "no legs: it hops",
  ball: "rolls by gravity, with physics on",
};
/** Walking speed compared to a biped. */
export const PACE: Record<Form, number> = { biped: 1, animal: 1.2, car: 2, ship: 0.85, flyer: 1.3, snake: 0.8, fish: 1.1, hopper: 1 };

/** Closed, and about as wide as high all around. */
export function roundish(s: Stroke) {
  const b = box([s]), size = Math.max(b.w, b.h), c: Point = [b.x + b.w / 2, b.y + b.h / 2];
  return s.p.length > 5 && size > 8 && dist(s.p[0], s.p.at(-1)!) < size * 0.35 && Math.min(b.w, b.h) > size * 0.7 && s.p.every((q) => dist(q, c) > size * 0.3 && dist(q, c) < size * 0.64);
}

export interface Wheel { x: number; y: number; r: number }
/** Round things that stand on the ground. `loose` takes any closed shape there, when somebody has said that it is a car. */
export function wheels(ss: Stroke[], loose = false): Wheel[] {
  const all = box(ss), found: Wheel[] = [];
  for (const s of ss) {
    const b = box([s]), r = Math.max(b.w, b.h) / 2, closed = dist(s.p[0], s.p.at(-1)!) < length(s) * 0.18;
    if (s.u || !(roundish(s) || (loose && closed)) || b.b < all.b - all.h * 0.16 || r * 2 < all.w * 0.09 || r * 2 > all.w * 0.6) continue;
    const w = { x: b.x + b.w / 2, y: b.y + b.h / 2, r };
    // A tyre and its rim are one wheel: the larger one.
    const same = found.findIndex((o) => dist([o.x, o.y], [w.x, w.y]) < Math.max(o.r, r) * 0.6);
    if (same < 0) found.push(w);
    else if (found[same].r < r) found[same] = w;
  }
  return found;
}

/** A first guess. Null when it moves like everybody did before: on two legs, or hopping without any. */
export function guessForm(h: Hero): Form | null {
  const lines = h.ss.filter((s) => !s.u), all = box(lines), on = wheels(lines);
  const isWheel = (s: Stroke) => { const b = box([s]); return on.some((w) => dist([w.x, w.y], [b.x + b.w / 2, b.y + b.h / 2]) < w.r && b.w <= w.r * 2.1); };
  const legs = lines.filter((s) => !isWheel(s) && s.seg.some((e) => e.kind === "leg" && !e.ref)).length;
  const sizes = on.map((w) => w.r);
  if (on.length >= 2 && !legs && Math.max(...sizes) < Math.min(...sizes) * 2.2) return "car";
  const feet = lines.flatMap((s) => s.seg).filter((e) => e.kind === "leg" && !e.ref).length;
  if (feet === 4 || (feet >= 3 && feet <= 6 && all.w > all.h * 0.95)) return "animal";
  if (feet) return null;
  // A hull is wide, stands on the ground, and narrows downwards. Something rises from it.
  const hull = lines.filter((s) => dist(s.p[0], s.p.at(-1)!) < length(s) * 0.18).sort((a, b) => box([b]).w - box([a]).w)[0];
  if (hull) {
    const b = box([hull]);
    const wide = (from: number, to: number) => { const xs = hull.p.filter((q) => q[1] >= b.y + b.h * from && q[1] <= b.y + b.h * to).map((q) => q[0]); return xs.length ? Math.max(...xs) - Math.min(...xs) : 0; };
    const above = b.y - all.y;
    if (b.b > all.b - all.h * 0.1 && b.w > b.h * 1.6 && b.w > all.w * 0.7 && above > b.h * 0.6 && wide(0, 0.2) > wide(0.8, 1) * 1.25) return "ship";
  }
  const [long] = lines.toSorted((a, b) => length(b) - length(a));
  if (all.w > all.h * 2.2 && long !== hull && length(long) > all.w * 1.05 && box([long]).w > all.w * 0.75) return "snake";
  return null;
}

/** Prepares the strokes for how they will move. */
export function shapeAs(form: Form | null, ss: RigStroke[]) {
  for (const s of ss) s.wheel = undefined;
  if (form === "car") {
    const strict = wheels(ss), on = strict.length ? strict : wheels(ss, true);
    for (const s of ss) {
      // Hubs, spokes and colour turn with the wheel that they are in.
      s.wheel = on.find((w) => s.p.every((q) => dist(q, [w.x, w.y]) < w.r * 1.25));
      if (s.wheel) s.seg = [];
    }
  }
  // One long body, whatever the rig took its parts for.
  if (form === "snake") for (const s of ss) s.seg = [];
  if (form === "animal") {
    // Diagonal pairs step together.
    const legs = [...new Set(ss.flatMap((s) => s.seg.filter((e) => e.kind === "leg").map((e) => e.ref ?? e)))].sort((a, b) => a.tx - b.tx);
    legs.forEach((l, i) => (l.ph = legs.length === 4 ? [0, Math.PI, Math.PI, 0][i] : (i % 2) * Math.PI));
    for (const s of ss) for (const e of s.seg) if (e.ref) e.ph = e.ref.ph;
  }
}

/** How a limb is held, for the forms that do not step. Null: as everybody else. */
export function holds(h: Hero, kind: "leg" | "arm" | "hair", side: number, ph: number): number | null {
  const { form } = h;
  if (!form || form === "biped" || form === "animal") return null;
  if (kind === "leg") return form === "flyer" ? 0.5 + Math.sin(h.t + ph) * 0.08 : 0;
  if (kind === "arm") {
    if (form === "flyer") return -side * (0.2 + Math.sin(h.t * (h.act === "panic" ? 1.4 : 1)) * 0.65);
    if (form === "car" || form === "ship") return h.act === "dance" ? null : Math.sin(h.t * 0.7 + ph) * 0.08;
  }
  return null;
}

/** Points of a wheel that turns, or of a body that a wave runs through. */
export function bent(h: Hero, s: RigStroke, p: Point[]): Point[] {
  if (s.wheel) {
    const { x, y, r } = s.wheel, a = (h.way ?? 0) / r, c = Math.cos(a), d = Math.sin(a);
    return p.map((q): Point => [x + (q[0] - x) * c - (q[1] - y) * d, y + (q[0] - x) * d + (q[1] - y) * c]);
  }
  if (h.form !== "snake" && h.form !== "fish") return p;
  const high = Math.min(14, h.w * 0.045), k = 6.2832 / (h.w * 0.6);
  // The head, in front, is calmer than the tail.
  return p.map((q): Point => [q[0], q[1] + Math.sin(q[0] * k + h.t * 0.8) * high * (1.1 - q[0] / h.w) - (h.form === "snake" ? high : 0)]);
}

/** Moves the body over the ground, and sets how it is held. The step itself was made in World. */
export function carry(h: Hero, dt: number, view: { H: number; low: boolean }) {
  const { form } = h, s = Math.sin(h.t), tall = h.h * h.k, dance = h.act === "dance", stand = h.act === "stand";
  h.sq = Math.max(0, h.sq);
  if (form === "car") {
    const push = Math.max(-1, Math.min(1, ((h.want ?? 0) - (h.v ?? 0)) / 260));
    h.bob = dance ? Math.abs(s) * tall * 0.1 : stand ? Math.abs(Math.sin(h.t * 9)) * 1.2 : Math.abs(Math.sin((h.way ?? 0) * 0.07)) * 2.4;
    h.tilt = dance ? Math.sin(h.t * 0.5) * 0.12 : -h.face * push * 0.09;
  } else if (form === "ship") {
    h.bob = Math.sin(h.t * 0.42) * tall * 0.035 - tall * 0.05;
    h.tilt = Math.sin(h.t * 0.31 + 1) * (dance ? 0.24 : h.act === "panic" ? 0.2 : 0.075);
  } else if (form === "flyer" || form === "fish") {
    const want = view.low ? 0 : view.H * (form === "fish" ? 0.09 : 0.17);
    h.alt = (h.alt ?? 0) + (want - (h.alt ?? 0)) * Math.min(1, dt * 2);
    h.bob = h.alt + Math.sin(h.t * 0.35) * tall * 0.05 * Math.min(1, h.alt / 30);
    h.tilt = dance ? s * 0.3 : h.face * (stand ? 0 : form === "flyer" ? -0.05 : 0) + Math.sin(h.t * 0.3) * 0.04;
  } else if (form === "snake") {
    h.bob = 0;
    h.tilt = dance ? s * 0.15 : 0;
  } else if (form === "animal") {
    h.bob = stand ? 0 : Math.abs(s) * tall * 0.05;
    h.tilt = stand ? s * 0.01 : Math.sin(h.t * (h.act === "panic" ? 1 : 2)) * (h.act === "panic" ? 0.1 : 0.03);
  }
}
