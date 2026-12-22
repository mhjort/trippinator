// Ready-made art styles. A style changes how everything is drawn, never what was drawn.
type RGB = [number, number, number];

export const STYLES = ["scribble", "ink", "watercolour", "linocut", "chalk", "blueprint", "comic", "papercut", "neon"] as const;
export type Style = (typeof STYLES)[number];

/** For the agent: what each looks like, and which stories it suits. */
export const STYLE_NOTES: Record<Style, string> = {
  scribble: "bright marker on coloured paper. Silly, everyday, anything goes",
  ink: "black pen and hatching on cream paper. Mystery, crime, bureaucracy, gothic, old books",
  watercolour: "soft washes and thin lines. Tender, dreamy, nature, longing, childhood",
  linocut: "heavy black, few colours, carved marks. Folk tale, myth, revolution, storms, the sea",
  chalk: "chalk on a blackboard. School, science, memories, plans that will fail, ghosts",
  blueprint: "white lines on blue with a grid. Machines, inventions, heists, buildings, space travel",
  comic: "bold lines and printed dots. Action, heroes, villains, chases, big feelings",
  papercut: "cut paper with shadows. Fairy tale, theatre, toys, small worlds, winter",
  neon: "glowing tubes in the dark. City nights, music, dance, robots, the future",
};

/** Seconds that a change of style takes. */
export const RESTYLE = 1.3;

interface Look {
  /** Line width and tremble compared to the marker. */
  width: number;
  shake: number;
  /** Font, and its size compared to the usual one. */
  font: [name: string, size: number];
  fill: "flat" | "hatch" | "wash" | "carved" | "dots" | "shadow" | "glow";
  /** The board is dark whatever the time of day. */
  dark?: true;
  recolour: (c: RGB, role: "paper" | "ground" | "pen" | "ink", dark: boolean) => RGB;
}

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const grey = (c: RGB): RGB => {
  const v = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return [v, v, v];
};
const nearest = (c: RGB, all: RGB[]) => all.reduce((a, b) => (Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) < Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) ? b : a));
const board = (paper: RGB, ground: RGB, chalk: RGB, k: number): Look["recolour"] => (c, role) =>
  role === "paper" ? paper : role === "ground" ? mix(ground, c, 0.12) : role === "ink" ? chalk : mix(c, chalk, k);

const BLOCK: RGB[] = [[196, 52, 40], [222, 160, 44], [44, 98, 104], [30, 26, 28], [244, 232, 208]];

export const LOOKS: Record<Style, Look> = {
  scribble: { font: ["Patrick Hand", 1], width: 1, shake: 1, fill: "flat", recolour: (c) => c },
  ink: {
    font: ["Special Elite", 0.8], width: 0.62, shake: 0.8, fill: "hatch",
    recolour: (c, role, dark) =>
      role === "paper" ? mix(c, dark ? [26, 27, 34] : [246, 238, 220], 0.88) : role === "ground" ? mix(grey(c), dark ? [48, 48, 58] : [222, 210, 186], 0.75) : role === "pen" ? mix(c, grey(c), 0.45) : c,
  },
  watercolour: {
    font: ["Caveat", 1.12], width: 0.5, shake: 0.6, fill: "wash",
    recolour: (c, role, dark) => (role === "paper" ? mix(c, dark ? [52, 62, 104] : [253, 249, 241], 0.68) : role === "ground" ? mix(c, dark ? [70, 80, 120] : [250, 244, 232], 0.42) : role === "ink" && !dark ? [66, 58, 72] : c),
  },
  linocut: {
    font: ["Caesar Dressing", 0.95], width: 1.5, shake: 0.45, fill: "carved",
    recolour: (c, role, dark) => (role === "paper" ? (dark ? [32, 28, 34] : [242, 229, 203]) : role === "ink" ? c : nearest(c, role === "ground" ? BLOCK.slice(0, 3) : BLOCK)),
  },
  chalk: { font: ["Cabin Sketch", 0.92], width: 0.7, shake: 1.7, fill: "hatch", dark: true, recolour: board([42, 62, 54], [60, 84, 74], [240, 240, 228], 0.42) },
  blueprint: { font: ["Architects Daughter", 0.86], width: 0.45, shake: 0.2, fill: "hatch", dark: true, recolour: board([30, 78, 146], [38, 92, 166], [228, 240, 255], 0.68) },
  comic: { font: ["Bangers", 0.95], width: 1.3, shake: 0.3, fill: "dots", recolour: (c, role) => (role === "ground" ? mix(c, [255, 255, 255], 0.08) : c) },
  papercut: { font: ["Londrina Solid", 0.98], width: 1.15, shake: 0.12, fill: "shadow", recolour: (c, role, dark) => (role === "paper" ? mix(c, dark ? [40, 44, 82] : [255, 246, 232], 0.6) : role === "ink" ? c : mix(c, [255, 236, 214], dark ? 0 : 0.2)) },
  neon: { font: ["Tilt Neon", 0.9], width: 0.75, shake: 0.35, fill: "glow", dark: true, recolour: board([19, 14, 36], [44, 24, 78], [236, 246, 255], 0.22) },
};

const known = new Map<string, string>();
/** A colour as this style shows it. Takes #rrggbb or rgb(r, g, b), and leaves anything else alone. */
export function tint(style: Style, colour: string, role: "paper" | "ground" | "pen" | "ink", dark: boolean): string {
  if (style === "scribble") return colour;
  const key = `${style} ${colour} ${role} ${dark}`, old = known.get(key);
  if (old) return old;
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour), rgb = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(colour);
  const c = hex ? hex.slice(1).map((v) => parseInt(v, 16)) : rgb ? rgb.slice(1).map(Number) : null;
  const out = c ? `rgb(${LOOKS[style].recolour(c as RGB, role, dark).map(Math.round).join(", ")})` : colour;
  if (known.size > 4000) known.clear(); // the road blends its ground colours
  known.set(key, out);
  return out;
}

/** For a canvas. */
export const fontOf = (style: Style, size: number) => `${Math.round(size * LOOKS[style].font[1])}px "${LOOKS[style].font[0]}", "Patrick Hand", cursive`;
