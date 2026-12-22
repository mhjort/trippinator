// Saved drawings for the rig, as a person would draw them on a 1000 x 700 page.
import { oval, type Point, type Stroke, through } from "../src/engine/geometry.ts";

const s = (p: Point[], c = 0): Stroke => ({ c, p });

export const drawings: Record<string, Stroke[]> = {
  stickFigure: [
    s(oval(400, 200, 40, 40, 40)),
    s(through([400, 240], [402, 380])),
    s(through([398, 280], [340, 330])),
    s(through([404, 286], [465, 325])),
    s(through([402, 380], [360, 480])),
    s(through([402, 380], [445, 482])),
  ],
  blob: [s(oval(420, 300, 110, 80, 60), 1), s(oval(390, 280, 5, 5, 8)), s(oval(450, 280, 5, 5, 8))],
  animal: [
    s(oval(450, 320, 120, 50, 60), 2),
    s(oval(590, 270, 35, 30, 36), 2),
    s(through([370, 350], [365, 430])),
    s(through([410, 362], [412, 432])),
    s(through([490, 362], [488, 430])),
    s(through([530, 350], [536, 431])),
    s(through([335, 310], [290, 260])),
    s(through([580, 242], [575, 205], [590, 240])),
  ],
  singleLine: [s(through([300, 200], [420, 260], [380, 340], [500, 420]))],
  dot: [s([[400, 300]])],
  chaos: Array.from({ length: 14 }, (_, i) =>
    s(through(...Array.from({ length: 6 }, (_, j): Point => [200 + ((i * 97 + j * 211) % 450), 120 + ((i * 53 + j * 167) % 380)])), i % 4),
  ),
};
