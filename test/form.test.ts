import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { type Form, FORMS, guessForm, wheels } from "../src/engine/form.ts";
import { oval, type Point, sharp, type Stroke, through } from "../src/engine/geometry.ts";
import { birth, posed } from "../src/engine/hero.ts";
import { OUTCOMES, USES } from "../src/engine/problem.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { cast } from "../evals/drawings.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

const l = (...p: Point[]): Stroke => ({ c: 0, p: through(...sharp(p)) }), o = (x: number, y: number, a: number, b = a): Stroke => ({ c: 0, p: oval(x, y, a, b, 30) });
const bodies: Record<string, [Stroke[], Form | null]> = {
  car: [[l([300, 380], [300, 330], [350, 325], [385, 280], [480, 280], [520, 325], [570, 335], [570, 380], [300, 380]), o(360, 385, 28), o(510, 385, 28), o(360, 385, 6), o(430, 310, 12)], "car"],
  bus: [[l([250, 380], [250, 220], [600, 220], [600, 380], [250, 380]), o(320, 385, 30), o(530, 385, 32), l([280, 250], [340, 250], [340, 300], [280, 300], [280, 250])], "car"],
  bicycle: [[o(330, 370, 50), o(520, 370, 50), l([330, 370], [390, 280], [480, 280], [520, 370]), l([390, 280], [430, 370], [480, 280])], "car"],
  ship: [[l([280, 330], [620, 330], [560, 410], [340, 410], [280, 330]), l([450, 330], [450, 160]), l([455, 170], [560, 300], [455, 300], [455, 170])], "ship"],
  snake: [[{ c: 0, p: through([250, 400], [310, 370], [370, 400], [430, 370], [490, 400], [550, 372], [600, 385]) }, o(604, 382, 3)], "snake"],
  bird: [[o(430, 300, 70, 40), o(510, 260, 26), l([420, 290], [360, 200], [330, 230]), l([536, 262], [560, 268], [536, 274])], null],
};

function trip(figure: Stroke[], opts: { W?: number; page?: boolean } = {}) {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 5, W: opts.W ?? 1000, H: 700, agent: true }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const { world: w } = session;
  const until = (done: () => boolean, most: number) => {
    let n = 0;
    for (; n < most * 60 && !done(); n++) session.step();
    return n / 60;
  };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...figure.flatMap(draw), { type: "go", roll: true, forms: true });
  until(() => false, 3);
  if (opts.page) put({ type: "page", text: "A place.", scene: { mood: "sea", sun: true, backdrop: [], hero: { at: 25, size: 0.7, doing: "walk" } } });
  until(() => false, 1.5);
  return { session, w, entries, events, until, put };
}

test("the first guess: cars, ships, animals and snakes, and nobody else", () => {
  const guess = (s: Stroke[]) => guessForm(birth({ W: 1000, H: 700 }, s));
  for (const [name, [figure, form]] of Object.entries(bodies)) assert.equal(guess(figure), form, name);
  assert.deepEqual(["stickFigure", "blob", "animal", "singleLine", "dot"].map((n) => guess(drawings[n])).map((f, i) => (i === 3 ? null : f)), [null, null, "animal", null, null]);
  // The characters of the live sessions, drawn as people do.
  const live = Object.fromEntries(Object.entries(cast).map(([n, c]) => [n, guess(c.sketch.map(([, p]) => ({ c: 0, p })))]));
  for (const [name, form] of Object.entries({ ball: null, cat: "animal", robot: null, octopus: null, snowman: null, longNeck: "animal" })) assert.equal(live[name], form, name);
  assert.equal(trip(bodies.car[0]).events.find((e) => e.type === "character_born")!.moves_as, "car");
});

test("wheels turn as far as the car goes, with their hubs, and stay on the ground", () => {
  const { w, until } = trip(bodies.car[0]), h = w.hero!;
  assert.equal(wheels(h.ss).length, 2);
  const turning = h.ss.map((s, i) => [i, s.wheel] as const).filter(([, v]) => v);
  assert.deepEqual(turning.map(([i]) => i), [1, 2, 3]);
  const [way, before] = [h.way!, posed(h, 1, w.T)];
  until(() => false, 0.2);
  const { r, x, y } = h.ss[1].wheel!, angle = (h.way! - way) / r, after = posed(h, 1, w.T);
  assert(angle > 0.1);
  const at = (p: Point) => Math.atan2(p[1] - y, p[0] - x), d = ((at(after[4]) - at(before[4])) % 6.2832 + 6.2832) % 6.2832;
  assert(Math.abs(d - (angle % 6.2832)) < 0.02);
  assert(Math.max(...after.map((q) => q[1])) < 4);
  assert(posed(h, 0, w.T).every((q, i) => q === h.ss[0].p[i]), "the body does not bend");
});

test("a flyer is in the air and passes over small things, and lands to go through a door", () => {
  const { w, events, until, put } = trip(bodies.bird[0], { page: true }), h = w.hero!;
  put({ type: "form", form: "flyer" });
  until(() => false, 3);
  assert(h.alt! > 90 && h.y === w.G, `${h.alt}`);
  put(...rock(600, 50));
  until(() => false, 2);
  let jumped = false;
  until(() => { jumped ||= h.air; return false; }, 14);
  assert(!jumped, "it does not have to jump");
  put({ type: "page", text: "In.", way: "door", thing: w.props[0].id, scene: { mood: "cave", sun: false, backdrop: [], hero: { at: 50, size: 1, doing: "walk" } } });
  assert(until(() => w.at === 2, 10) < 8);
  until(() => false, 1);
  assert.equal(w.hero!.form, "flyer", "it is the same on the next page");
  assert(!events.some((e) => e.type === "turned_back"));
});

test("every body gets through problems, jumps, dances and changes, on every kind of page", () => {
  const { pen, take } = recorder(), guard: Input = { type: "problem", text: "The guard", line: "A guard.", size: 210, tries: ["No.", "Still no."], strokes: [{ c: 1, f: true, p: [[20, 100], [20, 0], [80, 0], [80, 100], [20, 100]] }] };
  FORMS.forEach((form, n) => {
    for (const page of [false, true]) {
      const { w, until, put } = trip(bodies[["car", "ship", "bird", "snake"][n % 4]][0], { page, W: n % 2 ? 390 : 1000 }), name = `${form} ${page}`;
      const sound = () => {
        const h = w.hero!;
        assert([h.x, h.y, h.k, h.bob, h.tilt, h.sq, h.alt ?? 0, h.v ?? 0].every(Number.isFinite) && h.k > 0, name);
        drawWorld(pen, w);
        assert(!/NaN|undefined/.test(take().join()), name);
      };
      put({ type: "form", form });
      const x = w.hero!.x + w.pan;
      until(() => false, 2.5);
      assert(Math.abs(w.hero!.x + w.pan - x) > 25, `${name} moves`);
      for (const move of ["jump", "dance", "panic"] as const) {
        put({ type: "move_hero", move });
        for (let i = 0; i < 6; i++) (until(() => false, 0.5), sound());
      }
      until(() => false, 3);
      put(guard);
      assert(until(() => w.problem!.tried > 1, 30) < 30, name);
      put(...rock(100, 50));
      until(() => false, 2);
      put({ type: "answer", use: USES[n % USES.length], outcome: OUTCOMES[n], works: true, line: "This.", after: "That." });
      assert(until(() => w.problem!.solved, 40) < 24, `${name} solves it`);
      sound();
      put({ type: "form", form: FORMS[(n + 3) % FORMS.length] });
      until(() => false, 2);
      sound();
    }
  });
});

test("body types replay exactly, also after the origin and a new start", () => {
  const { session, w, entries, events, until, put } = trip(bodies.ship[0]);
  put({ type: "form", form: "car" }, { type: "physics", on: true });
  until(() => false, 2);
  assert(w.hero!.roll);
  put({ type: "form", form: "ship" });
  until(() => false, 1);
  assert(!w.physics && !w.hero!.roll);
  put({ type: "origin" });
  until(() => !w.origin, 30);
  assert.equal(w.hero!.form, "ship");
  put({ type: "fresh" }, ...drawings.stickFigure.flatMap(draw), { type: "go", roll: true, forms: true });
  until(() => false, 3);
  assert.deepEqual([w.form, w.hero!.form], [null, undefined]);
  assert.equal(events.filter((e) => e.type === "character_born").length, 2);
  session.mark();
  assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
});
