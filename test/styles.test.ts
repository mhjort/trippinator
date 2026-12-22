import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../scripts/replay.ts";
import { drawPicture } from "../src/engine/picture.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, Session } from "../src/engine/session.ts";
import { LOOKS, STYLE_NOTES, STYLES } from "../src/engine/styles.ts";
import type { Input } from "../src/engine/world.ts";
import { draw, rock } from "./compare.ts";
import { drawings } from "./drawings.ts";
import { recorder } from "./recorder.ts";

function trip() {
  const entries: Entry[] = [];
  const session = new Session("t", { seed: 5, W: 1000, H: 700, agent: true }, (e) => entries.push(JSON.parse(JSON.stringify(e))));
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) session.step(); };
  const put = (...inputs: Input[]) => inputs.forEach((i) => session.input(i));
  put(...drawings.stickFigure.flatMap(draw), { type: "go" });
  run(3);
  put(...rock(500, 60));
  run(1.5);
  return { session, w: session.world, entries, run, put };
}
const page = (style?: (typeof STYLES)[number]): Input => ({
  type: "page", text: "Elsewhere.", style,
  scene: { mood: "forest", sun: true, backdrop: [{ c: 5, f: true, p: [[10, 80], [30, 20], [50, 80], [10, 80]] }], hero: { at: 40, size: 1, doing: "walk" } },
});

test("every style draws every kind of page, and has its own lettering", () => {
  const seen = new Set<string>(), { w, run, put } = trip(), { pen, take } = recorder();
  for (const scene of [false, true]) {
    if (scene) put(page());
    run(3);
    for (const style of STYLES) {
      put({ type: "style", style });
      run(0.4);
      drawWorld(pen, w); // in the middle of the change
      run(2);
      assert.equal(w.restyle, null);
      drawWorld(pen, w);
      const calls = take().join();
      assert(!/NaN|undefined/.test(calls), style);
      if (!scene) seen.add(calls);
    }
  }
  assert.equal(seen.size, STYLES.length);
  assert.equal(new Set(STYLES.map((s) => LOOKS[s].font[0])).size, STYLES.length);
  assert.deepEqual(Object.keys(STYLE_NOTES), [...STYLES]);
});

test("a style belongs to its page, stays until it is changed, and replays exactly", () => {
  const { session, w, entries, run, put } = trip();
  put({ type: "style", style: "ink" });
  run(2);
  put(page("neon"));
  run(3);
  assert.deepEqual([w.style, w.dark], ["neon", true]);
  put({ type: "leaf", to: 0 });
  run(3);
  assert.equal(w.style, "ink");
  put(page());
  run(3);
  assert.equal(w.style, "ink", "the next page looks like the one before");
  session.mark();
  assert.equal(fingerprint(entries).hash, fingerprint(entries).hash);
  assert.equal(fingerprint(entries).session.world.style, "ink");
});

test("the agent sees the person's drawing as they drew it, whatever the style", () => {
  const { w, run, put } = trip(), a = recorder(), b = recorder();
  drawPicture(a.pen, w, "character");
  put({ type: "style", style: "chalk" });
  w.restyle = null;
  drawPicture(b.pen, w, "character");
  assert.deepEqual(b.take(), a.take());
  run(1);
});
