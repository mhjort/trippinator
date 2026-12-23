import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { beyond, cameraOf, pageAt, POP, popped, seenAt, sheets } from "../src/engine/depth.ts";
import { summary } from "../src/engine/picture.ts";
import type { Point, Stroke } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import { STYLES } from "../src/engine/styles.ts";
import type { Input } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const backdrop: Stroke[] = [
  { c: 2, f: true, p: [[0, 0], [100, 0], [100, 50], [0, 50], [0, 0]] },
  { c: 5, f: true, p: [[60, 56], [60, 30], [80, 30], [80, 56], [60, 56]] }, { c: 0, p: [[60, 56], [60, 30], [80, 30], [80, 56]] },
  { c: 1, f: true, p: [[10, 56], [20, 40], [30, 56], [10, 56]] }, { c: 0, p: [[40, 60], [50, 62]] },
];
const page = (o: object = {}): Input => ({ type: "page", text: "Elsewhere.", scene: { mood: "forest", sun: true, backdrop, hero: { at: 40, size: 1, doing: "walk" } }, ...o });
function trip(calm = false) {
  const entries: Entry[] = [];
  const session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true, calm }, (e) => entries.push(JSON.parse(JSON.stringify(e))));
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go", lively: true, forms: true });
  run(3);
  return { session, get w() { return session.world; }, entries, run, put };
}

test("the camera and the pointer agree, and straight on nothing has moved", () => {
  const t = trip(), spots: Point[] = [[0, 0], [1000, 700], [330, 512], [900, 80]];
  assert.deepEqual(spots.map((q) => pageAt(t.w, q)), spots);
  const flat = cameraOf(t.w);
  for (const q of spots) for (const z of [0, -700, 150]) flat.project(q, z).forEach((v, i) => assert(Math.abs(v - q[i]) < 1e-6));
  t.put({ type: "deep", on: true });
  for (let i = 0; i < 40; i++) {
    t.run(0.2);
    for (const q of spots) pageAt(t.w, seenAt(t.w, q)).forEach((v, k) => assert(Math.abs(v - q[k]) < 1e-6));
    // The character stays where it is, whatever the camera does.
    const foot: Point = [t.w.hero!.x, t.w.G];
    seenAt(t.w, foot).forEach((v, k) => assert(Math.abs(v - foot[k]) < 1e-6));
  }
});

test("a page pops up, belongs to its page, goes flat again, and replays exactly", () => {
  const t = trip();
  t.put({ type: "deep", on: true });
  t.run(POP / 2);
  assert(popped(t.w) > 0.2 && popped(t.w) < 0.8);
  t.run(3);
  assert.equal(popped(t.w), 1);
  assert.equal(summary(t.w).popped_up, true);
  t.put(...rock(600, 60));
  t.run(1.5);
  t.put(page());
  t.run(2);
  assert.equal(popped(t.w), 0, "the next page is flat");
  t.put(page({ deep: true }));
  t.run(1);
  assert.equal(popped(t.w), 0, "first the page is turned");
  t.run(4);
  assert.equal(popped(t.w), 1);
  t.put({ type: "leaf", to: 0 });
  t.run(2);
  assert.equal(popped(t.w), 1);
  t.put({ type: "deep", on: false });
  t.run(1);
  assert.equal(popped(t.w), 0);
  t.session.mark();
  const { hash, session } = fingerprint(t.entries);
  assert.equal(fingerprint(t.entries).hash, hash);
  assert.deepEqual([session.world.hero!.x, session.world.pop], [t.w.hero!.x, t.w.pop]);
});

test("the story is the same, whether the page has popped up or not", () => {
  const [a, b] = [trip(), trip()];
  b.put({ type: "deep", on: true });
  for (const t of [a, b]) { t.run(1); t.put(...rock(620, 70)); t.run(12); }
  assert.deepEqual([b.w.hero!.x, b.w.hero!.y, b.w.pan], [a.w.hero!.x, a.w.hero!.y, a.w.pan]);
});

test("undo takes the pop-up back", () => {
  const t = trip(), mark = t.session.mark();
  t.put({ type: "deep", on: true });
  t.run(3);
  t.session.goTo(mark, () => ({ back: true, what: "the pop-up", things: [], page: 1, problem: null }));
  assert.deepEqual([t.w.deep, popped(t.w)], [false, 0]);
});

test("without real bodies it is a paper theatre, in every style, also in the middle of a turn", () => {
  const t = trip(), { pen, take } = recorder();
  t.put({ type: "deep", on: true }, ...rock(600, 60));
  for (const p of [null, page({ deep: true }), page({ deep: true, way: "zoom_out" })]) {
    if (p) t.put(p);
    t.run(0.5);
    drawWorld(pen, t.w);
    t.run(4);
    for (const style of STYLES) {
      t.put({ type: "style", style });
      t.run(0.3);
      drawWorld(pen, t.w);
      const calls = take().join();
      assert(calls.includes("transform ") && !/NaN|undefined/.test(calls), style);
    }
  }
});

test("with reduced motion it is there at once, and the camera stands still", () => {
  const t = trip(true);
  t.put({ type: "deep", on: true });
  assert.equal(popped(t.w), 1);
  const { yaw, pitch } = cameraOf(t.w);
  t.run(5);
  assert.deepEqual([cameraOf(t.w).yaw, cameraOf(t.w).pitch], [yaw, pitch]);
});

test("outlines stay with their shapes, far things are behind near ones, and edges go on", () => {
  const all = sheets(backdrop);
  assert.deepEqual(all.map((s) => s.ss.map((e) => e.n)), [[0], [1, 2], [3]]); // the last one is below the ground
  assert(all.every((s, i) => !i || s.z > all[i - 1].z));
  assert(sheets(Array.from({ length: 40 }, (_, i) => ({ c: 0, p: [[i * 2, 20], [i * 2 + 1, 50]] as Point[] }))).length <= 6);
  assert.deepEqual(beyond([[50, 30], [100, 30]]), [[50, 30], [100, 30], [140, 30]]);
  assert.deepEqual(beyond([[50, 30], [60, 30]]), [[50, 30], [60, 30]]);
});
