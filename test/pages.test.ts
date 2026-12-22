import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { curve } from "../src/engine/geometry.ts";
import { fold, type Scene } from "../src/engine/pages.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { createSandbox } from "../src/sandbox/index.ts";
import { rehearse } from "../src/server/rehearse.ts";
import { draw, rock, tap } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { moth } from "./ideas.ts";
import { recorder } from "./recorder.ts";

const sandbox = await createSandbox();
const scene = (o: Partial<Scene> = {}): Omit<Scene, "since"> => ({
  mood: "sea", sun: false, hero: { at: 70, size: 0.5, doing: "stand" }, backdrop: [{ c: 5, f: true, p: [[10, 56], [12, 30], [16, 56], [10, 56]] }], ...o,
});
const page = (o: Partial<Extract<Input, { type: "page" }>> = {}): Input => ({ type: "page", text: "Meanwhile, under the sea.", scene: scene(), ...o });
const moths = (id: string): Input => ({ type: "offer", asked: true, proposal: { id, pitch: "A moth has moved in", anchor: "hero", code: moth } });

function trip(calm = false) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true, calm }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  }, sandbox);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go" });
  run(3);
  return { session, w: session.world, entries, events, run, put };
}

test("the fold starts at the lower corner and ends with the page gone", () => {
  const area = (p: [number, number][]) => Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;
  let before = 700_001;
  for (let p = 0; p <= 1; p += 0.05) {
    const { flat, back } = fold(1000, 700, p);
    assert(area(flat) <= before, "it only gets smaller");
    before = area(flat);
    if (flat.length) assert(Math.abs(area(flat) + area(back) - 700_000) < 1, "the back is as big as the part that was lifted");
  }
  assert(Math.abs(area(fold(1000, 700, 0).flat) - 700_000) < 1);
  assert(area(fold(1000, 700, 1).flat) < 1);
  assert(fold(1000, 700, 0.1).flat.some((q) => q[0] === 1000 && q[1] === 0), "the upper corner is still down");
});

test("a round line passes through its points and closes without a corner", () => {
  const six = Array.from({ length: 7 }, (_, i): [number, number] => [Math.cos(((i % 6) * Math.PI) / 3) * 10, Math.sin(((i % 6) * Math.PI) / 3) * 10]);
  const c = curve(six);
  for (const q of six) assert(c.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 0.02));
  assert(c.every(([x, y]) => Math.abs(Math.hypot(x, y) - 10) < 0.5), "six points make a circle");
  assert.deepEqual(curve([[0, 0], [5, 5]]), [[0, 0], [5, 5]]);
});

test("a page keeps what is on it, and the character's looks are shared", () => {
  const { w, events, run, put } = trip();
  put(...rock(700, 40), moths("p1"));
  run(3);
  put({ type: "say", line: "He is late." }, { type: "talk", text: "for the ferry" }, { type: "goal", text: "Find it" });
  const things = w.props.length, pan = w.pan;
  assert(things > 0 && pan !== 0 && w.on.has("p1") && w.gravity === 750);

  put(page());
  assert.deepEqual([w.at, w.pages.length, w.props.length, w.on.size, w.gravity], [1, 2, 0, 0, 1500]);
  assert.equal(w.caption.title, "Meanwhile, under the sea.");
  assert.equal(w.goal!.text, "Find it");
  run(0.5);
  assert(w.turn, "it is turning");
  run(3);
  assert.equal(w.turn, null);
  assert.deepEqual([w.hero!.x, w.hero!.act, w.pan], [700, "stand", 0], "it stands where the scene wants it");
  assert.equal(events.filter((e) => e.type === "human_turned_page").length, 0, "the agent need not hear of its own turn");
  put({ type: "recolour", c: 1 });
  put(...rock(200, 40));
  run(3);
  assert.equal(w.props.length, 1);

  put({ type: "leaf", to: 0 });
  assert.deepEqual([w.at, w.props.length, w.pan, w.gravity], [0, things, pan, 750]);
  assert(w.hero!.ss.every((s) => s.c === 1), "the new colour is here too");
  assert(w.hero!.h * w.hero!.goal > 200, "and it is large again");
  assert.deepEqual(w.pages[0].lines, [{ who: "agent", text: "He is late." }, { who: "human", text: "for the ferry" }]);
  assert.deepEqual(events.at(-1), { type: "human_turned_page", page: 1, of: 2 });
  run(3);
  put({ type: "leaf", to: 1 });
  assert.equal(w.props.length, 1);
  put({ type: "leaf", to: 7 });
  assert.equal(w.at, 1, "there is no such page");
});

test("ideas: some come along, waiting ones follow, the rest stay", () => {
  const { w, run, put } = trip();
  put(moths("p1"), moths("p2"), { type: "switch", id: "hat", on: true });
  put({ type: "offer", proposal: { id: "p3", pitch: "Another moth", anchor: "sky", code: moth } });
  run(8);
  assert.equal(w.offer?.id, "p3");
  put(page({ bring: ["p2", "hat", "nonsense"] }));
  assert.deepEqual([[...w.on].sort(), w.offer, w.tip], [["hat", "p2"], null, null]);
  assert.equal(w.hero!.ss.filter((s) => s.hat).length, 3);
  run(7);
  assert.equal(w.offer!.id, "p3", "it is offered again on the new page");
  put({ type: "yes" });
  run(6);
  put({ type: "leaf", to: 0 });
  assert.deepEqual([...w.on].sort(), ["hat", "p1", "p2"]);
  assert.equal(w.hero!.ss.filter((s) => s.hat).length, 3);
  run(20);
  assert.equal(w.offer, null);
});

test("a new empty page, dressed by the agent; and a page that waits for the pen", () => {
  const { w, events, run, put } = trip();
  put({ type: "leaf", to: 1 });
  assert.deepEqual(events.at(-1), { type: "human_turned_page", page: 2, of: 2, empty: true });
  run(2);
  put(page({ here: true, scene: scene({ mood: "cave", hero: { at: 50, size: 1, doing: "away" } }) }));
  assert.deepEqual([w.pages.length, w.dark, w.away], [2, true, true]);
  run(3);
  put(...tap([500, 480]));
  assert(!events.some((e) => e.type === "character_poked"), "nobody is there");
  put({ type: "switch", id: "night", on: true });
  assert.equal(w.dark, false, "the switch still turns the light around");

  put({ type: "down", c: 0, at: [100, 300] }, { type: "move", p: [[140, 300], [140, 340]] }, page({ text: "Up again." }));
  run(1);
  assert.equal(w.at, 1, "not while a line is being drawn");
  put({ type: "up" });
  run(1.5);
  assert.deepEqual([w.at, w.caption.title], [2, "Up again."]);
  assert.equal((w.pages[1].kept!.props as unknown[]).length, 1, "the drawing stayed on its page");
});

for (const calm of [false, true])
  test(`turning, leafing and starting over draw and replay exactly${calm ? ", with reduced motion" : ""}`, () => {
    const { session, w, entries, run, put } = trip(calm), { pen, take } = recorder();
    put(moths("p1"));
    run(1);
    put(page({ bring: ["p1"] }));
    for (let i = 0; i < 90; i++) {
      session.step();
      drawWorld(pen, w);
      assert(!take().join().includes("NaN"));
    }
    put(...rock(300, 60), { type: "leaf", to: 0 });
    run(0.4);
    put({ type: "leaf", to: 1 }); // before the last turn is over
    run(1);
    put({ type: "resize", W: 390, H: 760 });
    run(1);
    put({ type: "origin" });
    run(12);
    put({ type: "leaf", to: 2 });
    run(1);
    session.mark();
    const a = fingerprint(entries), b = fingerprint(entries);
    assert.equal(a.hash, b.hash);
    assert.deepEqual(a.session.world.hero, w.hero);
    assert.deepEqual(replay(entries, undefined, sandbox).entries, entries);
    // Proposals are tried on the page that is open now.
    assert.equal(rehearse(entries, { id: "p9", pitch: "A moth again", anchor: "hero", code: moth }, sandbox).problem, undefined);
    put({ type: "fresh" });
    assert.deepEqual([w.pages.length, w.at, w.scene], [1, 0, null]);
    run(1);
  });
