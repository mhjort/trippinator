import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import type { Stroke } from "../src/engine/geometry.ts";
import { reading, stage } from "../src/engine/pace.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input, WorldEvent } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";

const square: Stroke[] = [{ c: 1, f: true, p: [[10, 100], [10, 20], [90, 20], [90, 100], [10, 100]] }];
const page = (o: object = {}): Input => ({ type: "page", text: "Elsewhere, much later.", scene: { mood: "forest", sun: true, backdrop: [], hero: { at: 40, size: 1, doing: "walk" } }, ...o });
const say = (line: string, asked = false): Input => ({ type: "say", line, ...(asked && { asked }) });
const drop = (o: object = {}): Input => ({ type: "drop", strokes: square, size: 60, where: "ahead", ...o });
function trip(paced = true, seed = 5) {
  const entries: Entry[] = [], events: (WorldEvent & { t: number })[] = [];
  const session = new Session("t", { seed, W: 1000, H: 700, agent: true }, (e) => { entries.push(JSON.parse(JSON.stringify(e))); if (e.kind === "event") events.push({ ...e.event, t: e.tick / 60 }); });
  const run = (seconds: number, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { session.step(); each(); } };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go", lively: true, forms: true, acts: true, company: true, roams: true, ...(paced && { paced }) });
  run(3);
  return { session, get w() { return session.world; }, entries, events, run, put };
}

test("a line nobody asked for waits until the last one has been read; an answer does not", () => {
  const t = trip();
  t.put(say("The first line of all of them is here.", true));
  t.run(1);
  t.put(say("The second one."), say("The third one."));
  t.run(1);
  assert.equal(t.w.caption.title, "The first line of all of them is here.");
  const from = t.w.T - 2;
  while (t.w.caption.title.startsWith("The first") && t.w.T < 60) t.run(1 / 60);
  assert.equal(t.w.caption.title, "The third one.", "of two that wait, the newer one is said");
  assert(t.w.T - from >= reading("The first line of all of them is here.") - 0.1);
  t.run(1);
  t.put(say("An old joke."), { type: "talk", text: "what is that?" }, say("A duck.", true));
  assert.equal(t.w.caption.title, "A duck.", "at once");
  t.run(15, () => assert.notEqual(t.w.caption.title, "An old joke.", "what was only a joke is forgotten"));
});

test("what comes with a line comes with it, and the next thing leaves some silence", () => {
  const t = trip();
  t.put(page());
  t.run(8);
  t.put(say("A box arrives.", true), drop());
  assert.equal(t.w.props.length, 1);
  t.put(drop());
  t.run(3);
  assert.equal(t.w.props.length, 1, "not yet");
  t.run(9);
  assert.equal(t.w.props.length, 2, "nothing the agent was told is done gets lost");
  t.put(drop({ asked: true }), drop({ asked: true }));
  assert.equal(t.w.props.length, 4, "what they asked for comes at once");
});

test("a page waits for the line of leaving, and what follows it lands on the new page", () => {
  const t = trip();
  t.put(say("She packs one sock and leaves the house.", true), page({ asked: true }), drop(), { type: "goal", text: "Socks" });
  t.run(0.5);
  assert.equal(t.w.at, 0);
  assert.deepEqual([stage(t.w).room, stage(t.w).page_coming], [2, true]);
  t.run(3);
  assert.equal(t.w.at, 1);
  t.run(10);
  assert.deepEqual([t.w.props.length, t.w.goal?.text, t.w.pages[0].kept && (t.w.pages[0].kept.props as unknown[]).length], [1, "Socks", 0]);
});

test("a page does not cut off a line that has only just had its turn", () => {
  const t = trip();
  t.put(say("Everybody is still reading this rather long line.", true));
  t.run(1);
  t.put(say("Off she goes."));
  t.run(1);
  t.put(page());
  let since = 0;
  while (t.w.at === 0 && since < 900) { if (t.w.caption.title === "Off she goes.") since++; t.session.step(); }
  assert(since > 170 && since < 260, `${since} steps`);
});

test("a page has room for two things, or eight when the person wants a crowd", () => {
  const t = trip();
  t.put(page());
  t.run(6);
  t.put(...rock(600, 60));
  t.run(1.5);
  assert.equal(stage(t.w).room, 2, "what they draw does not count");
  t.put(drop({ count: 3, treasure: true, asked: true }));
  assert.equal(stage(t.w).room, 1, "a hunt is one thing");
  t.put({ type: "problem", text: "A wall", line: "A wall.", strokes: square, size: 200, tries: ["No."], asked: true });
  assert.equal(stage(t.w).room, 0);
  t.put({ type: "crowd", on: true }, drop(), drop(), drop());
  assert.equal(t.w.props.length, 8, "in a crowd nothing waits");
  assert.equal(stage(t.w).room, 3);
  t.put(page({ asked: true }));
  t.run(5);
  assert.equal(t.w.crowded, false, "only that page");
});

test("only things of the agent can be cleared, and never an open problem", () => {
  const t = trip();
  t.put(page());
  t.run(6);
  t.put(...rock(600, 60));
  t.run(1.5);
  t.put(drop({ asked: true }), { type: "problem", text: "A wall", line: "A wall.", strokes: square, size: 200, tries: ["No."], asked: true });
  t.put({ type: "clear", things: t.w.props.map((o) => o.id) });
  t.run(1);
  assert.deepEqual(t.w.props.map((o) => [o.by, o === t.w.problem!.prop]), [["human", false], ["agent", true]]);
  assert.equal(t.w.drawn.length, 2);
});

test("thunder and talks by itself keep out of each other's way", () => {
  for (const seed of [1, 2, 3]) {
    const t = trip(true, seed), old = trip(false, seed);
    for (const s of [t, old]) {
      s.run(1);
      s.run(90, () => { if (s.session.tick % 900 === 0) s.put(say(`Something happens for the ${s.session.tick}th time.`)); });
    }
    const count = (s: typeof t, type: string) => s.events.filter((e) => e.type === type).length;
    assert(count(t, "thunder") <= 1 && count(old, "thunder") > 4, `${count(t, "thunder")} against ${count(old, "thunder")}`);
    t.put(page());
    t.run(4);
    t.put(drop({ asked: true, form: "animal" }), drop({ asked: true, form: "animal", where: "behind" }), drop({ asked: true, form: "car" }));
    t.run(70);
    assert(count(t, "characters_met") <= 1);
    t.put({ type: "hush", seconds: 9 }, say("Nobody asked."));
    t.run(8);
    assert.notEqual(t.w.caption.title, "Nobody asked.");
  }
});

test("in a crowd they do not all make speeches, and a punchline leaves time for the line before it", () => {
  const t = trip();
  t.put(page({ crowded: true, asked: true }));
  t.run(6);
  t.put(say("Every tank fires at once now.", true), say("Nobody knows why."));
  t.run(2);
  assert.equal(t.w.caption.title, "Every tank fires at once now.");
  t.run(12);
  t.put({ type: "problem", text: "A wall", line: "A wall.", strokes: square, size: 200, tries: ["No."], asked: true });
  t.run(8);
  t.put({ type: "answer", use: "talk", outcome: "falls", works: true, line: "It is told a secret.", after: "It fell over." });
  const from = t.w.T;
  while ((t.w.caption.title as string) !== "It fell over." && t.w.T < from + 20) t.run(1 / 60);
  assert(t.w.T - from > 2.8 && t.w.T - from < 14, `${t.w.T - from}`);
});

test("all of it replays exactly, and older stories do not wait", () => {
  const t = trip();
  t.put(say("One.", true), say("Two."), page(), drop(), drop({ asked: true }), { type: "emote", emote: "heart" });
  t.run(14);
  t.put({ type: "clear", things: [t.w.props[0].id] });
  t.run(3);
  t.session.mark();
  const { session } = fingerprint(t.entries);
  assert.deepEqual([session.world.caption.title, session.world.hero!.x, session.world.props.length], [t.w.caption.title, t.w.hero!.x, t.w.props.length]);
  const old = trip(false);
  old.put(say("One."), say("Two."));
  assert.equal(old.w.caption.title, "Two.");
});
