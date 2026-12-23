import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { BACK, cameraOf, FRONT, pageAt, seenAt, sides, small } from "../src/engine/depth.ts";
import type { Point, Stroke } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { apart } from "../src/engine/roam.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input, WorldEvent } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const square: Stroke[] = [{ c: 1, f: true, p: [[10, 100], [10, 20], [90, 20], [90, 100], [10, 100]] }];
const page = (o: object = {}): Input => ({ type: "page", text: "Elsewhere.", scene: { mood: "forest", sun: true, backdrop: [], hero: { at: 40, size: 1, doing: "walk" } }, deep: true, ...o });
function trip(seed = 5, roams = true) {
  const entries: Entry[] = [], events: WorldEvent[] = [];
  const session = new Session("t", { seed, W: 1000, H: 700, agent: true }, (e) => { entries.push(JSON.parse(JSON.stringify(e))); if (e.kind === "event") events.push(e.event); });
  const run = (seconds: number, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { session.step(); each(); } };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go", lively: true, forms: true, acts: true, company: true, ...(roams && { roams }) });
  run(3);
  return { session, get w() { return session.world; }, entries, events, run, put };
}
const near = (a: Point, b: Point, by: number, what = "") => a.forEach((v, i) => assert(Math.abs(v - b[i]) < by, `${what} ${a} is not ${b}`));

test("the character walks to the back and to the front, gets smaller there, and stays on the page", () => {
  for (const scene of [true, false]) for (const seed of [1, 2, 3]) {
    const t = trip(seed), zs: number[] = [];
    t.put(scene ? page() : { type: "deep", on: true });
    t.run(4);
    let last = t.w.hero!.z ?? 0;
    t.run(50, () => {
      const h = t.w.hero!, [l, r] = sides(t.w), z = h.z ?? 0;
      assert(Number.isFinite(h.x + z) && z >= BACK && z <= FRONT && Math.abs(z - last) < 6, `no jumps: ${last} ${z}`);
      assert(h.x > l && h.x < r);
      const [x] = seenAt(t.w, [h.x, t.w.G]);
      assert(x > 0 && x < 1000, `seen at ${x}`);
      zs.push((last = z));
    });
    assert(Math.max(...zs) - Math.min(...zs) > 220, `it uses the room: ${Math.min(...zs)} to ${Math.max(...zs)}`);
  }
  assert(small(BACK) < 0.65 && small(FRONT) > 1);
});

test("the pen, the eraser and colours hit what one sees, at any depth", () => {
  const t = trip();
  t.put(page());
  for (const z of [BACK, -200, FRONT]) {
    t.run(4);
    t.w.hero!.z = z;
    for (const q of [[100, 200], [900, 600], [500, 400]] as Point[]) near(seenAt(t.w, pageAt(t.w, q)), q, 1e-6);
    const body: Point = [t.w.hero!.x, t.w.hero!.y - 100], n = t.w.figure().length;
    t.put({ type: "down", c: 1, at: body }, { type: "move", p: [[body[0] + 8, body[1] + 8], [body[0] + 16, body[1]]] }, { type: "up" });
    assert.equal(t.w.figure().length, n + 1, `drawn on it at ${z}`);
  }
  t.run(3);
  t.w.hero!.z = -400;
  // A square, drawn while the character is far away: large on the screen, and it stays where and as large as it was drawn.
  const seen: Point[] = [[700, 300], [700, 420], [800, 420], [800, 300], [700, 300]], p = seen.map((q) => pageAt(t.w, q));
  t.put({ type: "down", c: 1, at: p[0] }, { type: "move", p: p.slice(1) }, { type: "up" });
  t.run(0.9);
  const o = t.w.props.at(-1)!, wide = seenAt(t.w, [o.x + o.w / 2, o.y], o.z)[0] - seenAt(t.w, [o.x - o.w / 2, o.y], o.z)[0];
  assert(Math.abs(wide - 105) < 12, `it is ${wide} wide`);
  t.run(3);
  t.w.hero!.z = 40;
  const at = seenAt(t.w, [o.x, t.w.G - o.h / 2], o.z), hit = pageAt(t.w, at);
  t.put({ type: "fill", c: 3, at: hit });
  assert(o.ss.some((s) => s.in === 3 || s.c === 3), "coloured where one sees it");
  const edge = pageAt(t.w, seenAt(t.w, [o.x, o.y - o.h + 3], o.z)), up = pageAt(t.w, seenAt(t.w, [o.x, o.y - o.h - 20], o.z));
  t.put({ type: "rub", p: [up], phase: "start" }, { type: "rub", p: [edge], phase: "move" });
  assert(!t.w.props.includes(o), "erased where one sees it");
});

test("it finds every treasure, also far back, and nothing lands beyond the edge of a page", () => {
  for (const seed of [1, 2, 3, 4]) for (const deep of [true, false]) {
    const t = trip(seed);
    t.put(page({ deep }), { type: "goal", text: "Sausages" }, { type: "drop", strokes: square, size: 40, where: "ahead", count: 3, treasure: true });
    assert(t.w.props.every((o) => o.x > 0 && o.x < 1000));
    t.run(70);
    assert(t.events.some((e) => e.type === "goal_reached"), `seed ${seed}, deep ${deep}: ${t.w.goal!.found} of 3`);
  }
  const t = trip();
  t.put(page(), { type: "drop", strokes: square, size: 40, where: "ahead", depth: "far" }, { type: "drop", strokes: square, size: 40, where: "behind", depth: "near" });
  assert(t.w.props[0].z! < -300 && t.w.props[1].z! > -30);
});

test("it goes around what is large", () => {
  let around = 0, over = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const t = trip(seed);
    t.put(page());
    t.run(3);
    t.put({ type: "drop", strokes: square, size: 200, where: "ahead" });
    const o = t.w.props.at(-1)!;
    let side = Math.sign(o.x - t.w.hero!.x);
    t.run(40, () => {
      const now = Math.sign(o.x - t.w.hero!.x);
      if (now !== side && !t.w.hero!.air) (side = now, apart(t.w, o) || Math.abs((o.z ?? 0) - t.w.hero!.z!) > 20 ? around++ : over++);
    });
  }
  assert(around > 5 && over <= around / 4, `around ${around}, through ${over}`);
});

test("a problem still blocks the way, and can be solved", () => {
  for (const seed of [1, 2, 3]) {
    const t = trip(seed);
    t.put(page());
    t.run(9);
    t.put({ type: "problem", text: "A wall", line: "A wall.", strokes: square, size: 220, tries: ["No."] });
    const o = t.w.problem!.prop, side = Math.sign(o.x - t.w.hero!.x);
    t.run(20, () => assert.equal(Math.sign(o.x - t.w.hero!.x), side, "it must not get past"));
    assert(t.w.problem!.tried > 0, "it tries");
    t.put(...rock(500, 60));
    t.run(1.5);
    const thing = t.w.props.at(-1)!;
    thing.z = o.z! < -200 ? 40 : -400; // the answer lies somewhere else
    t.put({ type: "answer", thing: thing.id, use: "throw", outcome: "falls", works: true, line: "So.", after: "Done." });
    t.run(16);
    assert(t.events.some((e) => e.type === "problem_solved"), `seed ${seed}`);
  }
});

test("for a talk and for a door it comes to the same depth", () => {
  const t = trip();
  t.put(page());
  t.run(3);
  t.put({ type: "drop", strokes: square, size: 120, where: "ahead", depth: "far" });
  const o = t.w.props.at(-1)!;
  t.run(1);
  t.put({ type: "interact", how: "talk", thing: o.id, lines: [{ who: "character", text: "Hello." }, { who: "thing", text: "Yes." }] });
  let met = false;
  t.run(8, () => { if (t.w.beat?.thing === o && t.w.beat.phase === "do") (met = true, assert.equal(apart(t.w, o), 0)); });
  assert(met);
  const before = t.w.pages.length;
  t.put(page({ way: "door", thing: o.id }));
  t.run(8);
  assert.equal(t.w.pages.length, before + 1);
});

test("made flat, everybody is back on the line and on the page; with a ball, too; and all of it replays exactly", () => {
  const t = trip(), { pen, take } = recorder();
  t.put(...rock(620, 70));
  t.run(1.5);
  t.put({ type: "deep", on: true });
  t.run(8);
  assert(t.w.props.every((o) => o.z !== undefined));
  t.put(page());
  t.run(9);
  t.put(...rock(300, 60), { type: "drop", strokes: square, size: 90, where: "ahead", moves_as: "animal", form: "animal" } as Input, { type: "talk", text: "a hat, please" });
  t.run(6, () => { if (t.session.tick % 20) return; drawWorld(pen, t.w); assert(!/NaN|undefined/.test(take().join())); });
  t.put({ type: "deep", on: false });
  t.run(2);
  assert.deepEqual(seenAt(t.w, [300, 300]), [300, 300]);
  assert(t.w.hero!.x > 0 && t.w.hero!.x < 1000 && t.w.props.every((o) => o.x > -60 && o.x < 1060));
  t.put({ type: "deep", on: true });
  t.run(4);
  t.put({ type: "physics", on: true });
  t.run(4);
  assert(Math.abs(t.w.hero!.z ?? 0) < 1);
  t.session.mark();
  const { session } = fingerprint(t.entries), w = session.world;
  assert.deepEqual([w.hero!.x, w.hero!.z, w.props.map((o) => [o.x, o.z])], [t.w.hero!.x, t.w.hero!.z, t.w.props.map((o) => [o.x, o.z])]);
});

test("stories from before stay in one plane", () => {
  const t = trip(5, false);
  t.put(page());
  t.run(20);
  assert.equal(t.w.hero!.z, undefined);
  assert.equal(cameraOf(t.w).pivot[0], t.w.hero!.x - 500);
});
