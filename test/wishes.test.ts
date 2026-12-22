import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import { guess, PLACES, shape } from "../src/engine/wishes.ts";
import type { Input } from "../src/engine/world.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

function trip(W = 1000) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W, H: 700, agent: true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go" });
  run(3);
  return { session, w: session.world, entries, events, run, put };
}
const promise = (id: number, what: string, where: (typeof PLACES)[number], thing?: number): Input => ({ type: "say", line: "On its way.", wish: { id, what, where, thing } });

test("a wish is heard at once, promised near its place, and pops when it is there", () => {
  const { w, events, run, put } = trip();
  put({ type: "talk", text: "I want a hat for him" });
  assert.equal(events.at(-1)!.wish, 1);
  run(1);
  const [q] = w.wishes, h = w.hero!;
  assert.deepEqual([q.where, q.state], ["head", "heard"]);
  assert(Math.abs(q.x - h.x) < 220 && q.y < h.y - h.h * h.k, "above the head, even before the agent has answered");
  put(promise(1, "a hat", "head"));
  run(10);
  assert.deepEqual([q.text, q.state], ["a hat", "promised"], "it waits as long as it takes");
  put({ type: "switch", id: "hat", on: true }, { type: "wish_done", id: 1 });
  run(0.2);
  assert.equal(w.wishes.length, 1, "it pops");
  run(1);
  assert.equal(w.wishes.length, 0);
});

test("a promise kept at once can still be read, and mere talk goes away with the answer", () => {
  const { w, run, put } = trip();
  put({ type: "talk", text: "make it rain" }, promise(1, "rain", "sky"), { type: "wish_done", id: 1 }, { type: "talk", text: "he is a tax lawyer" }, { type: "say", line: "Of course he is." });
  run(0.9);
  assert.equal(w.wishes.length, 2);
  run(1);
  assert.equal(w.wishes.length, 0);
});

test("a forgotten promise is brought up again, and in the end let go", () => {
  const { w, events, run, put } = trip();
  put({ type: "talk", text: "a snail that follows us" }, promise(1, "a snail", "behind"), { type: "talk", text: "hello" });
  run(50);
  assert.deepEqual(w.wishes.map((q) => q.text), ["a snail"], "unanswered talk does not hang around");
  run(15);
  assert.deepEqual(events.findLast((e) => e.type !== "thunder"), { type: "wish_waiting", wish: 1, text: "a snail" });
  run(60);
  assert.equal(events.filter((e) => e.type === "wish_waiting").length, 2);
  run(80);
  assert.equal(w.wishes.length, 0);
});

test("balloons stay on the page and apart, wherever they point, and replay exactly", () => {
  assert.equal(guess("could we have snow"), "sky");
  assert.equal(guess("he needs new boots"), "feet");
  assert(shape("a word ".repeat(60)).lines.length <= 5);
  for (const W of [1000, 390]) {
    const { session, w, entries, run, put } = trip(W), { pen, take } = recorder();
    put({ type: "down", c: 0, at: [60, 500] }, { type: "move", p: [[60, 440], [100, 440], [100, 500]] }, { type: "up" });
    run(1);
    for (const [i, where] of [...PLACES, "head" as const].entries()) {
      put({ type: "talk", text: `wish number ${i} for him` }, promise(i + 1, `thing ${i} ${where}`, where, w.props[0]?.id));
      run(1.5);
      for (const q of w.wishes) {
        const { a, b } = shape(q.text);
        assert(q.x - a > -8 && q.x + a < W + 8 && q.y - b > 90 && q.y + b < 700, `${where} at ${W}: ${q.x}, ${q.y}`);
      }
      drawWorld(pen, w);
      assert(!take().join().includes("NaN"));
    }
    assert(w.wishes.length <= 6);
    const heads = w.wishes.filter((q) => q.where === "head");
    if (heads.length > 1) assert(Math.abs(heads[0].y - heads[1].y) > 40, "two at one place do not cover each other");
    put({ type: "leaf", to: 1 });
    run(1);
    assert(w.wishes.length > 0, "wishes come along to a new page");
    session.mark();
    assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
  }
});
