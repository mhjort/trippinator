// Drawings as people make them, also careless ones.
import { cast } from "../evals/drawings.ts";
import { drawings } from "./drawings.ts";
import { jitter, oval, type Point, type Stroke, through } from "../src/engine/geometry.ts";
import type { Input } from "../src/engine/world.ts";

const PENS = { Ink: 0, Red: 1, Blue: 2, White: 3 };
/** A hand that is not steady. */
const shaky = (p: Point[], n: number, by = 7): Point[] => p.map((q, i) => [q[0] + jitter(Math.floor(i / 4), n) * by, q[1] + jitter(Math.floor(i / 4), n + 5) * by]);
const s = (p: Point[], c = 0): Stroke => ({ c, p });
const of = (name: string) => cast[name].sketch.map(([pen, p]): Stroke => s(p, PENS[pen]));
const arc = (x: number, y: number, a: number, b: number, from: number, to: number) => Array.from({ length: 50 }, (_, i): Point => { const t = from + (i / 49) * (to - from); return [x + Math.cos(t) * a, y + Math.sin(t) * b]; });

type Sample = { strokes: Stroke[]; fills?: [c: number, at: Point][] };
export const samples: Record<string, Sample> = {
  ...Object.fromEntries(["cat", "car", "ship", "bird", "robot", "octopus", "snowman", "longNeck", "ball"].map((n) => [n, { strokes: of(n) }])),
  "cat, coloured": { strokes: of("cat"), fills: [[4, [400, 330]], [4, [530, 285]]] },
  "robot, coloured": { strokes: of("robot"), fills: [[2, [450, 330]], [3, [435, 240]]] },
  ...Object.fromEntries(Object.entries(drawings).map(([n, strokes]) => [n, { strokes }])),
  "shaky child's drawing": {
    strokes: [
      s(shaky(arc(420, 210, 75, 62, -1.4, 5.1), 1)), s(shaky(arc(425, 370, 58, 100, -1.7, 4.8), 2), 1), s(oval(395, 200, 9, 11, 14)), s(oval(445, 196, 13, 12, 14)),
      s(shaky(through([385, 232], [415, 250], [455, 230]), 3, 4)), s(shaky(through([372, 330], [300, 300], [285, 260]), 4)), s(shaky(through([478, 330], [540, 370], [560, 350]), 5)),
      s(shaky(through([395, 462], [385, 550], [360, 552]), 6)), s(shaky(through([450, 465], [462, 550], [490, 548]), 7)),
      s(shaky(through([370, 165], [350, 120], [385, 150], [390, 105], [415, 145], [435, 100], [450, 146], [480, 115], [475, 160]), 8, 4), 1),
    ],
  },
  "open outline": { strokes: [s(shaky(arc(420, 300, 120, 90, 0.5, 5.6), 3)), s(oval(400, 280, 6, 6, 8)), s(through([380, 385], [375, 470])), s(through([450, 388], [458, 470]))] },
};

/** The same as a person's hand would send. */
export function inputs({ strokes, fills = [] }: Sample): Input[] {
  return [
    ...strokes.flatMap((t): Input[] => [{ type: "down", c: t.c, at: t.p[0] }, { type: "move", p: t.p.slice(1) }, { type: "up" }]),
    ...fills.map(([c, at]): Input => ({ type: "fill", c, at })),
  ];
}
