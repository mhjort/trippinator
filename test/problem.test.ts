import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { type Outcome, OUTCOMES, type Use, USES } from "../src/engine/problem.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const guard = (size = 210): Input => ({
  type: "problem", text: "The guard wants a password", line: "A guard. He has all day.", size, tries: ["It said please.", "It said it louder."],
  strokes: [{ c: 1, f: true, p: [[20, 100], [20, 20], [50, 0], [80, 20], [80, 100], [20, 100]] }],
});
const answer = (use: Use, outcome: Outcome, works = true): Input => ({ type: "answer", use, outcome, works, line: "A cake.", after: "He has never had cake." });

function trip(o: { page?: boolean; small?: boolean; calm?: boolean; W?: number } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: o.W ?? 1000, H: 700, agent: true, calm: o.calm }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session, { pen, take } = recorder();
  /** Runs until something is true, and returns how long it took. */
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) {
      session.step();
      assert(Number.isFinite(w.hero?.x ?? 0) && Number.isFinite(w.hero?.y ?? 0));
    }
    return n / 60;
  };
  const run = (seconds: number) => until(() => false, seconds);
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go" });
  run(3);
  if (o.page) put({ type: "page", text: "A gate.", scene: { mood: "forest", sun: true, backdrop: [], hero: { at: 25, size: o.small ? 0.4 : 1, doing: "stand" } } });
  run(1);
  const looksFine = () => {
    drawWorld(pen, w);
    assert(!take().join().includes("NaN"));
  };
  return { session, w, entries, events, run, until, put, looksFine };
}
const count = (events: Record<string, unknown>[], type: string) => events.filter((e) => e.type === type).length;

for (const page of [false, true])
  test(`the character tries by itself and never gets through, ${page ? "on a page" : "on the road"}`, () => {
    const { w, events, run, until, put } = trip({ page });
    put(guard());
    assert.equal(w.caption.title, "A guard. He has all day.");
    assert(until(() => w.problem!.tried > 0, 10) < 9, "it should get there soon");
    const o = w.problem!.prop, side = Math.sign(o.x - w.hero!.x), seen = new Set<string>();
    for (let i = 0; i < 40 * 60; i++) {
      until(() => false, 1 / 60);
      seen.add(`${w.hero!.act}${w.hero!.air}`);
      assert.equal(Math.sign(o.x - w.hero!.x), side, "it must not get past");
    }
    assert(w.problem!.tried >= 5, String(w.problem!.tried));
    assert(seen.size >= 4, [...seen].join());
    assert.equal(count(events, "problem_tried"), 1);
    assert.equal(count(events, "problem_solved"), 0);
    run(1);
  });

for (const page of [false, true])
  test(`every use with every outcome solves it, ${page ? "on a page" : "on the road"}`, () => {
    for (const use of USES)
      for (const outcome of OUTCOMES) {
        const name = `${use}, ${outcome}`, { w, events, until, put, looksFine } = trip({ page, small: outcome === "falls" });
        put(guard(use === "climb" ? 300 : 210));
        until(() => w.problem!.tried > 0, 10);
        put(...rock(120, 60));
        until(() => count(events, "object_drawn") > 0, 3);
        const drawn = events.findLast((e) => e.type === "object_drawn")!;
        assert.equal(drawn.problem, "The guard wants a password");
        until(() => false, 1);
        const x = w.hero!.x;
        put({ ...answer(use, outcome), thing: drawn.thing } as Input);
        assert(until(() => w.hero!.x !== x || w.answer?.phase !== "fetch", 5) < 2, `${name}: it should start at once`);
        const took = until(() => {
          if (w.answer && w.T % 0.5 < 0.02) looksFine();
          return w.problem!.solved;
        }, 40);
        assert(took < 22, `${name}: took ${took} s`);
        assert(w.pages[w.at].lines.some((l) => l.text === "He has never had cake."), name);
        assert.deepEqual(events.findLast((e) => e.type === "problem_solved")!.how, use);
        until(() => false, 8);
        assert.equal(w.answer, null);
        assert.deepEqual([w.haste, w.perch], [1, 0]);
        assert.equal(w.props.includes(w.problem!.prop), outcome !== "flees", name);
      }
  });

test("half an answer: it goes on trying, and the next answer may be words", () => {
  const { w, events, until, put } = trip({ page: true });
  put(guard());
  until(() => w.problem!.tried > 0, 10);
  put(...rock(500, 60));
  until(() => false, 2);
  put(answer("give", "eats", false));
  until(() => count(events, "answer_failed") > 0, 20);
  assert(w.problem && !w.problem.solved && !w.answer);
  const { tried } = w.problem;
  until(() => w.problem!.tried > tried + 1, 20);
  put({ type: "talk", text: "he is afraid of soup" });
  assert.equal(events.at(-1)!.problem, "The guard wants a password");
  put(answer("give", "flees")); // nothing is left to give, so it talks
  until(() => w.problem!.solved, 20);
  assert.equal(events.findLast((e) => e.type === "problem_solved")!.how, "talk");
});

test("rubbing the problem out solves it too, and a thing that is rubbed out on the way is let go", () => {
  const { w, events, until, put } = trip({ page: true });
  put(guard());
  until(() => w.problem!.tried > 0, 10);
  put(...rock(120, 60));
  until(() => false, 2);
  put(answer("wear", "sleeps"));
  const rub = (x: number, y: number, r: number): Input[] => [{ type: "rub", p: [[x - r, y]], phase: "start" }, { type: "rub", p: [[x + r, y]], phase: "move" }];
  const { thing } = w.answer!;
  put(...rub(thing!.x, thing!.y - 30, 60));
  assert.equal(w.answer, null);
  const o = w.problem!.prop;
  put(...rub(o.x, o.y - 100, 120));
  assert.deepEqual(events.at(-1), { type: "problem_solved", text: "The guard wants a password", how: "erased" });
  until(() => false, 5);
});

test("a problem stays on its page, survives the origin replay, and all of it replays exactly", () => {
  for (const o of [{ page: true }, { calm: true }, { W: 390, page: true }]) {
    const { session, w, entries, until, put } = trip(o);
    put(guard());
    until(() => false, 6);
    put(...rock(60, 50));
    until(() => false, 1.5);
    put({ ...answer("ride", "falls") });
    until(() => false, 1);
    put({ type: "page", text: "Elsewhere.", scene: { mood: "sea", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
    assert.equal(w.problem, null);
    until(() => false, 2);
    put({ type: "leaf", to: w.pages.length - 2 });
    until(() => w.problem!.solved, 40);
    assert(w.problem!.solved, "it goes on where it was");
    put(guard());
    until(() => false, 3);
    put({ type: "origin" });
    until(() => !w.origin, 40);
    until(() => w.problem!.tried > 0, 20);
    assert.equal(w.problem!.text, "The guard wants a password");
    session.mark();
    const a = fingerprint(entries), b = fingerprint(entries);
    assert.equal(a.hash, b.hash);
    assert.deepEqual(a.session.world.hero, w.hero);
  }
});
