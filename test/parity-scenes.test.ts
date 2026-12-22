import type { Point } from "../src/engine/geometry.ts";
import type { Input } from "../src/engine/world.ts";
import { compare, draw, rock, type Script, tap } from "./compare.ts";
import { drawings } from "./drawings.ts";

const yes: Input = { type: "yes" }, no: Input = { type: "no" };

// One loose frame: the original still draws the egg in the frame where it hatches.
const accept: Script = [[8, yes], [23, yes], [38, yes], [53, yes], [68, yes], [83, yes]];
compare("accepting every proposal", drawings.stickFigure, 95, accept, { looseFrames: 1 });
compare("accepting every proposal in the dark", drawings.animal, 95, accept, { dark: true, looseFrames: 1 });
compare("refusing every proposal", drawings.stickFigure, 60, [[8, no], [15, no], [22, no], [29, no], [36, no], [43, no]]);
compare("accepting and undoing", drawings.blob, 60, [[8, yes], [10, yes], [17, yes], [18, yes], [25, yes], [27, yes], [34, yes], [36, yes], [43, yes], [45, yes]]);
compare("too tall to jump, and poked", drawings.stickFigure, 20, [[3, ...rock(700, 330)], [12, ...tap([500, 520])], [15, ...tap([450, 530])]]);
// In the one frame where the drawing gets up, the original draws the strokes twice.
compare("origin replay, then starting over", drawings.stickFigure, 50, [
  [4, ...rock(620, 50)], [6, ...rock(300, 40)], [10, yes], [16, { type: "origin" }], [40, { type: "fresh" }],
  [41, ...drawings.blob.flatMap(draw)], [42, { type: "undo" }], [43, { type: "go" }],
], { looseFrames: 1 });
compare("reduced motion", drawings.stickFigure, 40, [[4, ...rock(620, 60)], [10, yes], [25, yes]], { calm: true, looseFrames: 1 });
compare("on a phone", drawings.blob.map((s) => ({ ...s, p: s.p.map(([x, y]): Point => [x * 0.38, y]) })), 35, [[8, yes], [23, yes]], { W: 380, H: 760, looseFrames: 1 });
