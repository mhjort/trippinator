import assert from "node:assert/strict";
import { test } from "node:test";
import { box, inside, oval } from "../src/engine/geometry.ts";
import { World } from "../src/engine/world.ts";
import { puff } from "../src/stage/puff.ts";
import { inputs, samples } from "./samples.ts";

const born = (name: string) => {
  const w = new World({ seed: 7, W: 1000, H: 700 });
  for (const i of inputs(samples[name])) w.apply(i);
  w.apply({ type: "go", forms: true });
  return w.hero!.ss;
};

test("every drawing gets a body that keeps its outline, and always the same one", () => {
  for (const name of Object.keys(samples)) {
    const ss = born(name), { bodies, wires } = puff(ss);
    assert(bodies.length + wires.length > 0, name);
    for (const b of bodies) {
      const { xy, z, normal, tri } = b.skin, line = box([ss[b.n]]), skin = box([{ p: xy }]);
      assert([...xy.flat(), ...z, ...normal.flat(), b.off].every(Number.isFinite), `${name}: no holes in the numbers`);
      assert(tri.every((i) => i < xy.length) && z.every((v) => v >= 0), name);
      // Straight on, it is as large as it was drawn.
      const near = Math.max(line.w, line.h) * 0.1 + 1;
      for (const k of ["x", "y", "r", "b"] as const) assert(Math.abs(line[k] - skin[k]) < near, `${name}, stroke ${b.n}: ${k} ${line[k]} became ${skin[k]}`);
      assert(Math.max(...z) > 0, `${name}: it is not flat`);
    }
    for (const l of wires) assert([...l.z, ...l.r].every(Number.isFinite) && l.r.every((r) => r > 0) && l.at.length === l.z.length, name);
    assert.deepEqual(puff(ss), { bodies, wires }, name);
  }
});

test("eyes lie on the face, on both sides, and wheels stand beside the car", () => {
  const blob = puff(born("blob")), face = blob.bodies.find((b) => b.n === 0)!, eyes = blob.bodies.filter((b) => b.n);
  assert.equal(eyes.length, 2);
  for (const e of eyes) assert(e.twice && !e.contour && Math.min(...e.skin.z) > Math.max(...face.skin.z) * 0.6);
  const ss = born("car"), wheels = puff(ss).bodies.filter((b) => ss[b.n].wheel && b.off);
  assert.equal(wheels.length, 2);
  assert(wheels.every((b) => b.twice && b.off > 5));
});

test("a scribble has no inside, but an outline with a gap has", () => {
  assert.equal(puff(born("singleLine")).bodies.length, 0);
  const ss = born("open outline"), body = puff(ss).bodies.find((b) => b.n === 0)!;
  assert(body.skin.xy.filter((q) => inside(q, ss[0].p)).length > body.skin.xy.length * 0.8);
});

test("a filled shape and its outline are one body, however they are drawn", () => {
  const plain = { seg: [] }, ring = oval(0, 0, 60, 40, 40), a = { c: 2, f: true, p: ring, ...plain }, b = { c: 0, p: ring, ...plain };
  for (const [ss, fill, line] of [[[a, b], 0, 1], [[b, a], 1, 0], [[a, { ...b, p: oval(0, 0, 63, 42, 40) }], 0, 1]] as const) {
    const { bodies, wires } = puff([...ss]);
    assert.deepEqual([bodies.length, wires.length], [1, 0]);
    assert.deepEqual([bodies[0].colour, bodies[0].line], [ss[fill].c, line]);
  }
  // Two colours of nearly the same size lie on one another, and never cross.
  const { bodies } = puff([a, { ...a, c: 3, p: oval(0, 0, 57, 38, 40) }]);
  assert.equal(bodies.length, 2);
  const [low, high] = bodies.map((e) => Math.max(...e.skin.z));
  assert(high > low);
});
