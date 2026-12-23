// The game that plays itself. Something is in the way; the character tries and fails by itself, until the person
// draws or says an answer. The agent decides what the answer is and does. Everything that moves happens here, at once.
import { board } from "./ride.ts";
import { type Hero } from "./hero.ts";
import { sides } from "./depth.ts";
import { hop } from "./physics.ts";
import { apart } from "./roam.ts";
import type { Point } from "./geometry.ts";
import type { Prop, World } from "./world.ts";

/** How the character uses an answer. The last one needs no thing. */
export const USES = ["give", "throw", "climb", "ride", "wear", "talk"] as const;
/** What it does to the problem. */
export const OUTCOMES = ["falls", "flees", "shrinks", "opens", "sleeps", "joins", "eats", "nothing"] as const;
export type Use = (typeof USES)[number];
export type Outcome = (typeof OUTCOMES)[number];

export interface Problem {
  /** What it is about, in a few words. */
  text: string;
  /** Lines for the attempts. */
  tries: string[];
  prop: Prop;
  tried: number;
  phase: "approach" | "try" | "back";
  until: number;
  solved: boolean;
  /** On which side of the character it was at first. */
  side?: number;
}
export interface Answer {
  thing: Prop | null;
  use: Use;
  outcome: Outcome;
  works: boolean;
  /** Said when it has happened. */
  after: string;
  phase: "fetch" | "carry" | "act" | "react" | "pass";
  since: number;
  from?: Point;
  leapt?: boolean;
  ahead?: number;
}

/** Decides what the character does next. Runs before it moves. */
export function stepProblem(w: World, dt: number) {
  const { problem: p, answer: a, hero } = w, h = hero!, rolls = !!h.roll && !a;
  w.haste = 1;
  w.perch = 0;
  if (!p || p.solved || w.busy) return;
  const o = p.prop, now = o.x >= h.x ? 1 : -1;
  if (rolls) p.side ??= now;
  // On top of it, a ball still wants to get to the other side.
  const side = rolls ? p.side! : now, half = (h.w * h.k) / 2;
  const gap = (o.x - h.x) * side - (o.w * (o.k ?? 1)) / 2 - half;
  if (rolls) {
    // A ball that gets to the other side, over whatever the person drew, has solved it without anybody's word.
    if ((o.x - h.x) * side < -(o.w / 2 + half * 0.5)) {
      p.solved = true;
      o.free = true;
      if (o.from) o.from.problem = undefined;
      w.cheer();
      return w.onEvent({ type: "problem_solved", text: p.text, how: "rolled over it" });
    }
  }
  if (a) return stepAnswer(w, h, p, a, dt, side, gap, half);

  if (p.phase === "approach") {
    if (h.roll) w.haste = 3.4; // a run-up
    if (h.air) return;
    h.act = "walk";
    h.face = side;
    if (gap > 16 || apart(w, o) || o.vy || (h.roll && h.y < o.y - o.h * 0.5)) return;
    p.phase = "try";
    p.until = w.T + 1.8;
    // It never fails twice in the same way.
    const way = p.tried++ % 4;
    if (way === 0) {
      w.leap(h, h.roll ? hop(w, 48) : 380, -150);
      o.sq = 0.16;
      w.feel("surprise");
    } else if (way === 1) {
      w.leap(h, h.roll ? hop(w, 120) : 600, 0);
      w.feel("sweat");
    } else if (way === 2) {
      h.act = "stand";
      w.feel("question");
    } else {
      h.act = "panic";
      o.sq = 0.1;
      w.feel("anger");
    }
    if (p.tries.length) w.remark(p.tries[(p.tried - 1) % p.tries.length], p.text);
    if (p.tried === 1) w.onEvent({ type: "problem_tried", text: p.text });
  } else if (p.phase === "try") {
    if (gap < 0 && !h.air && !h.roll) h.x += gap * side; // it does not get through
    if (w.T < p.until || h.air) return;
    p.phase = "back";
    p.until = w.T + 1.6 + Math.min(p.tried, 4) * 0.9 + (h.roll ? 1 : 0);
    h.act = "walk";
    h.face = -side;
  } else if (w.T > p.until) p.phase = "approach";
}

function stepAnswer(w: World, h: Hero, p: Problem, a: Answer, dt: number, side: number, gap: number, half: number) {
  const o = p.prop, { thing } = a, t = w.T - a.since;
  /** The problem gives in, or does not. */
  const react = () => {
    o.sq = 0.2;
    next("react");
    w.speak(a.after);
  };
  const next = (phase: Answer["phase"]) => {
    a.phase = phase;
    a.since = w.T;
  };
  const walk = (to: number, haste = 1.9) => {
    if (!h.air) h.face = to;
    h.act = "walk";
    w.haste = haste;
  };

  if (a.phase === "fetch") {
    if (!thing) return next("carry");
    if (thing.vy) return void (h.act = "stand");
    const to = thing.x >= h.x ? 1 : -1, far = Math.abs(thing.x - h.x);
    if (far < half + 12 && !apart(w, thing)) {
      // It rides up to the problem, and stays on it afterwards.
      if (w.rides && a.use === "ride") return board(w, thing), next("carry");
      Object.assign(thing, { held: "head", free: true });
      return next("carry");
    }
    // What lies behind the problem, or too far away, comes by itself.
    if ((to === side && far > (o.x - h.x) * side) || t > 5) {
      h.act = "stand";
      h.face = to;
      thing.x += -to * Math.min(far, 420 * dt);
      if (w.roams) thing.z = (thing.z ?? 0) + ((h.z ?? 0) - (thing.z ?? 0)) * Math.min(1, dt * 5);
      thing.y = w.G - Math.abs(Math.sin(t * 9)) * 26;
    } else walk(to);
    return;
  }

  if (a.phase === "carry") {
    walk(side);
    if (gap < 18 || t > 9) {
      if (thing) a.from = [thing.x, thing.y];
      next("act");
    }
    return;
  }

  if (a.phase === "act") {
    h.act = "stand";
    // What was said first is read first.
    if (w.paced && w.T - w.pace.line < 2.8) return void (a.since = w.T);
    if (!thing) {
      if (t < dt * 1.5) w.feel("music");
      if (t > 1.5) react();
    } else if (a.use === "climb") {
      Object.assign(thing, { held: undefined, x: o.x - side * (o.w / 2 + thing.w * 0.3), y: w.G, sq: 0.2 });
      react();
    } else if (a.use === "ride") {
      thing.held = "feet";
      react();
    } else if (a.use === "wear") {
      if (t > 0.8) react();
    } else {
      // Through the air to the problem.
      const u = Math.min(1, t / 0.7), [x, y] = a.from ?? [h.x, h.y];
      Object.assign(thing, { held: "air", x: x + (o.x - x) * u, y: y + (o.y - o.h * 0.3 - y) * u - Math.sin(u * Math.PI) * 90 });
      if (u === 1) react();
    }
    return;
  }

  if (a.phase === "react") {
    if (a.use === "ride") w.perch = h.roll ? 0 : (thing?.h ?? 0);
    h.act = "stand";
    const u = Math.min(1, t / 1.1);
    if (a.outcome === "falls") o.tilt = side * u * u * 1.5;
    if (a.outcome === "flees") o.x += side * 620 * u * dt;
    if (a.outcome === "shrinks") o.k = 1 - 0.75 * u;
    if (a.outcome === "opens") o.kx = 1 - 0.86 * u;
    if (a.outcome === "sleeps") o.ky = 1 - 0.4 * u;
    if (a.outcome === "eats") {
      o.k = 1 + 0.2 * Math.sin(u * Math.PI);
      if (thing) thing.k = 1 - u;
    }
    if (a.outcome === "joins" || a.outcome === "nothing") o.tilt = Math.sin(t * 28) * 0.06 * (1 - u);
    if (u < 1) return;
    if (a.outcome === "eats" && thing) w.props = w.props.filter((q) => q !== thing);
    if (a.works) {
      o.free = true;
      return next("pass");
    }
    if (thing) Object.assign(thing, { held: undefined, vy: thing.y < w.G ? 1 : 0 });
    // Half an answer: the problem gets up again, a little changed.
    Object.assign(o, { tilt: undefined, kx: undefined, ky: undefined });
    w.answer = null;
    p.phase = "back";
    p.until = w.T + 2;
    h.act = "walk";
    h.face = -side;
    w.onEvent({ type: "answer_failed", text: p.text, thing: thing?.id });
    return;
  }

  // Past the problem, and a small dance.
  if (a.use === "ride") w.perch = h.roll ? 0 : (thing?.h ?? 0);
  const ahead = (a.ahead ??= side); // `side` turns around on the way
  walk(ahead, a.use === "ride" ? 3.2 : 2.2);
  const left = (o.x - h.x) * ahead, standing = ["nothing", "sleeps", "joins", "eats"].includes(a.outcome) || a.use === "climb";
  if (standing && !a.leapt && !h.air && a.use !== "ride" && left > 0) {
    const v = Math.sqrt(2 * w.gravity * (o.h * (o.ky ?? 1) + 45));
    w.leap(h, v, (o.w + half * 2 + 70) / ((2 * v) / w.gravity));
    a.leapt = true;
  }
  const [l, r] = sides(w), atEdge = ahead > 0 ? h.x > r - half - 16 : h.x < l + half + 16;
  if ((h.air || (left > -(o.w / 2 + half) && a.outcome !== "flees" && !atEdge)) && t < 4) return;
  if (t < 0.9) return;
  if (thing && a.use !== "wear" && w.riding?.thing !== thing) Object.assign(thing, { held: undefined, vy: thing.y < w.G ? 1 : 0 });
  if (a.outcome === "flees") w.props = w.props.filter((q) => q !== o);
  if (a.outcome === "joins") Object.assign(o, { follows: true, tilt: undefined });
  p.solved = true;
  if (o.from) o.from.problem = undefined; // it is not one any more when the origin is replayed
  w.answer = null;
  w.cheer();
  w.onEvent({ type: "problem_solved", text: p.text, how: a.use, ...(thing && { thing: thing.id }) });
}
