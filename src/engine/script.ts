// Proposals written by agents. Their code runs in a sandbox and only ever returns two lists: things to draw, and
// changes to ask for. The world checks both and owns every change, so switching a proposal off always undoes it.
import type { Point, Stroke } from "./geometry.ts";
import type { Act } from "./hero.ts";
import type { Idea } from "./ideas.ts";
import { COLOUR_NAMES, COLOURS, drawStroke, palette, type Pen } from "./render.ts";
import { EMOTES, type Emote, type World } from "./world.ts";

export interface Proposal {
  id: string;
  /** One line, as the person reads it. */
  pitch: string;
  /** Where the tag sits. */
  anchor: "hero" | "sky" | "ahead" | "behind";
  code: string;
}

/** One running copy of a proposal's code. */
export interface Script {
  call(name: "ghost" | "start" | "step", view: string, dt: number): string;
  dispose(): void;
}
export type Sandbox = (code: string, seed: number) => Script;

export type Drawing =
  | { kind: "line"; stroke: Stroke; width: number; alpha: number; behind: boolean }
  | { kind: "text"; text: string; at: Point; size: number; c: number; alpha: number; behind: boolean };

/** Changes that last while the proposal is on. */
export interface Mods {
  gravity?: number;
  speed?: number;
  size?: number;
  dark?: boolean;
}

const LIMIT = { drawings: 250, points: 5000, things: 12 };

function number(v: unknown, what: string, low = -20000, high = 20000) {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} must be a number, got ${v}`);
  return Math.max(low, Math.min(high, v));
}
function colour(v: unknown) {
  const c = COLOUR_NAMES.indexOf(v as never);
  if (c < 0) throw new Error(`unknown colour ${v}; use one of ${COLOUR_NAMES.join(", ")}`);
  return c;
}
function points(v: unknown): Point[] {
  if (!Array.isArray(v) || !v.length) throw new Error("a line needs a list of [x, y] points");
  return v.map((q) => {
    if (!Array.isArray(q)) throw new Error("every point must be [x, y]");
    return [number(q[0], "x"), number(q[1], "y")];
  });
}
const strokes = (v: unknown): Stroke[] => {
  if (!Array.isArray(v) || !v.length || v.length > 12) throw new Error("drop needs 1 to 12 strokes");
  return v.map((s) => ({ c: colour(s?.colour ?? "ink"), f: !!s?.fill, p: points(s?.points) }));
};

/** What the code gets to know, in screen coordinates. */
export function view(w: World) {
  const h = w.hero!, round = (n: number) => Math.round(n * 100) / 100;
  return JSON.stringify({
    t: round(w.T), W: w.W, H: w.H, G: w.G, pan: round(w.pan), dark: w.dark, still: !!w.scene, tap: w.tapped, pen: w.current?.p.at(-1) ?? null,
    hero: {
      name: w.name, x: round(h.x), y: round(h.y), w: round(h.w * h.k), h: round(h.h * h.k), top: round(h.y - h.h * h.k),
      face: h.face, act: h.act, air: h.air, away: w.away,
    },
    sun: w.sun(),
    things: w.props.slice(0, 20).map((o) => ({ x: round(o.x), y: round(o.y), w: round(o.w), h: round(o.h) })),
  });
}

export class ScriptIdea implements Idea {
  readonly id: string;
  readonly scripted = true;
  readonly text: string;
  #proposal: Proposal;
  #script: Script | null = null;
  #drawings: Drawing[] = [];
  #things = 0;
  mods: Mods = {};

  constructor(proposal: Proposal) {
    this.id = proposal.id;
    this.text = proposal.pitch;
    this.#proposal = proposal;
  }

  /** The same idea, new, for another page. */
  copy() {
    return new ScriptIdea(this.#proposal);
  }

  pitch() {
    return this.text;
  }

  anchor(w: World): Point {
    const { anchor } = this.#proposal;
    if (anchor === "sky") return [w.W / 2, 190];
    const x = anchor === "ahead" ? w.W * 0.75 : anchor === "behind" ? w.W * 0.22 : w.W / 2;
    return [x, anchor === "hero" ? w.headY() - 110 : w.G - 190];
  }

  #load(w: World) {
    this.#script?.dispose();
    this.#script = null;
    this.#drawings = [];
    this.#things = 0;
    this.mods = {};
    if (!w.sandbox) throw new Error("This world has no sandbox for proposals");
    let seed = 0;
    for (const c of this.id) seed = (seed * 31 + c.charCodeAt(0)) | 0;
    this.#script = w.sandbox(this.#proposal.code, seed);
  }

  #call(w: World, name: "ghost" | "start" | "step", dt: number) {
    const { draw, ask } = JSON.parse(this.#script!.call(name, view(w), dt)) as { draw: any[]; ask: any[] };
    if (name !== "ghost") for (const [what, ...args] of ask) this.#grant(w, what, args);
    else if (ask.length) throw new Error(`ghost() may only draw, but it called world.${ask[0][0]}`);
    if (name !== "start") this.#drawings = this.#check(draw);
  }

  #check(list: any[]): Drawing[] {
    if (list.length > LIMIT.drawings) throw new Error(`too many drawings in one frame: ${list.length}, at most ${LIMIT.drawings}`);
    let total = 0;
    return list.map(([kind, what, o = {}, at]): Drawing => {
      const shared = { alpha: number(o.alpha ?? 1, "alpha", 0, 1), behind: !!o.behind }, c = colour(o.colour ?? "ink");
      if (kind === "text") return { kind, text: String(what).slice(0, 60), at: points([at])[0], size: number(o.size ?? 22, "size", 8, 80), c, ...shared };
      const p = points(what);
      if ((total += p.length) > LIMIT.points) throw new Error(`too many points in one frame, at most ${LIMIT.points}`);
      return { kind: "line", stroke: { c, f: !!o.fill, p }, width: number(o.width ?? 5, "width", 0.5, 40), ...shared };
    });
  }

  /** Does one thing the code asked for. */
  #grant(w: World, what: string, [value, more]: any[]) {
    switch (what) {
      case "gravity": this.mods.gravity = number(value, "gravity", 0.1, 3); return;
      case "speed": this.mods.speed = number(value, "speed", 0, 4); return;
      case "size": this.mods.size = number(value, "size", 0.3, 2); return;
      case "dark": this.mods.dark = !!value; return;
      case "jump": return w.push("jump", number(value ?? 1, "jump", 0.2, 2));
      case "turn": return w.push("turn");
      case "act":
        if (!["walk", "stand", "dance", "panic"].includes(value)) throw new Error(`unknown act ${value}`);
        return w.push(value as Act);
      case "emote":
        if (!EMOTES.includes(value)) throw new Error(`unknown emote ${value}; use one of ${EMOTES.join(", ")}`);
        return w.feel(value as Emote);
      case "say": return w.remark(String(value).slice(0, 80));
      case "drop": {
        const o = more ?? {};
        if (++this.#things > LIMIT.things) return; // enough
        const x = number(o.x ?? w.W * 0.75, "x"), k = number(o.size ?? 60, "size", 10, 220) / 100;
        w.addProp(strokes(value).map((s) => ({ ...s, p: s.p.map((q): Point => [x + (q[0] - 50) * k, 30 + q[1] * k]) }))).owner = this.id;
        return;
      }
      default: throw new Error(`world.${what} does not exist`);
    }
  }

  on(w: World) {
    this.#load(w);
    this.#call(w, "start", 0);
  }

  /** Throws when the code misbehaves. The world then drops the proposal. */
  step(w: World, dt: number) {
    const on = w.on.has(this.id);
    if (!on && !this.#script) this.#load(w);
    this.#call(w, on ? "step" : "ghost", dt);
  }

  off(w: World) {
    this.#script?.dispose();
    this.#script = null;
    this.#drawings = [];
    this.mods = {};
    w.props = w.props.filter((o) => o.owner !== this.id);
  }

  #paint(g: Pen, w: World, behind: boolean) {
    const base = g.globalAlpha;
    this.#drawings.forEach((d, i) => {
      if (d.behind !== behind) return;
      g.globalAlpha = base * d.alpha;
      if (d.kind === "line") return drawStroke(g, w, d.stroke, d.stroke.p, d.width, 400 + i);
      g.font = `${d.size}px "Patrick Hand", cursive`;
      g.textAlign = "center";
      g.fillStyle = d.c ? COLOURS[d.c] : palette(w).ink;
      g.fillText(d.text, d.at[0], d.at[1]);
    });
    g.globalAlpha = base;
  }
  ghost(g: Pen, w: World) {
    this.#paint(g, w, true);
    this.#paint(g, w, false);
  }
  back(g: Pen, w: World) {
    this.#paint(g, w, true);
  }
  draw(g: Pen, w: World) {
    this.#paint(g, w, false);
  }

  /** For tests: is there anything to see? */
  visible(w: World) {
    return this.#drawings.some((d) => {
      const all = d.kind === "line" ? d.stroke.p : [d.at];
      return d.alpha > 0.05 && all.some(([x, y]) => x > 0 && x < w.W && y > 0 && y < w.H);
    });
  }
}
