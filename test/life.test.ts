import assert from "node:assert/strict";
import { test } from "node:test";
import { type Form, FORMS } from "../src/engine/form.ts";
import { oval, type Point, sharp, type Stroke, through } from "../src/engine/geometry.ts";
import { guessLife, linesOf } from "../src/engine/life.ts";
import { OUTCOMES, USES } from "../src/engine/problem.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const l = (...p: Point[]): Stroke => ({ c: 0, p: through(...sharp(p)) }), o = (x: number, y: number, a: number, b = a): Stroke => ({ c: 0, p: oval(x, y, a, b, 30) });
const car = [l([700, 380], [700, 340], [740, 335], [760, 305], [820, 305], [840, 335], [870, 345], [870, 380], [700, 380]), o(735, 382, 18), o(835, 382, 18)];
const ship = [l([680, 330], [860, 330], [830, 375], [710, 375], [680, 330]), l([770, 330], [770, 230]), l([775, 235], [830, 310], [775, 310], [775, 235])];
const dog = [o(760, 320, 60, 28), o(830, 290, 20, 18), l([720, 340], [718, 385]), l([740, 345], [741, 386]), l([785, 345], [784, 385]), l([805, 338], [808, 386])];
const snake = [{ c: 0, p: through([650, 400], [690, 382], [730, 400], [770, 382], [810, 400], [850, 384]) }, o(852, 380, 3)];
const bird = [o(760, 320, 40, 24), o(808, 296, 16), l([755, 312], [720, 260], [700, 280])];
const things: Record<string, Stroke[]> = {
  table: [l([680, 320], [860, 320], [860, 334], [680, 334], [680, 320]), l([690, 334], [690, 400]), l([720, 334], [720, 400]), l([820, 334], [820, 400]), l([850, 334], [850, 400])],
  glasses: [o(700, 380, 25), o(780, 380, 25), l([725, 380], [755, 380])],
  ladder: [l([700, 300], [700, 400]), l([740, 300], [740, 400]), l([700, 330], [740, 330]), l([700, 365], [740, 365])],
  door: [l([700, 400], [700, 300], [760, 300], [760, 400], [700, 400]), o(750, 350, 4)],
  rope: [snake[0]], cup: [l([700, 340], [760, 340], [750, 400], [710, 400], [700, 340])], ball: [o(700, 380, 30)],
  flower: [o(700, 300, 20), l([700, 320], [700, 400]), l([700, 360], [725, 345])], house: [l([700, 400], [700, 330], [800, 330], [800, 400], [700, 400]), l([690, 330], [750, 280], [810, 330], [690, 330]), l([740, 400], [740, 360], [765, 360], [765, 400])],
};

function trip(opts: { W?: number; page?: boolean; lively?: boolean; company?: boolean } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: opts.W ?? 1000, H: 700, agent: true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session;
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) session.step();
    return n / 60;
  };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  const add = (ss: Stroke[]) => { put(...ss.flatMap(draw), { type: "done" }); return w.props.at(-1)!; };
  put(...drawings.stickFigure.flatMap(draw), { type: "go", roll: true, forms: true, lively: opts.lively ?? true, company: opts.company ?? true });
  until(() => false, 3);
  if (opts.page) put({ type: "page", text: "A place.", scene: { mood: "sea", sun: true, backdrop: [], hero: { at: 25, size: 0.7, doing: "walk" } } });
  until(() => false, 1.5);
  return { session, w, entries, events, until, put, add };
}

test("only what surely moves comes alive by itself", () => {
  for (const [form, ss] of Object.entries({ car, ship, animal: dog, snake, biped: drawings.stickFigure })) assert.equal(guessLife(ss), form);
  for (const [name, ss] of Object.entries(things)) assert.equal(guessLife(ss), null, name);
  const { add, events } = trip();
  assert.equal(add(car).body!.form, "car");
  assert.equal(events.at(-1)!.moves_as, "car");
  assert.equal(add(things.table).body, undefined);
  assert.equal(trip({ lively: false }).add(car).body, undefined, "old logs replay as they were");
});

test("a car drives about on turning wheels and stays in sight, on the road, on a page and on a phone", () => {
  for (const [W, page] of [[1000, false], [1000, true], [390, true], [390, false]] as const) {
    const { w, until, add } = trip({ W, page }), c = add(car), xs: number[] = [];
    until(() => false, 4);
    const way = c.body!.way!;
    let faces = 0, face = c.body!.face;
    until(() => { xs.push(c.x); if (c.body!.face !== face) (faces++, face = c.body!.face); return false; }, 40);
    const name = `${W} ${page}`;
    assert(Math.min(...xs) > c.w * 0.4 && Math.max(...xs) < W - c.w * 0.4, `${name}: ${Math.min(...xs)} to ${Math.max(...xs)}`);
    assert(c.body!.way! - way > 200, `${name} drives ${c.body!.way! - way}`);
    assert(faces < 30, `${name} turns ${faces} times`);
    assert.equal(c.y, w.G);
  }
});

test("needed for a problem, it comes along; ridden, its wheels turn; afterwards it drives on", () => {
  const { w, until, put, add } = trip();
  put({ type: "problem", text: "The guard", line: "A guard.", size: 200, tries: ["No."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] });
  until(() => false, 3);
  const c = add(car);
  until(() => false, 3);
  put({ type: "answer", thing: c.id, use: "ride", outcome: "falls", works: true, line: "This.", after: "That." });
  assert(until(() => c.held === "feet" && w.answer?.phase === "pass", 25) < 25);
  const way = c.body!.way!;
  until(() => false, 0.7);
  assert(c.body!.way! - way > 60, `${c.body!.way! - way}`);
  assert.equal(c.body!.face, w.hero!.face);
  assert(until(() => w.problem!.solved, 20) < 20);
  until(() => false, 3);
  assert(!c.held && c.y === w.G && c.body);
  const after = c.body!.way!;
  until(() => false, 12);
  assert(c.body!.way! > after + 100);
});

test("the agent wakes a bird, which flies, can be rubbed out in the air, and is a door as well", () => {
  const { w, until, put, add } = trip({ page: true }), b = add(bird);
  assert.equal(b.body, undefined);
  put({ type: "enliven", thing: b.id, form: "flyer" });
  until(() => false, 6);
  assert(b.y < w.G - 80);
  const [x, y] = linesOf(b, w.T)(0)[4];
  until(() => false, 0);
  const at: Point = [b.x + x, b.y + y];
  put({ type: "rub", p: [at], phase: "start" }, { type: "rub", p: [[at[0] + 1, at[1]]], phase: "move" });
  assert(!w.props.includes(b));
  const other = add(bird);
  put({ type: "enliven", thing: other.id, form: "flyer" });
  until(() => false, 5);
  put({ type: "page", text: "In.", way: "door", thing: other.id, scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
  assert(until(() => w.at === 2, 10) < 8);
  const again = add(bird);
  put({ type: "enliven", thing: again.id, form: "flyer" });
  until(() => false, 4);
  put({ type: "enliven", thing: again.id, form: null });
  until(() => false, 3);
  assert(!again.body && again.y === w.G, "it lands when it is only a thing again");
});

test("every form lives through every answer, colour, physics and size of page, and is drawn", () => {
  const { pen, take } = recorder();
  FORMS.forEach((form: Form, n) => {
    const { w, until, put, add } = trip({ page: n % 2 === 0, W: n % 3 ? 1000 : 390 }), c = add([car, ship, dog, snake, bird][n % 5]), name = form;
    const sound = () => {
      const b = c.body!;
      assert([c.x, c.y, b.t, b.bob, b.tilt, b.sq, b.way!, b.v!].every(Number.isFinite), name);
      drawWorld(pen, w);
      assert(!/NaN|undefined/.test(take().join()), name);
    };
    put({ type: "enliven", thing: c.id, form });
    for (let i = 0; i < 8; i++) (until(() => false, 0.7), sound());
    for (let i = 0; i < 3; i++) {
      if (!w.props.includes(c)) break;
      put({ type: "problem", text: "The guard", line: "A guard.", size: 200, tries: ["No."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] });
      until(() => false, 2);
      put({ type: "answer", thing: c.id, use: USES[(n + i) % 5], outcome: OUTCOMES[(n + i * 3) % 8], works: true, line: "This.", after: "That." });
      assert(until(() => { if (Math.round(w.T * 60) % 40 === 0) sound(); return w.problem!.solved; }, 40) < 30, `${name} ${i}`);
    }
    put({ type: "fill", c: 3, at: [c.x, c.y - c.h * 0.4] }, { type: "physics", on: true });
    until(() => false, 3);
    sound();
    put({ type: "resize", W: 700, H: 500 });
    until(() => false, 3);
    sound();
  });
});

test("living things replay exactly, and are alive in the origin", () => {
  const { session, w, entries, until, put, add } = trip();
  add(car);
  add(dog);
  put({ type: "drop", strokes: bird, size: 80, where: "ahead", form: "flyer" });
  until(() => false, 8);
  put({ type: "origin" });
  until(() => !w.origin, 40);
  until(() => false, 2);
  assert.deepEqual(w.props.map((o) => o.body?.form), ["car", "animal", "flyer"]);
  session.mark();
  const again = replay(entries);
  assert.deepEqual(JSON.parse(JSON.stringify(again.entries)), entries);
  assert.deepEqual(again.session.world.props.map((o) => [o.x, o.y]), w.props.map((o) => [o.x, o.y]));
});

test("friends come along through doors and when the page is turned, with their numbers, and stay behind when they should", () => {
  const next = (more: object = {}): Input => ({ type: "page", text: "On.", scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 0.6, doing: "walk" } }, ...more }) as Input;
  const { session, w, entries, until, put, add } = trip(), c = add(car), gate = add(things.door);
  add(things.ladder);
  put(next({ way: "door", thing: gate.id }));
  assert(until(() => w.at === 1, 12) < 10);
  const there = w.props.find((o) => o.id === c.id)!;
  assert.deepEqual([there.body!.form, w.props.filter((o) => o.body).length, Math.abs(there.w / c.w - 0.6) < 0.1], ["car", 1, true]);
  assert.equal(w.props.length, 2, "the car and the other side of the door; the ladder stays");
  until(() => false, 6);
  assert(there.body!.way! > 40 && there.x > 0 && there.x < w.W);
  const fresh = add(things.ladder);
  assert(new Set(w.props.map((o) => o.id)).size === w.props.length && fresh.id > gate.id, "numbers stay unique");
  put({ type: "origin" });
  until(() => !w.origin, 40);
  assert(w.props.some((o) => o.body?.form === "car"));
  put(next());
  until(() => false, 1);
  assert.equal(w.props.filter((o) => o.body).length, 1);
  put(next({ alone: true }));
  until(() => false, 1);
  assert.equal(w.props.length, 0);
  put({ type: "leaf", to: 0 });
  until(() => false, 1);
  assert(w.props.some((o) => o.id === c.id && o.body), "it is on its old page, too");
  session.mark();
  assert.deepEqual(JSON.parse(JSON.stringify(replay(entries).entries)), entries);
  const old = trip({ company: false });
  old.add(car);
  old.put(next());
  old.until(() => false, 1);
  assert.equal(old.w.props.length, 0, "old logs replay as they were");
});
