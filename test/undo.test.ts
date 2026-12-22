import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint } from "../scripts/replay.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, path, replay, type Rewound, Session } from "../src/engine/session.ts";
import type { Input, World } from "../src/engine/world.ts";
import { createSandbox } from "../src/sandbox/index.ts";
import { Proposals } from "../src/server/proposals.ts";
import { Story } from "../src/server/story.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { moth } from "./ideas.ts";
import { recorder } from "./recorder.ts";

const sandbox = await createSandbox();
const about = (): Rewound => ({ back: true, what: "a drawing", things: [], page: 1, problem: null });
const guard: Input = { type: "problem", text: "The guard", line: "A guard.", size: 200, tries: ["No."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] };
const picture = (w: World) => { const { pen, take } = recorder(); drawWorld(pen, w); return take().join("\n"); };

function trip() {
  const entries: Entry[] = [];
  const session = new Session("u", { seed: 9, W: 1000, H: 700, agent: true }, (e) => entries.push(JSON.parse(JSON.stringify(e))), sandbox);
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  const step = (s: number) => { for (let i = 0; i < s * 60; i++) session.step(); };
  put(...drawings.stickFigure.flatMap(draw), { type: "go", roll: true, forms: true, lively: true, acts: true });
  step(4);
  return { session, entries, put, step };
}

test("the way to a place in the log, through versions of versions", () => {
  const e = (n: number, to?: number) => ({ run: "r", n, tick: 0, ...(to === undefined ? { kind: "tick" } : { kind: "rewind", to }) }) as Entry;
  const log = [e(0), e(1), e(2), e(3), e(4, 1), e(5), e(6), e(7, 5), e(8), e(9, 3), e(10)], ns = (to?: number) => path(log, to).map((x) => x.n);
  assert.deepEqual(ns(), [0, 1, 2, 3, 10]);
  assert.deepEqual(ns(8), [0, 1, 5, 8]);
  assert.deepEqual(ns(6), [0, 1, 5, 6]);
  assert.deepEqual(ns(3), [0, 1, 2, 3]);
});

test("back is exactly the same moment, another answer goes another way, and both versions can be reached", () => {
  const { session, entries, put, step } = trip();
  put({ type: "offer", proposal: { id: "p1", pitch: "A moth", anchor: "hero", code: moth } }, { type: "yes" }, guard);
  step(6);
  const at = session.mark(), before = picture(session.world), ids = session.world.props.map((o) => o.id);
  const answer = (outcome: "falls" | "joins"): Input[] => [...rock(300, 60), { type: "done" }, { type: "answer", thing: 2, use: "throw", outcome, works: true, line: "This.", after: "That." }];
  put(...answer("falls"));
  step(14);
  put({ type: "page", text: "Gone.", scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
  step(3);
  assert(session.world.pages.length === 2);
  const tip = session.mark(), first = picture(session.world);

  session.goTo(at, about);
  assert.equal(picture(session.world), before);
  assert.deepEqual([session.world.pages.length, session.world.problem!.solved, session.world.props.map((o) => o.id)], [1, false, ids]);
  put(...answer("joins"));
  step(14);
  assert.deepEqual([session.world.problem!.solved, session.world.problem!.prop.follows], [true, true]);
  const other = session.mark(), second = picture(session.world);

  session.goTo(tip, about);
  assert.equal(picture(session.world), first);
  step(2);
  session.goTo(other, about);
  assert.equal(picture(session.world), second);
  step(2);
  session.mark();
  // The whole log with all its versions replays to where it ended.
  assert.equal(picture(replay(entries, () => {}, sandbox).session.world), picture(session.world));
  assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
  assert.deepEqual(entries.filter((e) => e.kind === "rewind").map((e) => e.kind === "rewind" && e.to), [at, tip, other]);
});

test("the birth and a new start can be taken back, too", () => {
  const { session, put, step } = trip(), at = session.mark(), before = picture(session.world);
  put({ type: "fresh" });
  step(2);
  session.goTo(at, about);
  assert.equal(picture(session.world), before);
  step(20);
  assert.equal(session.world.mode, "live");
});

test("the agent's memory goes back as well", () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-undo-"));
  try {
    const story = new Story(join(dir, "world.json")), e = (n: number) => ({ run: "r", n });
    story.update([{ kind: "character", text: "Kevin hates soup" }], []);
    story.keepAt("r", 5);
    story.update([{ kind: "joke", text: "The guard ate the ladder" }], [1]);
    story.keepAt("r", 9);
    story.backTo([e(1), e(5), e(6)]);
    assert.match(String(story), /1\. character: Kevin hates soup$/);
    story.update([{ kind: "joke", text: "The guard is asleep" }], []);
    story.keepAt("r", 12);
    assert.match(String(story), /3\. joke: The guard is asleep/);
    story.backTo([e(1), e(5), e(6), e(9)]);
    assert.doesNotMatch(String(story), /Kevin|asleep/);
    const ideas = new Proposals(dir), p = { id: "p1", pitch: "A moth", anchor: "hero" as const, code: moth, uses: [], basedOn: 1, status: "waiting" as const };
    ideas.keep(p);
    ideas.heard({ type: "proposal_offered", id: "p1" });
    ideas.heard({ type: "proposal_accepted", id: "p1" });
    ideas.backTo([]);
    assert.equal(ideas.get("p1")!.status, "waiting");
    ideas.heard({ type: "proposal_refused", id: "p1" });
    ideas.backTo([]);
    assert.equal(ideas.get("p1")!.status, "refused", "their taste is not forgotten");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
