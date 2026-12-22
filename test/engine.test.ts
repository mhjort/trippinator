import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Stroke } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { rig } from "../src/engine/rig.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import { drawPicture, summary, VIEWS } from "../src/engine/picture.ts";
import { type Input, World } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const limbs = (strokes: Stroke[]) => {
  const count = { leg: 0, arm: 0, hair: 0 };
  for (const s of rig(strokes).ss) for (const e of s.seg) count[e.kind]++;
  return count;
};

test("the rig finds legs, arms and tails", () => {
  assert.deepEqual(limbs(drawings.stickFigure), { leg: 2, arm: 2, hair: 0 });
  assert.deepEqual(limbs(drawings.blob), { leg: 0, arm: 0, hair: 0 });
  assert.equal(limbs(drawings.animal).leg, 4);
  assert.deepEqual(limbs(drawings.singleLine), { leg: 0, arm: 0, hair: 0 });
});

test("the rig never redraws: every point is only moved", () => {
  for (const strokes of Object.values(drawings)) {
    const r = rig(strokes);
    r.ss.forEach((s, i) => s.p.forEach((q, j) => {
      assert(Math.abs(q[0] + r.B.cx - strokes[i].p[j][0]) < 1e-9 && Math.abs(q[1] + r.B.b - strokes[i].p[j][1]) < 1e-9);
    }));
  }
});

/** A two-minute session with everything in it, played through the log. */
function sampleLog() {
  const entries: Entry[] = [];
  const session = new Session("sample", { seed: 42, W: 1000, H: 700 }, (e) => entries.push(e));
  const plan: [number, ...Input[]][] = [
    [0.5, ...drawings.animal.flatMap(draw)], [2, { type: "go" }], [5, ...rock(650, 60)], [10, { type: "yes" }],
    [20, { type: "resize", W: 900, H: 640 }], [22, { type: "say", line: "He is afraid of Tuesdays" }], [28, { type: "yes" }],
    [40, { type: "theme", dark: true }], [45, { type: "no" }], [50, { type: "act", act: "panic" }],
    [52, { type: "name", name: "Kevin" }, { type: "emote", emote: "sweat" }, { type: "fix_rig", changes: [{ stroke: 7, part: "hair" }] }],
    [54, { type: "drop", size: 90, where: "ahead", strokes: [{ c: 1, p: [[0, 100], [50, 0], [100, 100]] }] }, { type: "talk", text: "boo" },
      { type: "draw_on", strokes: [{ c: 1, part: "body", p: [[50, 20]] }] }, { type: "goal", text: "Gold" }, { type: "switch", id: "rain", on: true }],
    [60, { type: "origin" }], [100, { type: "act", act: "dance" }],
  ];
  while (session.tick < 120 * 60) {
    while (plan.length && plan[0][0] * 60 <= session.tick) for (const i of plan.shift()!.slice(1) as Input[]) session.input(i);
    session.step();
  }
  session.mark();
  return { entries, end: session };
}

function frames(entries: Entry[]) {
  const { pen, take } = recorder();
  const hashes: string[] = [];
  const again = replay(entries, (w) => {
    drawWorld(pen, w);
    hashes.push(createHash("sha1").update(take().join("\n")).digest("hex"));
  });
  return { hashes, ...again };
}

test("replaying a log twice gives identical frames, and the same log", () => {
  const { entries, end } = sampleLog();
  const stored = entries.map((e) => JSON.parse(JSON.stringify(e)) as Entry); // as it comes back from disk
  const a = frames(stored), b = frames(stored);
  assert.equal(a.hashes.length, 7200);
  assert(new Set(a.hashes).size > 6000, "the picture should keep moving");
  assert.deepEqual(a.hashes, b.hashes);
  assert.deepEqual(a.entries, entries);
  assert.equal(a.session.world.T, end.world.T);
  assert.deepEqual(a.session.world.hero, end.world.hero);
  const types = new Set(entries.flatMap((e) => (e.kind === "event" ? [e.event.type] : [])));
  for (const t of ["character_born", "object_drawn", "proposal_accepted", "proposal_refused", "thunder", "origin_replayed"])
    assert(types.has(t as never), `the sample should contain ${t}`);
});

test("another seed gives another sky", () => {
  const { entries } = sampleLog();
  const other = structuredClone(entries);
  if (other[0].kind === "start") other[0].options.seed = 43;
  assert.notDeepEqual(frames(entries).hashes, frames(other).hashes);
});

test("drawing does not change the world", () => {
  const { entries } = sampleLog();
  const drawn = frames(entries).session.world, blind = replay(entries).session.world;
  assert.equal(JSON.stringify(drawn), JSON.stringify(blind));
});

test("the engine has no clock or dice of its own, and stands alone", () => {
  const dir = join(import.meta.dirname, "../src/engine");
  for (const file of readdirSync(dir)) {
    const code = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(code, /Math\.random|Date\.now|new Date|performance\.|setTimeout|requestAnimationFrame|document\.|window\./, file);
    for (const [, from] of code.matchAll(/from "(.*?)"/g)) assert.match(from, /^\.\/\w+\.ts$/, file);
  }
});

/** A world with a living character. */
function alive(strokes = drawings.stickFigure) {
  const w = new World({ seed: 1, W: 1000, H: 700 }), events: string[] = [];
  w.onEvent = (e) => events.push(e.type);
  for (const i of strokes.flatMap(draw)) w.apply(i);
  w.apply({ type: "go" });
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) w.step(1 / 60); };
  run(3);
  return { w, events, run };
}

test("the rig can be corrected, and stays corrected in the origin replay", () => {
  const { w, run } = alive();
  const part = (n: number) => w.hero!.ss[n - 1].seg[0]?.kind ?? "body";
  assert.deepEqual([3, 5].map(part), ["arm", "leg"]);
  w.apply({ type: "fix_rig", changes: [{ stroke: 3, part: "hair" }, { stroke: 5, part: "body" }, { stroke: 99, part: "leg" }] });
  assert.deepEqual([3, 5].map(part), ["hair", "body"]);
  w.apply({ type: "origin" });
  run(8);
  assert.deepEqual([3, 5].map(part), ["hair", "body"]);
  // Even nonsense must not break it.
  w.apply({ type: "fix_rig", changes: [1, 2, 3, 4, 5, 6].map((stroke) => ({ stroke, part: "leg" as const })) });
  run(1);
  assert(Number.isFinite(w.hero!.x));
});

test("the agent's line is not interrupted by small remarks", () => {
  const { w, run } = alive();
  w.apply({ type: "say", line: "He owes the sun forty euros" });
  w.apply({ type: "talk", text: "why?" });
  assert.deepEqual(w.caption, { title: "He owes the sun forty euros", sub: "", agent: true });
  for (const i of rock(650, 50)) w.apply(i);
  run(2);
  assert.equal(w.caption.title, "He owes the sun forty euros");
});

test("silence is reported twice, then left alone until the person returns", () => {
  const { w, events, run } = alive();
  const quiet = () => events.filter((e) => e === "human_went_quiet").length;
  run(30);
  assert.equal(quiet(), 0);
  run(20);
  assert.equal(quiet(), 1);
  w.apply({ type: "say", line: "Hm" }); // the agent talking is not the person returning
  run(300);
  assert.equal(quiet(), 2);
  w.apply({ type: "talk", text: "back" });
  run(50);
  assert.equal(quiet(), 3);
});

test("the agent can drop things, but only into a living world", () => {
  const drop: Input = { type: "drop", size: 80, where: "ahead", strokes: [{ c: 0, p: [[0, 100], [100, 0]] }] };
  const { w, run } = alive();
  w.apply(drop);
  run(2);
  assert.equal(w.props.length, 1);
  assert.equal(w.props[0].y, w.G);
  const empty = new World({ seed: 1, W: 1000, H: 700 });
  for (const i of [drop, { type: "move_hero", move: "jump" }, { type: "emote", emote: "heart" }] as Input[]) empty.apply(i);
  assert.equal(empty.props.length, 0);
});

test("taking a picture works at any time and changes nothing", () => {
  const { w } = alive();
  for (const world of [w, new World({ seed: 1, W: 1000, H: 700 })]) {
    const before = JSON.stringify(world), { pen, take } = recorder();
    for (const view of VIEWS) drawPicture(pen, world, view);
    assert(take().length > 0);
    assert.equal(JSON.stringify(world), before);
  }
  assert.equal(summary(w).character!.strokes, "1:body 2:body 3:arm 4:arm 5:leg 6:leg");
});

test("the agent's panic wears off, but the person's choice stays", () => {
  const { w, run } = alive();
  w.apply({ type: "act", act: "dance" });
  w.apply({ type: "move_hero", move: "panic" });
  run(3);
  assert.equal(w.hero!.act, "panic");
  w.apply({ type: "move_hero", move: "panic" });
  run(7);
  assert.equal(w.hero!.act, "dance");
  w.apply({ type: "move_hero", move: "dance" });
  w.apply({ type: "act", act: "panic" });
  run(10);
  assert.equal(w.hero!.act, "panic");
});

test("the agent can draw on the character where the picture says", () => {
  const { w, run } = alive();
  const eye = (x: number): Stroke & { part: "body" } => ({ c: 2, part: "body", p: [[x, 24], [x + 1, 25]] });
  w.apply({ type: "draw_on", strokes: [eye(47), eye(53)] });
  run(1);
  const head = w.strokes[0].p, added = w.figure().slice(6);
  assert.equal(added.length, 2);
  const xs = head.map((q) => q[0]), ys = head.map((q) => q[1]);
  for (const { s } of added)
    for (const [x, y] of s.p) assert(x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys), "the eyes should be in the head");
  assert.match(summary(w).character!.strokes, /7:body 8:body$/);
  // New legs lift the body; the feet stay on the ground.
  const before = w.hero!.h;
  w.apply({ type: "draw_on", strokes: [{ c: 0, part: "leg", p: [[50, 80], [50, 100]] }] });
  assert(w.hero!.h > before);
  // It is all still there after the origin replay.
  w.apply({ type: "origin" });
  run(8);
  assert.match(summary(w).character!.strokes, /7:body 8:body 9:leg$/);
});

test("recolouring, erasing and resizing keep the numbers, and somebody always stays", () => {
  const { w, run } = alive();
  const k = w.hero!.k;
  for (const i of [{ type: "erase", strokes: [3] }, { type: "recolour", c: 1, strokes: [5] }, { type: "resize_hero", size: 0.5 }] as Input[]) w.apply(i);
  run(2);
  assert.equal(summary(w).character!.strokes, "1:body 2:body 4:arm 5:leg 6:leg");
  assert.equal(w.hero!.ss.find((s) => s.n === 5)!.c, 1);
  assert(Math.abs(w.hero!.k - k / 2) < 0.02);
  w.apply({ type: "erase", strokes: [1, 2, 4, 5, 6] });
  assert.equal(w.figure().length, 5);
});

test("a goal with treasure can be reached by walking", () => {
  const { w, events, run } = alive();
  w.apply({ type: "goal", text: "Find the gold" });
  w.apply({ type: "drop", size: 40, where: "ahead", count: 4, treasure: true, strokes: [{ c: 1, p: [[0, 100], [50, 0], [100, 100], [0, 100]] }] });
  assert.deepEqual(w.goal, { text: "Find the gold", found: 0, total: 4 });
  run(60);
  assert.equal(w.goal!.found, 4);
  assert.equal(events.filter((e) => e === "treasure_found").length, 4);
  assert.equal(events.filter((e) => e === "goal_reached").length, 1);
});

test("the agent can switch ideas, and a later undo cannot hit the wrong one", () => {
  const { w, run } = alive();
  run(6);
  assert.equal(w.offer?.id, "mate");
  w.apply({ type: "switch", id: "night", on: true });
  assert(w.dark && w.offer);
  w.apply({ type: "yes" });
  w.apply({ type: "switch", id: "rain", on: true });
  w.apply({ type: "yes" }); // the undo tag is gone
  assert.deepEqual([...w.on].sort(), ["mate", "night", "rain"]);
  w.apply({ type: "switch", id: "night", on: false });
  assert(!w.dark);
});

test("done: the drawing lands at once, and a replay agrees", () => {
  const entries: Entry[] = [];
  const session = new Session("done", { seed: 3, W: 1000, H: 700 }, (e) => entries.push(e)), { world: w } = session;
  const step = (n: number) => { while (n--) session.step(); };
  for (const i of [...drawings.stickFigure.flatMap(draw), { type: "go" } as const]) session.input(i);
  step(200);
  const [down, ...rest] = rock(800, 60);
  for (const i of [down, { type: "done" } as const, ...rest]) session.input(i);
  assert.deepEqual([w.props.length, w.unfinished], [0, true], "not in the middle of a stroke");
  session.input({ type: "done" });
  assert.deepEqual([w.props.length, w.unfinished], [1, false]);
  step(200);
  assert.equal(w.props.length, 1);
  session.mark();
  assert.deepEqual(replay(entries).entries, entries);
});
