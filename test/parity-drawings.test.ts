import { drawings } from "./drawings.ts";
import { compare, rock } from "./compare.ts";

for (const [name, strokes] of Object.entries(drawings))
  compare(`${name} walks, dances and panics`, strokes, 24, [
    [4, ...rock(620, 60)], [9, { type: "act", act: "dance" }], [12, { type: "act", act: "panic" }], [18, { type: "act", act: "walk" }],
  ]);
