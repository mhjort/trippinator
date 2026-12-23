import assert from "node:assert/strict";
import { test } from "node:test";
import { DEEDS, type Line, spoken } from "../src/engine/beats.ts";
import { FORMS } from "../src/engine/form.ts";
import { oval, type Point, sharp, type Stroke, through } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const l = (...p: Point[]): Stroke => ({ c: 0, p: through(...sharp(p)) }), o = (x: number, y: number, r: number): Stroke => ({ c: 0, p: oval(x, y, r, r, 30) });
const car = [l([700, 380], [700, 340], [740, 335], [760, 305], [820, 305], [840, 335], [870, 345], [870, 380], [700, 380]), o(735, 382, 18), o(835, 382, 18)];
const lines: Line[] = [{ who: "character", text: "You're late." }, { who: "thing", text: "I'm a taxi." }, { who: "character", text: "That's what the last one said." }];
const guard: Input = { type: "problem", text: "The guard", line: "A guard.", size: 200, tries: ["No."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] };

function trip(opts: { W?: number; page?: boolean; acts?: boolean; agent?: boolean; figure?: Stroke[] } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: opts.W ?? 1000, H: 700, agent: opts.agent ?? true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session;
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) {
      session.step();
      const h = w.hero;
      if (h) assert([h.x, h.y, h.bob, h.tilt, h.sq, ...w.props.flatMap((q) => [q.x, q.y, q.sq])].every(Number.isFinite));
    }
    return n / 60;
  };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  const add = (ss: Stroke[]) => { put(...ss.flatMap(draw), { type: "done" }); return w.props.at(-1)!; };
  put(...(opts.figure ?? drawings.stickFigure).flatMap(draw), { type: "go", roll: true, forms: true, lively: true, acts: opts.acts ?? true });
  until(() => false, 3);
  if (opts.page) put({ type: "page", text: "A place.", scene: { mood: "sea", sun: true, backdrop: [], hero: { at: 25, size: 0.7, doing: "walk" } } });
  until(() => false, 1.5);
  return { session, w, entries, events, until, put, add };
}

test("it does not walk all the time, but most of it, and nobody asked for the pauses", () => {
  for (const page of [false, true]) {
    const { w, until } = trip({ page });
    let still = 0, beats = 0, was = false;
    until(() => { if (w.beat) still++; if (w.beat && !was) beats++; was = !!w.beat; return false; }, 90);
    assert(beats >= 5 && beats <= 12, `${beats} pauses`);
    assert(still / 5400 > 0.12 && still / 5400 < 0.45, `${still / 5400}`);
  }
  const old = trip({ acts: false });
  assert(old.until(() => !!old.w.beat, 40) >= 40, "old logs replay as they were");
});

test("it picks up a small thing in its way, carries it and puts it down; it looks at a big one", () => {
  const { w, until, add } = trip(), h = () => w.hero!;
  w.restAt = 1e9;
  const small = add([o(800, 400, 22)]);
  assert(until(() => w.beat?.how === "pick_up" && w.beat.phase === "do", 20) < 20);
  assert(until(() => small.held === "air" && small.y < w.G - 30, 2) < 2);
  assert(until(() => small.held === "head", 3) < 3);
  assert.equal(h().act, "walk");
  assert.equal(h().hands, "up");
  assert(until(() => w.beat?.how === "put_down", 10) < 8);
  assert(until(() => !small.held, 3) < 3);
  assert.deepEqual([small.y, w.carried], [w.G, null]);
  const big = trip(), rockish = big.add([l([800, 400], [800, 240], [880, 240], [880, 400], [800, 400])]);
  big.w.restAt = 1e9;
  assert(big.until(() => big.w.beat?.how === "look" && big.w.beat.thing === rockish, 20) < 20);
  assert(big.until(() => big.w.hero!.air, 10) < 10, "and then it gets over it");
});

test("sitting on something, its hips are on top of it, and no thunder makes it jump off", () => {
  const { w, until, put, add } = trip(), s = add([o(700, 400, 34)]);
  put({ type: "interact", how: "sit", thing: s.id });
  until(() => w.beat?.phase === "do", 15);
  until(() => false, 2);
  const h = w.hero!, hips = Math.max(...h.ss.flatMap((q) => q.seg.filter((e) => e.kind === "leg").map((e) => -e.y))) * h.k;
  assert(Math.abs(h.y - h.bob - hips - (w.G - s.h)) < 24, `${h.y - h.bob - hips} on ${w.G - s.h}`);
  let jumped = false;
  until(() => { jumped ||= !!w.beat && h.air; return !w.beat; }, 6);
  assert(!jumped);
  until(() => !w.hero!.air, 3);
  assert.equal(w.hero!.y, w.G);
});

test("two characters meet: scribbles first, then the agent's words, one after the other", () => {
  const { w, until, put, add, events } = trip(), c = add(car);
  assert(until(() => events.some((e) => e.type === "characters_met"), 40) < 30);
  until(() => w.beat?.phase === "do", 10);
  assert.equal(spoken(w)!.text, null);
  until(() => false, 1);
  put({ type: "interact", how: "talk", thing: c.id, lines });
  const heard: string[] = [];
  let facing = 0, steps = 0;
  until(() => {
    const now = spoken(w);
    if (now && heard.at(-1) !== `${now.who}: ${now.text}`) heard.push(`${now.who}: ${now.text}`);
    if (now && now.n) (steps++, facing += Number(w.hero!.face === Math.sign(c.x - w.hero!.x) && c.body!.face === -w.hero!.face));
    return !w.beat;
  }, 20);
  assert.deepEqual(heard, ["character: You're late.", "thing: I'm a taxi.", "character: That's what the last one said."]);
  assert.equal(facing, steps, "face to face");
  assert.equal(w.hero!.act, "walk");
  assert.equal(events.filter((e) => e.type === "characters_met").length, 1);
  assert(until(() => w.beat?.how === "talk", 30) >= 30, "not again at once");
});

test("the agent can ask for everything, with anything, on every page and by every kind of character", () => {
  const { pen, take } = recorder();
  FORMS.forEach((form, n) => {
    const { w, until, put, add } = trip({ page: n % 2 === 0, W: n % 3 ? 1000 : 390 });
    put({ type: "form", form });
    const things = [add([o(300, 400, 20)]), add(car), add([l([250, 400], [250, 200], [330, 200], [330, 400], [250, 400])])];
    for (const thing of things)
      for (const how of DEEDS.filter((d) => d !== "ride" && d !== "get_off")) { // those are in ride.test.ts
        put({ type: "interact", how, thing: thing.id, ...(how === "talk" && { lines }) });
        if (how !== "put_down" && !(how === "pick_up" && w.carried?.thing === thing)) assert(w.beat, `${form} ${how}`);
        const name = `${form} ${how} ${thing.id}`, b = w.beat;
        assert(until(() => { if (Math.round(w.T * 60) % 45 === 0) (drawWorld(pen, w), assert(!/NaN|undefined/.test(take().join()), name)); return w.beat !== b; }, 25) < 24, name);
        assert.equal(w.hero!.act, "walk", name);
      }
  });
});

test("problems, answers, doors, dances, pages and the eraser do not wait for it", () => {
  const { w, until, put, add, events } = trip({ page: true }), c = add(car), s = add([o(300, 400, 20)]);
  put({ type: "interact", how: "pick_up", thing: s.id });
  until(() => s.held === "head", 15);
  put(guard);
  until(() => false, 1);
  put({ type: "interact", how: "talk", thing: w.problem!.prop.id, lines });
  assert(until(() => spoken(w)?.who === "thing", 15) < 15, "it can talk with the problem");
  put({ type: "answer", thing: c.id, use: "throw", outcome: "falls", works: true, line: "This.", after: "That." });
  assert(until(() => w.problem!.solved, 25) < 25);
  assert.notEqual(s.held, "head");
  until(() => !w.mood, 5);
  put({ type: "interact", how: "sit", thing: s.id });
  until(() => w.beat?.phase === "do", 10);
  put({ type: "move_hero", move: "dance" });
  until(() => false, 0.1);
  assert.deepEqual([w.beat, w.hero!.act], [null, "dance"]);
  until(() => !w.mood, 8);
  assert.equal(w.hero!.act, "walk");
  put({ type: "interact", how: "pick_up", thing: s.id });
  until(() => s.held === "air", 15);
  put({ type: "page", text: "Gone.", scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "stand" } } });
  until(() => false, 1);
  assert.deepEqual([w.at, w.beat, w.carried, s.held], [2, null, null, undefined]);
  put({ type: "leaf", to: 1 });
  until(() => false, 3);
  assert.equal(s.y, w.G);
  put({ type: "interact", how: "pick_up", thing: s.id });
  until(() => s.held === "head", 15);
  put({ type: "page", text: "In.", way: "door", thing: s.id, scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
  assert(until(() => w.at === 3, 12) < 10);
  assert(!events.some((e) => e.type === "proposal_broke"));
});

test("moments replay exactly, also with a ball and after the origin", () => {
  for (const figure of [drawings.stickFigure, [o(400, 250, 70)]]) {
    const { session, w, entries, until, put, add } = trip({ figure });
    const c = add(car), s = add([o(800, 400, 20)]);
    until(() => false, 25);
    for (const how of DEEDS) (put({ type: "interact", how, thing: how === "put_down" ? s.id : c.id, lines }), until(() => false, 4));
    put({ type: "origin" });
    until(() => !w.origin, 40);
    put(...rock(700, 50));
    until(() => false, 15);
    session.mark();
    const again = replay(entries);
    assert.deepEqual(JSON.parse(JSON.stringify(again.entries)), entries);
    assert.deepEqual([again.session.world.hero!.x, again.session.world.hero!.t], [w.hero!.x, w.hero!.t]);
  }
});
