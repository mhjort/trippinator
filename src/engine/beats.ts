// The moments between walking: the character stops, rests, looks at something, picks it up, or talks with somebody.
// Some it does by itself, so that the story gets a rhythm; the agent asks for others and writes what is said.
import type { Point } from "./geometry.ts";
import type { Act, Hero } from "./hero.ts";
import { calmFor } from "./pace.ts";
import { apart } from "./roam.ts";
import { sides } from "./depth.ts";
import { board, getOff, rideable } from "./ride.ts";
import type { Prop, World } from "./world.ts";

export const DEEDS = ["look", "pick_up", "put_down", "push", "sit", "hug", "talk", "rest", "ride", "get_off"] as const;
export type Deed = (typeof DEEDS)[number];
/** Without a text it is a scribble: one sees that they talk, but not what about. */
export interface Line { who: "character" | "thing"; text: string | null }
export interface Beat {
  how: Deed;
  thing: Prop | null;
  lines: Line[];
  /** It was the character's own idea. */
  auto: boolean;
  phase: "go" | "do";
  since: number;
  before: Act;
  side: number;
  variant: number;
  from?: Point;
}

const LASTS: Record<Deed, number> = { look: 2.4, pick_up: 1.4, put_down: 1.1, push: 2.6, sit: 4.6, hug: 2.4, talk: 0, rest: 3.4, ride: 0.7, get_off: 0 };
const SCRIBBLE = 1.3;
/** Seconds until it meets the same thing again, and between two moments of its own. */
const AGAIN = 50, BREATH = 3.5;
const lasts = (l: Line) => (l.text === null ? SCRIBBLE : Math.max(1.7, 1 + l.text.length * 0.06));
const smooth = (u: number) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

/** Who is saying what, and for how long already. */
export function spoken(w: World): (Line & { n: number; age: number; left: number }) | null {
  const b = w.beat;
  if (b?.how !== "talk" || b.phase !== "do") return null;
  let t = w.T - b.since;
  for (const [n, l] of b.lines.entries()) {
    if (t < lasts(l)) return { ...l, n, age: t, left: lasts(l) - t };
    t -= lasts(l);
  }
  return null;
}

export function begin(w: World, how: Deed, thing: Prop | null, lines: Line[] = [], auto = false) {
  const h = w.hero;
  if (!h || w.away || w.answer || w.leaving || w.origin) return;
  const open = w.problem && !w.problem.solved ? w.problem.prop : null, now = w.beat;
  if (how === "get_off") return getOff(w);
  if (w.rides) {
    // On a boat or a horse one does not sit for a moment. One goes somewhere.
    if (how === "sit" && thing && rideable(thing)) how = "ride";
    if (w.riding && how === "ride" && w.riding.thing === thing) return;
    if (w.riding && (how === "push" || how === "ride" || (how === "sit" && thing) || (how === "pick_up" && thing === w.riding.thing))) getOff(w, true);
  }
  // The words for a talk that has begun already.
  if (how === "talk" && now?.how === "talk" && now.thing === thing) {
    now.lines = lines;
    now.auto = auto;
    if (now.phase === "do") now.since = w.T;
    return;
  }
  if (now) stop(w);
  if (how === "put_down") thing = w.carried?.thing ?? null;
  if (thing && thing === open && how !== "talk" && how !== "hug") how = "look";
  if ((h.roll || thing?.treasure) && how === "ride") how = "look";
  if (h.roll && how !== "talk") how = thing ? "look" : "rest";
  if (!thing && how !== "talk" && how !== "rest" && how !== "sit") return;
  if (how === "talk" && !lines.length) lines = Array.from({ length: thing ? 6 : 2 }, (_, i) => ({ who: thing && i % 2 ? "thing" : "character", text: null }));
  if (how === "pick_up" && w.carried?.thing === thing) return;
  if (how === "pick_up") letGo(w);
  // A dance or a panic is over when it stops for this.
  const before = w.mood?.before ?? h.act;
  w.mood = null;
  w.beat = {
    how, thing, lines, auto, before, phase: thing && !thing.held && !h.roll ? "go" : "do", since: w.T,
    side: thing && thing.x < h.x ? -1 : thing ? 1 : h.face, variant: how === "sit" ? 1 : Math.floor(w.chance() * 3),
  };
}

export function stop(w: World) {
  const b = w.beat, h = w.hero;
  if (!b) return;
  w.beat = null;
  if (b.thing) {
    b.thing.due = w.T + AGAIN;
    // Stopped halfway: it does not stay in the air.
    if (b.thing.held === "air") Object.assign(b.thing, { held: undefined, vy: 1 });
  }
  if (h && !w.mood && !w.answer) h.act = b.before;
  w.breathe = w.T + BREATH;
  w.restAt = w.T + 9 + w.chance() * 7;
}

/** Whatever it carries falls down. */
export function letGo(w: World) {
  const o = w.carried?.thing;
  w.carried = null;
  if (o?.held === "head" && o !== w.answer?.thing) Object.assign(o, { held: undefined, vy: 1, due: w.T + AGAIN });
}

/** What it does when nobody asks it to do anything. */
function ownIdea(w: World, h: Hero) {
  if (!w.acts || h.act !== "walk" || h.air || h.roll || w.T < w.breathe) return;
  if (!w.restAt) w.restAt = w.T + 6 + w.chance() * 5;
  const half = (h.w * h.k) / 2, tall = h.h * h.k;
  for (const o of w.props) {
    if (o.held || o.vy || o.follows || o.treasure || o.tilt || o === w.egg?.prop) continue;
    if (o.body) {
      // The agent has some time to write what they say to each other.
      o.due ??= w.T + (w.agent ? 11 : 3);
      // One such meeting a page is enough, unless the agent wants another.
      if (w.paced && (w.talked || !calmFor(w, 1))) continue;
      if (w.T < o.due || Math.abs(o.x - h.x) > w.W * 0.6) continue;
      const first = !o.met;
      o.met = true;
      w.talked++;
      begin(w, "talk", o, [], true);
      if (first) w.onEvent({ type: "characters_met", thing: o.id, moves_as: o.body.form });
      return;
    }
    const gap = (o.x - h.x) * h.face - o.w / 2 - half;
    // With room all around it, it goes over to what is near.
    if (o.free || o.y < w.G || gap > (w.roams ? 150 : 26) || gap < 0 || apart(w, o) > 110 || w.T < (o.due ?? 0)) continue;
    return begin(w, !w.carried && !w.riding && o.h < tall * 0.5 && o.w < half * 2.2 ? "pick_up" : "look", o, [], true);
  }
  if (w.T > w.restAt) begin(w, "rest", null, [], true);
}

/** Decides what the character does now. Runs before it moves; `hold` puts it into the pose afterwards. */
export function stepBeat(w: World, dt: number) {
  const h = w.hero!, open = !!w.problem && !w.problem.solved, { carried } = w;
  Object.assign(h, { hands: undefined, lean: undefined, sits: undefined });
  if (w.beat && (w.answer || w.leaving || w.mood || (open && w.beat.auto) || (w.beat.thing && !w.props.includes(w.beat.thing)))) stop(w);
  if (carried && (w.answer || w.leaving || carried.thing.held !== "head" || !w.props.includes(carried.thing))) letGo(w);
  if (w.carried) {
    h.hands = "up";
    if (w.T > w.carried.until && !w.beat && !w.mood && !h.air) {
      if (open) letGo(w);
      else begin(w, "put_down", null, [], true);
    }
  }
  if (!w.beat && !open && !w.answer && !w.leaving && !w.mood) ownIdea(w, h);
  const b = w.beat;
  if (!b) return;
  const o = b.thing, t = w.T - b.since, half = (h.w * h.k) / 2;
  const face = () => { if (!h.air && o && !o.held) h.face = o.x >= h.x ? 1 : -1; };
  w.haste = 1;
  w.perch = 0;

  if (b.phase === "go") {
    const far = Math.abs(o!.x - h.x), reach = half + o!.w / 2 + (b.how === "talk" ? 34 : b.how === "hug" ? -4 : 6);
    face();
    h.act = o!.vy ? "stand" : "walk";
    w.haste = b.how === "ride" ? 1.9 : 1.35;
    if ((o!.vy || h.air || far > reach + 6 || apart(w, o!)) && t < 7) return;
    Object.assign(b, { phase: "do", since: w.T, side: o!.x >= h.x ? 1 : -1, from: [o!.x, o!.y] });
    return void (h.act = "stand");
  }

  h.act = "stand";
  const all = LASTS[b.how], u = t / (all || 1), bell = smooth(t * 4) * smooth((all - t) * 4), start = t < dt * 1.5, tall = h.h * h.k;
  if (b.how === "talk") {
    face();
    const now = spoken(w);
    if (!now) return stop(w);
    if (now.who === "character") Object.assign(h, { hands: "talk", lean: h.face * (0.05 + Math.sin(w.T * 9) * 0.035) });
    else if (o && !o.body) o.sq = Math.sin(w.T * 11) * 0.05;
    return;
  }
  if (b.how === "look") {
    face();
    if (start) w.feel(o!.h > tall * 0.8 ? "surprise" : "question");
    h.lean = h.face * bell * (o!.h > tall * 0.8 ? -0.14 : 0.2);
    h.hands = "hips";
  }
  if (b.how === "hug") {
    face();
    if (t > 0.4 && t - dt <= 0.4) w.feel("heart");
    Object.assign(h, { lean: h.face * bell * 0.2, hands: "out" });
    if (t > 0.5) o!.sq = Math.sin(t * 8) * 0.05 * bell;
  }
  if (b.how === "pick_up" || b.how === "put_down") {
    const up = b.how === "pick_up", v = smooth(up ? (t - 0.55) / 0.55 : (t - 0.2) / 0.55);
    if (start && !up) {
      const x = h.x + h.face * (half + o!.w / 2 + 8), edge = o!.w / 2 + 4, [l, r] = sides(w);
      b.from = [Math.max(l + edge, Math.min(r - edge, x)), w.G];
    }
    const [x, y] = b.from!, high = up ? v : 1 - v;
    if (up) face();
    h.lean = h.face * 0.42 * (1 - high) * smooth(up ? t * 3.5 : 9);
    h.hands = high > 0.5 ? "up" : "down";
    Object.assign(o!, { held: "air", vy: 0, x: x + (h.x - x) * high, y: y + (h.y - tall + 6 - y) * high });
    if (u >= 1) {
      Object.assign(o!, up ? { held: "head" } : { held: undefined, x, y: w.G, sq: 0.15 });
      w.carried = up ? { thing: o!, until: w.T + (b.auto ? 6 : 14) } : null;
    }
  }
  if (b.how === "push") {
    // It gives up at the edge of the page.
    const next = h.x + b.side * (half + o!.w / 2 - 4), [l, r] = sides(w), edge = !!w.scene && (next > r - o!.w / 2 - 6 || next < l + o!.w / 2 + 6);
    if (start) w.feel("sweat");
    Object.assign(h, { act: "walk", face: b.side, lean: b.side * 0.24, hands: "out" });
    w.haste = 0.6;
    if (edge) return stop(w);
    Object.assign(o!, { x: next, sq: Math.sin(t * 14) * 0.02 });
  }
  if (b.how === "ride") {
    const v = smooth(u);
    h.x += (o!.x - h.x) * v;
    w.perch = o!.h * 0.4 * v + Math.sin(Math.min(1, u) * Math.PI) * 60;
    if (u >= 1) (stop(w), board(w, o!), (h.act = "walk"));
    return;
  }
  if (b.how === "sit" || b.how === "rest") {
    const on = b.how === "sit" && o && o.h < w.H * 0.4 && !o.body ? o : null;
    if (on) {
      // A hop onto it, and at the end one down on the other side.
      const v = smooth(t / 0.45), left = (all - t) / 0.4;
      h.x += (on.x - h.x) * v;
      w.perch = on.h * v * smooth(left * 3) + Math.sin(Math.min(1, t / 0.45) * Math.PI) * 40;
    }
    if (b.variant === 1) {
      h.sits = smooth(t * 3) * smooth((all - t) * 3);
      if (t > 1.2 && t - dt <= 1.2) w.feel(b.auto ? "sleep" : "music");
    } else if (b.variant === 0) {
      // A look around.
      h.face = u > 0.3 && u < 0.68 ? -b.side : b.side;
      h.hands = "hips";
    } else {
      // A long stretch, and then a look at the sky.
      if (u < 0.5) h.hands = "up";
      h.lean = h.face * -0.1 * bell;
    }
  }
  if (u >= 1) stop(w);
}

/** The pose, on top of how it stands or walks. */
export function hold(h: Hero) {
  if ((h.air && !h.rides) || h.roll) return;
  if (h.lean) h.tilt += h.lean;
  if (h.sits) {
    h.sq = Math.max(h.sq, (h.legs ? 0.04 : 0.16) * h.sits);
    if (h.legs && !(h.form && ["car", "ship", "flyer", "fish", "snake"].includes(h.form))) {
      // Down until the hips are where the feet were; the legs stick out in front.
      const hips = h.ss.flatMap((s) => s.seg.filter((e) => e.kind === "leg" && !e.ref).map((e) => -e.y));
      h.bob = -0.88 * Math.min(h.h * 0.5, Math.max(...hips)) * h.k * h.sits;
    }
  }
}
