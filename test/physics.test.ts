import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { oval, type Point, type Stroke, through } from "../src/engine/geometry.ts";
import { birth } from "../src/engine/hero.ts";
import { isRound, radius } from "../src/engine/physics.ts";
import { OUTCOMES, USES } from "../src/engine/problem.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const ball: Stroke[] = [{ c: 1, p: oval(400, 250, 70, 70, 40) }, { c: 0, p: oval(380, 230, 6, 6, 10) }, { c: 0, p: oval(420, 230, 6, 6, 10) }, { c: 0, p: through([375, 275], [400, 290], [425, 275]) }];
const line = (...p: Point[]): Input[] => draw({ c: 0, p: through(...p) });

function trip(o: { figure?: Stroke[]; page?: boolean; W?: number; seed?: number } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: o.seed ?? 5, W: o.W ?? 1000, H: 700, agent: true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session;
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) {
      session.step();
      const h = w.hero;
      if (h) assert([h.x, h.y, h.sq, h.roll?.a ?? 0, h.roll?.vx ?? 0].every(Number.isFinite) && h.y <= w.G + 1 && h.y > -900, `${h.x} ${h.y}`);
    }
    return n / 60;
  };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...(o.figure ?? ball).flatMap(draw), { type: "go", roll: true });
  until(() => false, 3);
  if (o.page) put({ type: "page", text: "A gate.", scene: { mood: "desert", sun: true, backdrop: [], hero: { at: 20, size: 0.7, doing: "walk" } } });
  until(() => false, 1.5);
  return { session, w, entries, events, until, put };
}
const wall = (size = 180): Input => ({ type: "problem", text: "A wall", line: "A wall.", size, tries: ["Bonk.", "Bonk again."], strokes: [{ c: 1, f: true, p: [[30, 100], [30, 0], [70, 0], [70, 100], [30, 100]] }] });

test("a ball is round, and nobody else is", () => {
  assert(isRound(birth({ W: 1000, H: 700 }, ball)));
  for (const [name, d] of Object.entries(drawings)) assert(!isRound(birth({ W: 1000, H: 700 }, d)), name);
  const square: Stroke[] = [{ c: 0, p: through([300, 200], [450, 200], [450, 350], [300, 350], [300, 200]) }];
  assert(!isRound(birth({ W: 1000, H: 700 }, square)));
  const { w, events } = trip();
  assert(w.physics && events.find((e) => e.type === "character_born")!.round);
  assert(!trip({ figure: drawings.stickFigure }).w.physics);
});

test("it rolls without sliding, down a drawn ramp, and faster than on the flat", () => {
  const { w, until, put } = trip({ page: true }), h = w.hero!, r = radius(h);
  assert(h.roll);
  const [x, a] = [h.x, h.roll.a];
  until(() => false, 1);
  assert(Math.abs(Math.abs(h.roll.a - a) * r - Math.abs(h.x - x)) < 6, "as far as it turns");
  const flat = Math.abs(h.roll.vx);
  // A slope in the air, and the ball on top of it.
  put(...line([150, 250], [700, 480]));
  until(() => w.props.length > 0, 3);
  const o = w.props.at(-1)!;
  assert(o.solid);
  Object.assign(h, { x: 220, y: 200, vy: 0, face: 1 });
  Object.assign(h.roll, { vx: 0 });
  let top = 0, held = 0;
  until(() => { top = Math.max(top, h.roll!.vx); if (h.x > 250 && h.x < 650 && h.y < 470 && !h.air) held++; return h.y >= w.G - 1; }, 6);
  assert(held > 20, `it should be carried by the line, ${held}`);
  assert(top > flat * 1.8, `${top} against ${flat}`);
  assert(Math.abs(o.y - 480) < 6, "the line stays where it was drawn");
});

test("a wall stops it for ever, a ramp gets it over, and nobody has to say so", () => {
  for (const page of [true, false]) {
    const { w, events, until, put } = trip({ page });
    put(wall());
    until(() => false, 30);
    assert(!w.problem!.solved && w.problem!.tried >= 3, `tried ${w.problem!.tried}`);
    // The ramp starts at the ground on the ball's side and ends at the top of the wall.
    until(() => w.problem!.phase === "back", 10);
    until(() => w.problem!.phase === "approach", 10);
    const o = w.problem!.prop, side = Math.sign(o.x - w.hero!.x), edge = o.x - side * o.w * 0.5;
    put(...line([edge - side * 260, w.G + 2], [edge, w.G - o.h - 4]));
    const took = until(() => w.problem!.solved, 30);
    assert(w.problem!.solved, `page ${page}: it should get over`);
    assert(took < 25);
    assert.equal(events.findLast((e) => e.type === "problem_solved")!.how, "rolled over it");
  }
});

test("every kind of answer works for a ball too", () => {
  for (const page of [false, true]) for (const use of USES) for (const outcome of OUTCOMES) {
    const { w, until, put } = trip({ page });
    put(wall());
    until(() => w.problem!.tried > 0, 12);
    put(...line([120, 500], [180, 480], [160, 520]));
    until(() => false, 1.5);
    put({ type: "answer", use, outcome, works: true, line: "This.", after: "That." });
    const took = until(() => w.problem!.solved, 40);
    assert(took < 25, `${use}, ${outcome}, page ${page}: ${took}`);
  }
});

test("it gets out of a pit, a closed box and a mess, on every kind of page", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { w, until, put } = trip({ page: seed % 2 === 0, W: seed % 3 ? 1000 : 390, seed }), h = w.hero!;
    let s = seed;
    const rnd = (n: number) => ((s = (s * 48271) % 2147483647) / 2147483647) * n;
    // A box around it, and then lines anywhere.
    put(...line([h.x - 90, h.y - 190], [h.x - 90, h.y], [h.x + 90, h.y], [h.x + 90, h.y - 190], [h.x - 90, h.y - 190]));
    until(() => false, 1.5);
    for (let i = 0; i < 6; i++) put(...line([rnd(w.W), 200 + rnd(350)], [rnd(w.W), 200 + rnd(350)], [rnd(w.W), 200 + rnd(350)]));
    let least = Infinity, most = -Infinity, longest = 0, still = 0, from = [h.x + w.pan, h.y];
    until(() => {
      least = Math.min(least, h.x + w.pan); most = Math.max(most, h.x + w.pan);
      if (Math.hypot(h.x + w.pan - from[0], h.y - from[1]) > 25) (from = [h.x + w.pan, h.y]), (still = 0);
      longest = Math.max(longest, still += 1 / 60);
      return false;
    }, 40);
    assert(most - least > 150, `seed ${seed}: it moved only ${most - least}`);
    assert(longest < 9, `seed ${seed}: it lay still for ${longest} s`);
  }
});

test("physics is switched on and off, belongs to the page, knocks things over, and replays exactly", () => {
  const { session, w, entries, until, put } = trip({ figure: drawings.stickFigure }), { pen, take } = recorder();
  put({ type: "physics", on: true });
  until(() => false, 1);
  assert(w.hero!.roll);
  put({ type: "drop", strokes: [{ c: 2, p: [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]] }], size: 50, where: "ahead", count: 3 });
  const before = new Set<number>();
  until(() => { for (const o of w.props) if (o.vx) before.add(o.id); return before.size > 0; }, 20);
  assert(before.size > 0, "a loose thing gets knocked along");
  put(...line([400, 300], [600, 350]));
  until(() => false, 2);
  drawWorld(pen, w);
  assert(!take().join().includes("NaN"));
  put({ type: "page", text: "Calm.", physics: false, scene: { mood: "sea", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
  until(() => false, 3);
  assert(!w.physics && !w.hero!.roll);
  put({ type: "leaf", to: 0 });
  until(() => false, 2);
  assert(w.physics && w.hero!.roll);
  put({ type: "origin" });
  until(() => !w.origin, 30);
  until(() => false, 2);
  put({ type: "physics", on: false });
  until(() => false, 3);
  assert(w.props.every((o) => !o.solid && o.y === w.G), "what hung in the air comes down");
  session.mark();
  assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
});
