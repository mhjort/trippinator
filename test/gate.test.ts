import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { oval, type Point, type Stroke } from "../src/engine/geometry.ts";
import { between, WAYS } from "../src/engine/gate.ts";
import { drawPicture } from "../src/engine/picture.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const ball: Stroke[] = [{ c: 1, p: oval(400, 250, 70, 70, 40) }];
function trip(o: { W?: number; calm?: boolean; figure?: Stroke[]; page?: boolean } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: o.W ?? 1000, H: 700, agent: true, calm: o.calm }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session, { pen, take } = recorder();
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) {
      session.step();
      if (w.turn && n % 5 === 0) {
        drawWorld(pen, w);
        assert(!/NaN|Infinity|undefined/.test(take().join()));
      }
    }
    return n / 60;
  };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...(o.figure ?? drawings.stickFigure).flatMap(draw), { type: "go", roll: true });
  until(() => false, 3);
  if (o.page) put(page({}));
  until(() => false, 2);
  put(...rock(o.W ? 60 : 650, 90));
  until(() => w.props.length > 0, 3);
  until(() => false, 1);
  return { session, w, entries, events, until, put };
}
const page = (more: Partial<Extract<Input, { type: "page" }>>): Input => ({
  type: "page", text: "Inside.", scene: { mood: "cave", sun: false, backdrop: [{ c: 2, f: true, p: [[10, 50], [30, 20], [50, 50], [10, 50]] }], hero: { at: 30, size: 0.6, doing: "walk" } }, ...more,
});

test("it walks to the door, goes in, and the same door is on the other side", () => {
  for (const o of [{}, { page: true }, { W: 390 }, { figure: ball }, { figure: ball, page: true }]) {
    const { w, events, until, put } = trip(o), door = w.props.at(-1)!, n = w.pages.length;
    put(page({ way: "door", thing: door.id }));
    assert.equal(w.pages.length, n, "the page waits");
    let nearest = Infinity;
    const took = until(() => { if (w.pages.length === n) nearest = Math.min(nearest, Math.abs(w.hero!.x - door.x)); return w.pages.length > n; }, 12);
    assert(took > 0.4 && took < 8, `${JSON.stringify(o).slice(0, 40)}: ${took}`);
    assert(nearest < 30, `it should be at the door, ${nearest}`);
    assert.equal(w.caption.title, "Inside.");
    assert.equal(w.pages[n].link?.way, "door");
    assert.equal(w.props.length, 1);
    assert(Math.abs(w.props[0].x - w.hero!.x) < 40);
    until(() => false, 3);
    assert(!w.turn && !w.leaving);
    assert(events.some((e) => e.type === "page_turned"));
    // Back out: it has its old size again.
    put({ type: "leaf", to: n - 1 });
    until(() => false, 3);
    assert(Math.abs(w.hero!.k - w.hero!.goal) < 0.05);
  }
});

test("a door that disappears, a person who leafs on, and reduced motion: nothing gets stuck", () => {
  const gone = trip({ page: true });
  gone.put(page({ way: "door", thing: gone.w.props[0].id }));
  gone.w.props = [];
  gone.until(() => gone.w.at === 2, 2);
  assert.equal(gone.w.pages[2].link, undefined, "then it is a plain turn");

  const leafed = trip({ page: true });
  leafed.put(page({ way: "door", thing: leafed.w.props[0].id }));
  leafed.until(() => false, 0.2);
  leafed.put({ type: "leaf", to: 0 });
  leafed.until(() => false, 5);
  assert.deepEqual([leafed.w.at, leafed.w.pages.length, leafed.w.leaving], [0, 2, null]);

  const calm = trip({ calm: true });
  calm.put(page({ way: "door", thing: calm.w.props[0].id }));
  assert.deepEqual([calm.w.at, calm.w.turn], [1, null]);

  const unknown = trip();
  unknown.put(page({ way: "door", thing: 999 }));
  assert.equal(unknown.w.at, 1);

  const origin = trip();
  origin.put(page({ way: "door", thing: origin.w.props[0].id }));
  origin.put({ type: "origin" });
  origin.until(() => origin.w.at === 1, 40);
  assert.equal(origin.w.at, 1, "the page comes after the origin");
});

test("the magnifying glass knows what it is over, follows it, and shows it", () => {
  const { w, events, until, put } = trip({ page: true }), h = w.hero!, circle = (x: number, y: number, r: number): Point[] => oval(x, y, r, r, 20);
  put({ type: "peek", p: circle(h.x, h.y - h.h * h.k * 0.8, 40) });
  assert.deepEqual(events.at(-1), { type: "human_looked_closer", what: "the character" });
  const before = h.x;
  until(() => false, 1);
  assert(h.x !== before && w.lens!.on === "hero");
  const { pen, take } = recorder();
  drawPicture(pen, w, "closer");
  drawWorld(pen, w);
  assert(!/NaN|undefined/.test(take().join()));
  const o = w.props[0];
  put({ type: "peek", p: [[o.x, o.y - 10]] });
  assert.deepEqual(events.at(-1), { type: "human_looked_closer", what: "a thing", thing: o.id });
  put({ type: "peek", p: circle(500, 60, 30) });
  assert.equal(events.at(-1)!.what, "the sky");
  until(() => false, 31);
  assert.equal(w.lens, null, "it does not stay for ever");
});

test("zooming in and out: each way back is the same way the other way round, and all of it replays", () => {
  const { session, w, entries, until, put } = trip();
  put({ type: "peek", p: oval(700, 200, 50, 50, 20) });
  put(page({ way: "zoom_in" }));
  assert.deepEqual([w.at, w.lens, w.pages[1].link!.page], [1, null, 0]);
  assert(Math.abs(w.pages[1].link!.at[0] - 700) < 1 && Math.abs(w.pages[1].link!.r - 50) < 2);
  until(() => false, 2);
  put(page({ way: "zoom_out", spot: { at: [70, 30], size: 14 } }));
  until(() => false, 2);
  put(page({ way: "door", thing: 1 }), page({}));
  until(() => false, 9);
  const inwards = (a: number, b: number) => between(w.pages, a, b)?.inwards;
  assert.deepEqual([inwards(0, 1), inwards(1, 0), inwards(1, 2), inwards(2, 1), inwards(2, 3)], [true, false, false, true, undefined]);
  for (const to of [2, 1, 0, 1, 2]) {
    put({ type: "leaf", to });
    until(() => false, 1.5);
  }
  session.mark();
  assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
  assert.deepEqual([...WAYS], ["turn", "door", "zoom_in", "zoom_out"]);
});

test("going through a door solves the problem, whatever stands in between", () => {
  const guard = (size: number): Input => ({ type: "problem", text: "The guard", line: "A guard.", size, tries: ["No.", "Still no."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] });
  for (const o of [{}, { page: true }, { W: 390, page: true }, { figure: ball, page: true }, { figure: ball }, { calm: true }]) for (const size of [120, 300]) {
    const { w, events, until, put } = trip(o), n = w.at;
    put(guard(size));
    until(() => w.problem!.tried > 0, 12);
    const { problem } = w, name = `${Object.keys(o)} ${size}`;
    // The door is on the other side of the guard.
    const door = w.props[0];
    door.x = problem!.prop.x + Math.sign(problem!.prop.x - w.hero!.x) * 90;
    put(page({ way: "door", thing: door.id }));
    assert(until(() => w.at === n + 1, 12) < 8, name);
    assert(problem!.solved && w.problem === null, name);
    const solved = events.filter((e) => e.type === "problem_solved");
    assert.deepEqual(solved, [{ type: "problem_solved", text: "The guard", how: "door", thing: door.id }]);
    until(() => false, 2);
    put({ type: "leaf", to: n });
    until(() => false, 6);
    assert(w.problem!.solved && events.filter((e) => e.type === "problem_solved").length === 1, "it stays solved");
  }
  // Leafing away on the way to the door leaves the problem where it is.
  const { w, until, put } = trip({ page: true });
  put(guard(200));
  until(() => w.problem!.tried > 0, 12);
  put(page({ way: "door", thing: w.props[0].id }));
  until(() => false, 0.2);
  put({ type: "leaf", to: 0 }, { type: "leaf", to: 1 });
  assert.equal(w.problem!.solved, false);
  const { tried } = w.problem!;
  until(() => w.problem!.tried > tried, 15);
  assert(w.problem!.tried > tried, "and it goes on trying");
});
