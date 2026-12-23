// What the person asked for, as balloons on the page: heard at once, promised by the agent, popped when it is there.
import { onScreen } from "./depth.ts";
import { type Point } from "./geometry.ts";
import type { World } from "./world.ts";

export const PLACES = ["head", "body", "feet", "sky", "ahead", "behind", "ground", "thing"] as const;
export type Place = (typeof PLACES)[number];

export interface Wish {
  id: number;
  text: string;
  where: Place;
  /** Number of the thing it is about. */
  thing?: number;
  /** heard: nobody has answered. promised: the agent is making it. done: it is there. gone: it was only talk. */
  state: "heard" | "promised" | "done" | "gone";
  since: number;
  x: number;
  y: number;
  /** How often the agent was reminded. */
  told: number;
}

/** Seconds: after these the agent is reminded of a promise. After the last one it is let go. */
const PATIENCE = [60, 120, 200];
/** A balloon stays at least this long before it pops, or nobody could read it. */
const READABLE = 1.1, POP = 0.5;

const HINTS: [Place, RegExp][] = [
  ["head", /\b(hat|crown|eyes?|hair|ears?|nose|mouth|glasses|moustache|mustache|beard|face|head|helmet|wig|smile|teeth)\b/i],
  ["feet", /\b(shoes?|boots?|socks?|feet|foot|legs?|skates?|wheels?)\b/i],
  ["sky", /\b(sun|moon|stars?|sky|rain|snow|clouds?|night|day|dark|light|storm|thunder|plane|birds?)\b/i],
  ["body", /\b(arms?|hands?|belly|shirt|dress|coat|scarf|tail|wings?|bigger|smaller|colou?r|cape|buttons?|tie)\b/i],
  ["behind", /\b(follow\w*|behind)\b/i],
  ["ground", /\b(under|underground|hole|cellar|cave)\b/i],
];
/** A first guess, until the agent knows better. */
export const guess = (text: string): Place => HINTS.find(([, words]) => words.test(text))?.[0] ?? "head";

/** What the balloon points at. */
export function target(w: World, wish: Wish): Point {
  const h = w.away ? null : w.hero, o = wish.where === "thing" ? w.props.find((o) => o.id === wish.thing) : null;
  if (o) return [o.x, o.y - o.h];
  if (wish.where === "sky") return [w.W * 0.6, 120];
  if (wish.where === "ground") return [w.W * 0.6, w.G + 30];
  if (h && !["ahead", "behind", "thing"].includes(wish.where)) {
    const tall = h.h * h.k, up = wish.where === "head" ? 0.96 : wish.where === "feet" ? 0.08 : 0.5;
    return [h.x - (wish.where === "head" ? 0.12 : 0.3) * h.w * h.k, h.y - h.bob - tall * up];
  }
  return [w.W * (wish.where === "behind" ? 0.2 : 0.78), w.G - 20];
}

/** Lines of text, and half the size of the balloon around them. */
export function shape(text: string) {
  const lines = [""];
  for (const word of (text.length > 64 ? `${text.slice(0, 62).trimEnd()}…` : text).split(/\s+/)) {
    const last = lines.at(-1)!;
    if (last && last.length + word.length > 20) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  // No measuring here: the same balloon must come out everywhere.
  return { lines, a: Math.max(34, Math.max(...lines.map((l) => l.length)) * 4.6 + 20), b: lines.length * 12 + 20 };
}

function spot(w: World, wish: Wish, n: number): Point {
  const [x, y] = target(w, wish), { a, b } = shape(wish.text);
  const up = wish.where === "sky" ? b + 95 : -(b + 34);
  const left = wish.where === "sky" || wish.where === "ground" || wish.where === "ahead" ? 0 : -(a + 22);
  return [Math.max(a + 74, Math.min(w.W - a - 14, x + left)), Math.max(b + 128, Math.min(w.G + 10, y + up - n * 74))];
}

export function addWish(w: World, id: number, text: string) {
  const wish: Wish = { id, text, where: guess(text), state: "heard", since: w.T, x: 0, y: 0, told: 0 };
  // It rises from the talk box.
  [wish.x, wish.y] = [w.W / 2, w.H - 50];
  w.wishes = [...w.wishes.slice(-5), wish];
}

export function stepWishes(w: World, dt: number) {
  if (!w.wishes.length) return;
  const view = onScreen(w);
  const seen: Partial<Record<Place, number>> = {};
  for (const wish of w.wishes) {
    const n = seen[wish.where] ?? 0, [x, y] = spot(view, wish, n), age = w.T - wish.since;
    if (wish.state === "heard" || wish.state === "promised") seen[wish.where] = n + 1;
    wish.x += (x - wish.x) * Math.min(1, dt * 7);
    wish.y += (y - wish.y) * Math.min(1, dt * 7);
    if (wish.state === "heard" && age > 45) settle(w, wish, "gone");
    if (wish.state === "promised" && age > PATIENCE[wish.told]) {
      if (++wish.told < PATIENCE.length) w.onEvent({ type: "wish_waiting", wish: wish.id, text: wish.text });
      else settle(w, wish, "gone");
    }
  }
  w.wishes = w.wishes.filter((q) => (q.state !== "done" && q.state !== "gone") || w.T - q.since < POP);
}

/** `since` may lie ahead: then the balloon still shows until that moment. */
export function settle(w: World, wish: Wish, state: "done" | "gone") {
  if (wish.state === "done" || wish.state === "gone") return;
  wish.since = Math.max(w.T, wish.since + READABLE);
  wish.state = state;
}

/** 0 while it is whole, up to 1 when it has popped. */
export const popped = (w: World, q: Wish) => (q.state === "done" || q.state === "gone" ? Math.max(0, Math.min(1, (w.T - q.since) / POP)) : 0);
