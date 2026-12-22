import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Stroke } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { rig } from "../src/engine/rig.ts";
import { type Entry, replay, Session } from "../src/engine/session.ts";
import type { Input } from "../src/engine/world.ts";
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
