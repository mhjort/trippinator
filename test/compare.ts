// "It feels the same as the prototype": the port must make the same drawing calls as the original, frame by frame.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Point, seeded, type Stroke } from "../src/engine/geometry.ts";
import { drawWorld } from "../src/engine/render.ts";
import { type Input, World } from "../src/engine/world.ts";
import { through } from "./drawings.ts";
import { runPrototype } from "./prototype.ts";
import { recorder } from "./recorder.ts";

const MS = 15.625; // 1/64 s adds up without rounding, so both clocks agree exactly

export type Script = [seconds: number, ...inputs: Input[]][];
/** Both pages round the pen position to 0.1 pixels. */
const penAt = (q: Point): Point => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10];
export const draw = (s: Stroke): Input[] => {
  const [at, ...p] = s.p.map(penAt);
  return [{ type: "down", c: s.c, at }, { type: "move", p }, { type: "up" }];
};
export const rock = (x: number, height: number): Input[] => draw({ c: 2, p: through([x, 560], [x + 20, 560 - height], [x + 60, 560 - height], [x + 80, 560]) });
export const tap = (at: Point): Input[] => [{ type: "down", c: 0, at }, { type: "up" }];

export function compare(name: string, strokes: Stroke[], seconds: number, script: Script, o: { W?: number; H?: number; dark?: boolean; calm?: boolean; looseFrames?: number } = {}) {
  test(name, () => {
    const { W = 1000, H = 700, dark = false, calm = false, looseFrames = 0 } = o;
    const old = runPrototype({ W, H, dark, calm, random: seeded(7) });
    const world = new World({ seed: 7, W, H, dark, calm });
    const { pen, take } = recorder();
    const plan: Script = [[0.5, ...strokes.flatMap(draw)], [1, { type: "go" }], ...script];
    let loose = 0, live = 0;
    for (let i = 1; i <= seconds * 64; i++) {
      while (plan.length && plan[0][0] * 64 < i)
        for (const input of plan.shift()!.slice(1) as Input[]) {
          old.input(input);
          world.apply(input);
        }
      const was = old.step(MS);
      world.step(MS / 1000);
      drawWorld(pen, world);
      const now = take();
      const at = `${name}, ${(i / 64).toFixed(2)} s`;
      // The original clears the page and lets the paper show through; the port paints the paper.
      const clean = (calls: string[]) => calls.filter((c) => !/^(clearRect|setTransform)/.test(c));
      const [a, b] = [clean(was.calls), clean(now.slice(1))];
      if (a.join("\n") !== b.join("\n")) {
        const k = a.findIndex((c, j) => c !== b[j]);
        assert(++loose <= looseFrames, `${at}: call ${k} differs\n  prototype ${a[k]}\n  port      ${b[k]}\n  (${a.length} and ${b.length} calls)`);
      }
      assert.deepEqual(world.caption, was.caption, at);
      assert.deepEqual(world.tip && [world.tip.text, world.tip.at[0] + "px", world.tip.at[1] + "px"], was.tip, at);
      if (world.hero?.state === "live") live++;
    }
    assert(live > 60, "the character should come alive");
    assert.equal(plan.length, 0, "the whole script should have run");
  });
}
