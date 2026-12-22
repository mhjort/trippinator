import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { box, dist, length, oval, type Point, type Stroke, through } from "../src/engine/geometry.ts";
import { posed } from "../src/engine/hero.ts";
import { fillAt, filled, mirrored, smooth, taper, touched } from "../src/engine/paint.ts";
import { rig } from "../src/engine/rig.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
import { draw } from "./compare.ts";
import { drawings } from "./drawings.ts";

const line = (...p: Point[]): Stroke => ({ c: 0, p: through(...p) });
const circle = (x: number, y: number, r: number): Stroke => ({ c: 0, p: oval(x, y, r, r, 40) });
const area = (p: Point[]) => Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;

test("fill: one closed line, a ring, several lines, a gap, and outside", () => {
  const head = circle(300, 300, 80), eye = circle(280, 280, 10);
  assert.deepEqual(fillAt([head, eye], [320, 330]), { inside: 0 });
  assert.deepEqual(fillAt([head, eye], [280, 280]), { inside: 1 });
  assert.equal(fillAt([head], [500, 300]), null);
  assert.equal(fillAt([], [500, 300]), null);

  // A box of four lines whose corners do not quite meet.
  const sides = [line([100, 100], [190, 102]), line([200, 100], [201, 195]), line([198, 206], [104, 200]), line([97, 192], [96, 108])];
  const f = fillAt(sides, [150, 150]);
  assert(f && "patch" in f);
  assert(Math.abs(area(f.patch) - 10_000) < 1500, String(area(f.patch)));
  assert.equal(fillAt(sides.slice(1), [150, 150]), null, "with one side missing it runs out");
  // Another colour in the same place changes the patch instead of adding one.
  const once = filled(sides, f, 3);
  assert.deepEqual(fillAt(once, [120, 120]), { again: 4 });
  assert.equal(filled(once, { again: 4 }, 2).length, 5);

  // A belt splits the body in two, and only one half is filled.
  const belt = fillAt([head, line([215, 300], [385, 300])], [300, 340]);
  assert(belt && "patch" in belt && box([{ p: belt.patch }]).y > 290);
});

test("patches of colour are no limbs, but move with the lines around them", () => {
  const { stickFigure } = drawings, plain = rig(stickFigure);
  const shoe: Stroke = { c: 1, u: true, p: oval(360, 475, 8, 6, 12) }, belly: Stroke = { c: 2, u: true, p: oval(400, 200, 38, 38, 30) };
  const withColour = rig([...stickFigure, shoe, belly]);
  withColour.ss.slice(0, 6).forEach((s, i) => assert.deepEqual(s.seg.map((e) => e.kind), plain.ss[i].seg.map((e) => e.kind)));
  assert.equal(withColour.ss[6].seg[0].kind, "leg");
  assert.equal(withColour.ss[6].seg[0].ref, withColour.ss[4].seg[0]);
  assert.deepEqual(withColour.ss[7].seg, []);
});

test("smoothing takes out the tremble and keeps the corners", () => {
  const shaky = through([100, 100], [300, 100], [300, 300]).map(([x, y], i): Point => [x + (i % 3) - 1, y + ((i * 7) % 5) - 2]);
  const calm = smooth(shaky), corner: Point = [300, 100];
  assert(length({ p: calm }) < length({ p: shaky }) * 0.95);
  assert(calm.some((q) => dist(q, corner) < 6), "the corner should stay");
  assert.equal(calm.length, shaky.length);
  assert.deepEqual([calm[0], calm.at(-1)], [shaky[0], shaky.at(-1)]);
  const round = smooth(oval(200, 200, 60, 60, 60));
  assert.deepEqual(round[0], round.at(-1));
  assert(Math.abs(box([{ p: round }]).w - 120) < 4);
});

test("mirror: twins, joined halves, and things that are whole already", () => {
  assert.equal(mirrored(line([420, 200], [450, 250]), 500).length, 2);
  const [half, ...none] = mirrored({ ...line([500, 100], [440, 160], [502, 220]), w: through([500, 100], [440, 160], [502, 220]).map((_, i) => i) }, 500);
  assert.equal(none.length, 0);
  assert.equal(half.w!.length, half.p.length);
  assert(dist(half.p[0], half.p.at(-1)!) < 1);
  const b = box([half]);
  assert.deepEqual([b.x, b.r], [440, 560]);
  assert.equal(mirrored(circle(500, 200, 50), 500).length, 1);
  assert.equal(mirrored(line([500, 100], [501, 300]), 500).length, 1);
});

test("the eraser hits lines, also between their points and in a fast sweep", () => {
  const lines = [line([100, 100], [100, 200]), { c: 0, p: [[200, 100], [200, 200]] as Point[] }, line([300, 100], [300, 200])].map((s) => ({ p: s.p, half: 3 }));
  assert.deepEqual(touched(lines, [[60, 150], [240, 150]], 8), [0, 1]);
  assert.deepEqual(touched(lines, [[120, 150]], 8), []);
  assert.deepEqual(taper([1, 1, 1, 1, 1, 1]), [1, 1, 1, 1, 0.625, 0.25]);
});

function trip() {
  const entries: Entry[] = [], events: Record<string, unknown>[] = [];
  const session = new Session("t", { seed: 3, W: 1000, H: 700 }, (e) => {
    entries.push(JSON.parse(JSON.stringify(e)));
    if (e.kind === "event") events.push(e.event);
  });
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  return { session, w: session.world, entries, events, run, put: (...inputs: Input[]) => inputs.forEach((i) => session.input(i)) };
}
const rub = (...p: Point[]): Input[] => [{ type: "rub", p: [p[0]], phase: "start" }, ...p.slice(1).map((q): Input => ({ type: "rub", p: [q], phase: "move" }))];
const dab = (at: Point): Input[] => [...rub(at), { type: "rub", p: [at], phase: "tap" }];

test("undo and redo go through lines, fills and one sweep of the eraser", () => {
  const { w, put } = trip();
  put(...drawings.stickFigure.flatMap(draw), { type: "fill", c: 1, at: [400, 200] });
  assert.equal(w.strokes[0].in, 1);
  const full = JSON.stringify(w.strokes);
  put(...rub([340, 480], [400, 480], [470, 480]));
  assert.equal(w.strokes.length, 4, "both legs");
  put({ type: "undo" });
  assert.equal(JSON.stringify(w.strokes), full);
  put({ type: "redo" });
  assert.equal(w.strokes.length, 4);
  put(...dab([400, 200]));
  assert.equal(w.strokes[0].in, undefined, "a tap takes the colour away");
  put(...Array.from({ length: 20 }, (): Input => ({ type: "undo" })));
  assert.equal(w.strokes.length, 0);
  put(...draw(drawings.stickFigure[0]));
  assert(!w.canRedo, "a new line ends the redo");
});

test("fill and erase on the living character and on objects, and all of it replays", () => {
  const { session, w, entries, events, run, put } = trip();
  put(...drawings.stickFigure.flatMap(draw));
  put({ type: "down", c: 1, at: [380, 190], s: 2, w: 0.4, smooth: true }, { type: "move", p: [[390, 195], [400, 192], [410, 195]], w: [0.6, 0.9, 1.2] }, { type: "up", taper: true });
  assert.deepEqual(w.strokes[6].w, [0.4, 0.6, 0.9, 0.3]);
  put({ type: "go" });
  run(3);
  const h = w.hero!, at = (x: number, y: number): Point => [h.x + (x - h.B.cx) * h.k * h.face, h.y - h.bob + (y - h.B.b) * h.k];
  put({ type: "fill", c: 4, at: at(400, 215) });
  run(0.1);
  assert.equal(h.ss[0].in, 4);
  // The arm swings, so rub where it is now, not where it was drawn.
  const hand = posed(h, 2, w.T).at(-1)!;
  put(...rub(at(hand[0] + h.B.cx, hand[1] + h.B.b)));
  run(2);
  assert.equal(w.figure().length, 6, "one arm less");
  assert.deepEqual(events.filter((e) => e.type === "human_changed_character"), [{ type: "human_changed_character", strokes: 0, coloured: 1, erased: 1 }]);
  put(...rub(at(400, 240), at(400, 380), at(360, 480), at(440, 480), at(465, 325), at(400, 160)));
  assert(w.figure().length > 0, "somebody has to stay");
  run(2);

  put(...draw({ c: 0, p: through([850, 500], [850, 420], [920, 420], [920, 500], [850, 500]) }));
  run(3);
  const house = w.props[0];
  put({ type: "fill", c: 6, at: [house.x, house.y - 40] });
  assert.equal(house.ss[0].in, 6);
  assert.equal(w.drawn[0].ss[0].in, 6, "it should still be coloured after the origin replay");
  run(2);
  put(...rub([house.x - house.w / 2 - 20, house.y - 40], [house.x + house.w / 2 + 20, house.y - 40]));
  assert.equal(w.props.length, 0);
  assert.equal(w.drawn.length, 0);
  run(2);
  assert.deepEqual(events.filter((e) => e.type === "human_changed_object").map((e) => e.what), ["coloured", "erased"]);
  put({ type: "origin" });
  run(8);
  session.mark();
  const a = fingerprint(entries), b = fingerprint(entries);
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.session.world.hero, w.hero);
});

test("random scribbles with every tool never break the world", () => {
  const { w, run, put } = trip();
  let n = 7;
  const next = (max: number) => (n = (n * 48271) % 2147483647) % max, spot = (): Point => [next(1000), next(700)];
  for (let i = 0; i < 300; i++) {
    const kind = next(5);
    if (kind < 2) put({ type: "down", c: next(8), at: spot(), s: [0.5, 1, 2, 4][next(4)], ...(kind && { w: 0.5 }), smooth: !!next(2), ...(next(2) && { mirror: 500 }) }, { type: "move", p: through(spot(), spot(), spot()) }, { type: "up", taper: true });
    else if (kind === 2) put({ type: "fill", c: next(8), at: spot() });
    else if (kind === 3) put(...(next(2) ? rub(spot(), spot()) : dab(spot())));
    else put({ type: next(2) ? "undo" : "redo" });
    if (i === 100) put({ type: "go" });
    run(0.2);
    for (const s of [...w.strokes, ...w.figure().map((f) => f.s)]) assert(!s.w || s.w.length === s.p.length);
  }
  assert(w.hero && Number.isFinite(w.hero.x) && Number.isFinite(w.hero.k));
});
