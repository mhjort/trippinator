// The storybook: what a page is made of, and how one is turned.
import type { Point, Stroke } from "./geometry.ts";
import type { Link } from "./gate.ts";
import type { Act } from "./hero.ts";

/** Paper and ground colours, and whether lines are light on it. */
export const MOODS = {
  day: ["rgb(255, 208, 46)", "rgb(242, 96, 60)", false],
  dusk: ["rgb(255, 164, 116)", "rgb(146, 74, 112)", false],
  night: ["rgb(28, 43, 102)", "rgb(76, 62, 128)", true],
  forest: ["rgb(196, 224, 136)", "rgb(66, 138, 84)", false],
  sea: ["rgb(122, 206, 218)", "rgb(236, 206, 142)", false],
  deep: ["rgb(16, 62, 92)", "rgb(30, 104, 108)", true],
  snow: ["rgb(206, 230, 242)", "rgb(250, 252, 255)", false],
  desert: ["rgb(250, 222, 170)", "rgb(224, 150, 80)", false],
  room: ["rgb(244, 214, 196)", "rgb(176, 112, 84)", false],
  candy: ["rgb(255, 200, 216)", "rgb(200, 118, 194)", false],
  cave: ["rgb(56, 44, 54)", "rgb(98, 72, 66)", true],
  space: ["rgb(20, 18, 42)", "rgb(112, 108, 136)", true],
} as const satisfies Record<string, readonly [paper: string, ground: string, dark: boolean]>;
export type Mood = keyof typeof MOODS;

/** A composed page. Unlike the road of the first page, it does not scroll. */
export interface Scene {
  mood: Mood;
  sun: boolean;
  /** In page units: 100 across, 56 from the top down to the ground. */
  backdrop: Stroke[];
  hero: { at: number; size: number; doing: Act | "away" };
  /** When it was drawn. It draws itself line by line. */
  since: number;
}
export interface Page {
  /** Null for the road. */
  scene: Scene | null;
  /** The story as it was told here. */
  lines: { who: "agent" | "human"; text: string }[];
  /** Everything that lives on the page, while another one is open. */
  kept: Record<string, unknown> | null;
  /** How it was reached, unless the page was simply turned. */
  link?: Link;
}

export const MOST_PAGES = 30;
/** Seconds that a turn takes, and seconds until a new scene is drawn. */
export const TURN = 1.2, SKETCH = 1.8;
export const GROUND = 56;

/** Page units to pixels. The scene covers the view, stands on the ground, and is centred. */
export function layout(w: { W: number; G: number }) {
  const k = Math.max(w.W / 100, w.G / GROUND);
  return (q: Point): Point => [w.W / 2 + (q[0] - 50) * k, w.G + (q[1] - GROUND) * k];
}

/** Where the fold is when a page has been turned by p (0 to 1). The lower corner lifts first. */
export function fold(W: number, H: number, p: number) {
  const e = p * p * (3 - 2 * p), tilt = 0.42 * (1 - e), n: Point = [Math.cos(tilt), Math.sin(tilt)];
  const c: Point = [(1 - e) * (W + (H / 2) * Math.tan(0.42)), H / 2];
  const over = (q: Point) => (q[0] - c[0]) * n[0] + (q[1] - c[1]) * n[1];
  const rect: Point[] = [[0, 0], [W, 0], [W, H], [0, H]];
  const cut = (side: number) =>
    rect.flatMap((a, i): Point[] => {
      const b = rect[(i + 1) % 4], u = over(a) * side, v = over(b) * side;
      const cross: Point[] = u * v < 0 ? [[a[0] + ((b[0] - a[0]) * u) / (u - v), a[1] + ((b[1] - a[1]) * u) / (u - v)]] : [];
      return u >= 0 ? [a, ...cross] : cross;
    });
  return {
    /** The part that still lies flat. */
    flat: cut(-1),
    /** The back of the lifted part, folded over. */
    back: cut(1).map((q): Point => [q[0] - 2 * over(q) * n[0], q[1] - 2 * over(q) * n[1]]),
  };
}
