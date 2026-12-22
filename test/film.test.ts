import assert from "node:assert/strict";
import { test } from "node:test";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { check, type Film, filmLength, FPS, lengthOf, refused, type Scene } from "../src/film/film.ts";
import { material } from "../src/film/material.ts";
import { cues, shootScene } from "../src/film/shoot.ts";
import { type Moment, tell } from "../src/film/telling.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const idea = { id: "p1", pitch: "A second moon", anchor: "sky" as const, code: "({ ghost() {}, on() {}, step() {}, draw() {} })" };
/** A small session: a drawing, a problem at which it fails, a cake that is taken back, and an answer. */
function played() {
  const entries: Entry[] = [], session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true }, (e) => entries.push(JSON.parse(JSON.stringify(e))));
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i)), wait = (s: number) => { for (let i = 0; i < s * 60; i++) session.step(); };
  put(...drawings.stickFigure.flatMap(draw), { type: "go", roll: true, forms: true, lively: true, acts: true, company: true });
  wait(3);
  session.input({ type: "say", line: "He owes a goose." }, "agent");
  session.input({ type: "problem", text: "The goose", line: "A goose.", size: 100, tries: ["He bowed.", "He bowed lower."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 20], [80, 20], [80, 100], [20, 100]] }] }, "agent");
  wait(8);
  const back = session.mark();
  put(...drawings.stickFigure.slice(0, 2).flatMap(draw), { type: "done" });
  wait(3);
  session.mark();
  session.goTo(back, () => ({ back: true, what: "a drawing", things: [2], page: 1, problem: "The goose" }));
  wait(1);
  put({ type: "talk", text: "geese like him" });
  wait(5);
  session.mark();
  const at = (type: string) => entries.find((e) => e.kind === "event" && e.event.type === type)!.n;
  return { entries, session, at };
}
const { entries, session, at } = played();
const film = (scenes: Partial<Scene>[]): Film => ({ title: "Goose", tone: "hushed", look: "nature", credits: [], scenes: scenes.map((s) => ({ lines: [], ...s })) as Scene[] });
const good = () => film([
  { kind: "title", text: "Goose" }, { kind: "drawing", seconds: 9, lines: ["It began with a circle."] }, { kind: "clip", at: at("problem_tried"), seconds: 10 }, { kind: "interview", at: at("problem_tried"), on: "character", text: "He", lines: ["I bowed."], seconds: 8 },
  { kind: "undone", at: at("object_drawn"), seconds: 9 },
]);

test("a stored session is told again by a hand, and comes out as it was", () => {
  let last: Moment | undefined, pencil = 0, words = 0, rewinds = 0;
  const { pen, take } = recorder();
  for (const m of tell(entries, null)) {
    if ("rewind" in m) { rewinds++; continue; }
    if (m.pencil) pencil++;
    if (m.typing) words++;
    last = m;
  }
  assert.equal(rewinds, 1);
  assert(pencil > 40 && words > 14, `${pencil} ${words}`);
  drawWorld(pen, last!.w);
  const told = take();
  drawWorld(pen, replay(entries).session.world);
  assert.equal(Math.abs(told.length - take().length) < 40, true);
  assert.equal(last!.w.problem?.text, session.world.problem?.text);
});

test("somebody who draws slowly is not slower in the film", () => {
  const [start, ...rest] = entries, slow = [start, ...rest.flatMap((e) => (e.kind === "input" && e.input.type === "move" ? e.input.p.map((p) => ({ ...e, input: { type: "move", p: [p] } }) as Entry) : [e]))];
  const count = (all: Entry[]) => [...tell(all, null)].length;
  assert(Math.abs(count(slow) - count(entries)) < 40, `${count(slow)} ${count(entries)}`);
  const from = entries.find((e) => e.n === at("problem_tried"))!.tick, all = tell(entries, null, { from, endless: true });
  assert((all.next().value as Moment).w.T * 60 >= from - 1);
  all.return();
});

test("a film is checked: the drawing, a failure, a refused idea, real moments and its length", () => {
  assert.deepEqual(check(good(), entries), []);
  const without = (kind: string) => ({ ...good(), scenes: good().scenes.filter((s) => s.kind !== kind) });
  assert.match(check(without("drawing"), entries).join(), /exactly one drawing/);
  assert.match(check(without("clip"), entries).join(), /failure is missing/);
  assert.match(check(film([{ kind: "drawing" }]), entries).join(), /seconds long/);
  assert.match(check({ ...good(), scenes: [...good().scenes, { kind: "clip", lines: [], at: 99999 }] }, entries).join(), /number of a moment/);
  assert.match(check({ ...good(), scenes: [...good().scenes, { kind: "undone", lines: [], at: at("problem_set") + 9999 }] }, entries).join(), /number of a moment/);
  assert.match(check({ ...good(), scenes: [...good().scenes, { kind: "deleted", lines: [], idea: "p7" }] }, entries).join(), /there is none/);
  const offered = [...entries, { kind: "event", run: "t", n: 9001, tick: 9999, author: "world", event: { type: "proposal_offered", id: idea.id, pitch: idea.pitch } }, { kind: "event", run: "t", n: 9002, tick: 9999, author: "world", event: { type: "proposal_refused", id: idea.id, pitch: idea.pitch } }] as Entry[];
  assert.deepEqual(refused(offered), ["p1"]);
  assert.match(check(good(), offered).join(), /deleted scene is missing.*p1/);
});

test("every scene has as many pictures as its length says, and the sound knows when they begin", () => {
  for (const look of ["nature", "silent", "crime"] as const) {
    const f = { ...good(), look };
    let t = 0;
    const starts = cues(f).filter((c) => c.what === "scene").map((c) => c.at);
    f.scenes.forEach((s, i) => {
      assert(Math.abs(starts[i] - t) < 0.001);
      t += Math.round(lengthOf(s, look).whole * FPS) / FPS;
      if (s.kind === "undone") return; // needs a browser for its small pictures
      const n = [...shootScene(f, s, entries, null, i)].length;
      assert(Math.abs(n - Math.round(lengthOf(s, look).whole * FPS)) <= 1, `${look} ${s.kind} ${n} ${lengthOf(s, look).whole * FPS}`);
    });
    assert(Math.abs(filmLength(f) - t - 6) < 0.001);
  }
  const cut = good();
  cut.scenes[0].cut = true;
  assert(filmLength(cut) < filmLength(good()));
});

test("the documentarian reads what happened, also in the version that was taken back", () => {
  const text = material(entries, [{ kind: "story", add: [{ kind: "joke", text: "The goose is his aunt" }] }]);
  assert.match(text, /the book says: "He owes a goose\."/);
  assert.match(text, /\[other version\] object_drawn/);
  assert.match(text, /THE PERSON TOOK BACK a drawing/);
  assert.match(text, /the person says: "geese like him"/);
  assert.match(text, /The goose is his aunt/);
});
