import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import type { Point, Stroke } from "../src/engine/geometry.ts";
import { stage } from "../src/engine/pace.ts";
import { summary } from "../src/engine/picture.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { FORMS } from "../src/engine/form.ts";
import { drawWorld } from "../src/engine/render.ts";
import { draw } from "./compare.ts";
import { recorder } from "./recorder.ts";
import { drawings } from "./drawings.ts";

const l = (...p: Point[]): Stroke => ({ c: 1, p });
/** As somebody drew it: one line, open at the top left. */
const boat = [l([40, 420], [70, 500], [270, 500], [320, 410]), l([50, 425], [180, 428], [320, 410])];
const horse: Stroke[] = [{ c: 6, f: true, p: [[15, 45], [70, 45], [85, 15], [98, 25], [85, 60], [15, 65], [15, 45]] }, l([22, 62], [22, 100]), l([32, 62], [32, 100]), l([68, 62], [68, 100]), l([78, 62], [78, 100])];
const bird: Stroke[] = [{ c: 2, f: true, p: [[5, 60], [50, 50], [95, 60], [50, 80], [5, 60]] }];
const page = (o: object = {}): Input => ({ type: "page", text: "The sea.", scene: { mood: "day", sun: true, backdrop: [], hero: { at: 40, size: 1, doing: "walk" } }, ...o });
const drop = (strokes: Stroke[], form: string, o: object = {}): Input => ({ type: "drop", strokes, size: 200, where: "ahead", form, asked: true, ...o }) as Input;
const ride = (o: object = {}): Input => ({ type: "interact", how: "ride", asked: true, ...o }) as Input;
function trip(rides = true) {
  const entries: Entry[] = [], session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true }, (e) => entries.push(JSON.parse(JSON.stringify(e))));
  const run = (seconds: number, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { session.step(); each(); } };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go", lively: true, forms: true, acts: true, company: true, roams: true, paced: true, ...(rides && { rides }) });
  run(3);
  return { session, get w() { return session.world; }, entries, run, put };
}
/** Are they together, and does the character stand or sit where it should? */
function together(t: ReturnType<typeof trip>) {
  const { riding: r, hero: h, W } = t.w;
  assert(r && h, "it rides");
  const o = r.thing;
  assert(Math.abs(o.x - h.x) < o.w * 0.4 * (o.k ?? 1), "in the same place");
  assert(h.y < t.w.G - (r.hull ? -0.1 : 5), "above the ground");
  if (!t.w.deep) assert(h.x > 0 && h.x < W); // in the depth there is more room
}

test("a boat that somebody drew carries the character, across the pages, until it gets off", () => {
  const t = trip();
  t.put(page({ asked: true }));
  t.run(9);
  t.put(...boat.flatMap(draw), { type: "done" });
  t.run(1);
  const id = t.w.props.at(-1)!.id;
  assert.equal(t.w.props.at(-1)!.by, "human");
  t.put(ride({ thing: id, form: "ship" }));
  t.run(8);
  together(t);
  assert(t.w.riding!.hull, "it stands inside");
  assert.equal(summary(t.w).character!.rides, `on thing ${id}`);
  const xs = new Set<number>();
  t.run(12, () => { together(t); xs.add(Math.round(t.w.hero!.x / 40)); });
  assert(xs.size > 5, "and they travel");
  t.put({ type: "clear", things: [id] });
  t.put(page({ asked: true, alone: true, text: "Another sea." }));
  t.run(8);
  assert.equal(t.w.at, 2);
  together(t);
  assert.equal(t.w.riding!.thing.id, id, "also when nobody else comes along");
  t.put({ type: "leaf", to: 1 });
  t.run(2);
  together(t);
  t.put({ type: "leaf", to: 2 });
  t.run(2);
  t.put({ type: "interact", how: "get_off", asked: true });
  t.run(3);
  assert.equal(t.w.riding, null);
  assert.equal(Math.round(t.w.hero!.y), t.w.G);
  assert(!t.w.props.find((o) => o.id === id)!.held, "the boat is still there");
  assert.equal(fingerprint(t.entries).hash, fingerprint(t.entries).hash);
});

test("one sits on a horse, which jumps, and flies on a bird", () => {
  for (const [strokes, form] of [[horse, "animal"], [bird, "flyer"]] as const) {
    const t = trip();
    t.put(page({ asked: true }));
    t.run(9);
    t.put(drop(strokes as Stroke[], form, { ride: true }));
    t.run(9);
    together(t);
    assert.equal(t.w.hero!.sits, 1);
    assert.equal(t.w.riding!.hull, null);
    if (form === "flyer") assert(t.w.hero!.y < t.w.G - 100, "in the air");
    t.put({ type: "drop", strokes: [{ c: 1, f: true, p: [[10, 100], [10, 20], [90, 20], [90, 100], [10, 100]] }], size: 50, where: "ahead", asked: true });
    t.run(15, () => together(t));
  }
});

test("sit on a boat means to get in, and the director leaves it alone", () => {
  const t = trip();
  t.put(page({ asked: true }));
  t.run(9);
  t.put({ type: "drop", strokes: bird, size: 200, where: "ahead", form: "ship" });
  t.run(9);
  t.put({ type: "interact", how: "sit", thing: t.w.props[0].id, asked: true });
  t.run(8);
  together(t);
  assert.equal(stage(t.w).things[0].asked, true);
  // It may talk, rest and be glad on board.
  t.put({ type: "interact", how: "rest", asked: true });
  t.run(6);
  t.put({ type: "act", act: "dance" });
  t.run(3, () => together(t));
});

test("it rides past a problem and stays on, and goes through a door without the boat getting lost", () => {
  const t = trip();
  t.put(page({ asked: true }));
  t.run(9);
  t.put(drop(horse, "animal"));
  t.run(2);
  const id = t.w.props[0].id;
  t.put({ type: "problem", text: "A wall", line: "A wall.", strokes: bird, size: 200, tries: ["No."], asked: true });
  t.run(8);
  t.put({ type: "answer", thing: id, use: "ride", outcome: "falls", works: true, line: "Over it.", after: "Done." });
  t.run(24);
  assert(t.w.problem!.solved);
  together(t);
  t.put(drop([l([20, 100], [20, 0], [80, 0], [80, 100])], "biped", { form: undefined }));
  t.run(2);
  const door = t.w.props.at(-1)!.id;
  t.put(page({ asked: true, way: "door", thing: door, text: "Inside." }));
  t.run(14);
  assert.equal(t.w.at, 2);
  together(t);
  assert.equal(t.w.riding!.thing.id, id);
});

test("it gets on as soon as it can, on a popped-up page too", () => {
  const t = trip();
  t.put(page({ asked: true, deep: true }), drop(boat.map((s) => ({ ...s, p: s.p.map(([x, y]): Point => [(x - 30) / 3, y / 5]) })), "ship", { ride: true }));
  t.run(14);
  together(t);
  assert(Math.abs((t.w.riding!.thing.z ?? 0) - (t.w.hero!.z ?? 0)) < 5);
  t.run(10, () => together(t));
});

test("everybody can ride on everything, and it can be drawn at any time", () => {
  const { pen, take } = recorder();
  for (const me of FORMS) for (const [n, form] of FORMS.entries()) {
    const t = trip(), name = `${me} on ${form}`;
    t.put(page({ asked: true, deep: n % 2 === 0 }));
    t.run(6);
    t.put({ type: "form", form: me }, drop(n % 3 ? horse : bird, form, { size: 40 + n * 20 }));
    t.run(2);
    t.put(ride({ thing: t.w.props[0].id }));
    t.run(10, () => { if (t.session.tick % 40 === 0) (drawWorld(pen, t.w), assert(!/NaN|undefined/.test(take().join()), name)); });
    assert(t.w.riding, name);
    together(t);
    assert(t.w.hero!.y - t.w.hero!.h * t.w.hero!.k > -20, `${name}: the head is on the page`);
  }
});

test("old stories know nothing of it", () => {
  const t = trip(false);
  t.put(page({ asked: true }));
  t.run(9);
  t.put(drop(horse, "animal", { ride: true }), ride());
  t.run(9);
  assert.equal(t.w.riding, null);
});
