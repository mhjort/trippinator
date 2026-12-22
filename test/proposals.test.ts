import assert from "node:assert/strict";
import { test } from "node:test";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import { rehearse } from "../src/server/rehearse.ts";
import { createSandbox } from "../src/sandbox/index.ts";
import { fingerprint } from "../scripts/replay.ts";
import type { Input } from "../src/engine/world.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { bad, moth } from "./ideas.ts";

const sandbox = await createSandbox();
const idea = (code: string, id = "p1") => ({ id, pitch: "A moth has moved in", anchor: "hero" as const, code });

/** A session with a living character, as during a trip. */
function trip() {
  const entries: Entry[] = [], events: { type: string; [k: string]: unknown }[] = [];
  const session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  }, sandbox);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go" });
  run(3);
  return { session, w: session.world, entries, events, run, put };
}

test("a good proposal passes the rehearsal, with two pictures", () => {
  const { entries } = trip();
  const { problem, pictures } = rehearse(entries, idea(moth), sandbox);
  assert.equal(problem, undefined);
  assert.equal(pictures.length, 2);
  assert(pictures.every((p) => p.length > 100));
});

for (const [name, [code, problem]] of Object.entries(bad))
  test(`rejected: one that ${name}`, () => {
    const { entries, w, events, run, put } = trip(), began = performance.now();
    assert.match(rehearse(entries, idea(code), sandbox).problem ?? "nothing", problem);
    assert(performance.now() - began < 3000, "it must not hang");
    // And if one got through anyway, the living world must survive it.
    put({ type: "offer", proposal: idea(code), asked: true });
    run(3);
    assert(Number.isFinite(w.hero!.x) && w.hero!.state === "live");
    // These only go wrong as a ghost, or are merely pointless.
    const visibleOnly = /line 1|draws nothing|nothing to see|may only|x must be|unknown colour/.test(String(problem));
    if (!visibleOnly) assert(events.some((e) => e.type === "proposal_broke"), "the world should have thrown it out");
  });

/** Everything about the world that a proposal could leave a mark on. */
const marks = (w: ReturnType<typeof trip>["w"]) =>
  JSON.stringify([w.gravity, w.dark, w.props, [...w.on], w.hero!.goal, w.tip, w.figure()]);

test("a refusal, an undo and a switch-off leave no trace", () => {
  for (const way of ["refuse", "undo", "switch"] as const) {
    const { w, events, run, put } = trip();
    const before = marks(w);
    put({ type: "offer", proposal: idea(moth) });
    run(6);
    assert.equal(w.offer?.id, "p1");
    assert.equal(w.props.length, 0, "a ghost must not touch the world");
    if (way === "refuse") put({ type: "no" });
    else {
      put({ type: "yes" });
      run(2);
      assert.equal(w.props.length, 1);
      assert.equal(w.gravity, 750);
      put(way === "undo" ? { type: "yes" } : { type: "switch", id: "p1", on: false });
    }
    run(1);
    assert.equal(marks(w), before, way);
    run(20);
    assert.equal(w.offer, null, "it must not be offered again");
    assert(events.some((e) => e.type === (way === "refuse" ? "proposal_refused" : "proposal_accepted")));
  }
});

test("only agents' ideas are offered during a trip, and one without an answer goes away", () => {
  const { w, events, run, put } = trip();
  run(30);
  assert.equal(w.offer, null);
  put({ type: "offer", proposal: idea(moth) }, { type: "offer", proposal: idea(moth, "p2") });
  run(1);
  assert.equal(w.offer!.id, "p1", "one at a time");
  run(31);
  assert(events.some((e) => e.type === "proposal_ignored" && e.id === "p1"));
  run(9);
  assert.equal(w.offer!.id, "p2");
});

test("the oldest idea leaves a full stage, but not before the undo is over", () => {
  const { w, events, run, put } = trip();
  for (const id of ["p1", "p2", "p3", "p4", "p5"]) put({ type: "offer", proposal: idea(moth, id), asked: true });
  put({ type: "offer", proposal: idea(moth, "p6") });
  run(8);
  put({ type: "yes" });
  run(1);
  assert.equal(w.on.size, 6);
  run(6);
  assert.deepEqual([...w.on], ["p2", "p3", "p4", "p5", "p6"]);
  assert.equal(w.props.filter((o) => o.owner === "p1").length, 0);
  assert.deepEqual(events.filter((e) => e.type === "proposal_retired").map((e) => e.id), ["p1"]);
});

test("sessions with agents' code replay exactly, origin included", () => {
  const { session, entries, run, put } = trip();
  put({ type: "offer", proposal: idea(moth) });
  run(6);
  put({ type: "yes" });
  run(3);
  put({ type: "down", c: 0, at: [100, 300] }, { type: "up" });
  run(2);
  put({ type: "origin" });
  run(14);
  assert(session.world.on.has("p1"), "it should be back after the origin replay");
  session.mark();
  const a = fingerprint(entries), b = fingerprint(entries);
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.session.world.hero, session.world.hero);
  assert.deepEqual(replay(entries, undefined, sandbox).entries, entries);
});

test("lines drawn on the living character stick to it", () => {
  const { w, events, run, put } = trip();
  const h = w.hero!, x = h.x, eye = (dx: number): Input[] => {
    const at = (a: number, b: number): [number, number] => [w.hero!.x + dx + a, w.hero!.y - w.hero!.h * w.hero!.k + 30 + b];
    return [{ type: "down", c: 2, at: at(0, 0) }, { type: "move", p: [at(5, 0), at(5, 5), at(0, 5), at(0, 0)] }, { type: "up" }];
  };
  put(eye(-12)[0]);
  run(1);
  assert.equal(w.hero!.x, x, "it should hold still for the pen");
  put(...eye(-12).slice(1));
  put(...eye(8));
  run(0.5);
  assert.equal(w.figure().length, 8);
  run(2);
  assert.equal(w.props.length, 0);
  assert.deepEqual(events.filter((e) => e.type === "human_changed_character").map((e) => e.strokes), [2]);
  // In the head, in the coordinates of the original drawing (a circle around 400, 200 with radius 40).
  for (const { s } of w.figure().slice(6)) for (const q of s.p) assert(Math.hypot(q[0] - 400, q[1] - 200) < 40, String(q));
  // Beside the character it is still an object.
  put({ type: "down", c: 0, at: [850, 450] }, { type: "move", p: [[880, 400], [910, 450], [850, 450]] }, { type: "up" });
  run(3);
  assert.equal(w.props.length, 1);
});
