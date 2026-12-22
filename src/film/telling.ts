// Plays a log again for a camera, 30 pictures a second. What a person drew at once is drawn with a hand, and words are typed.
import type { Point } from "../engine/geometry.ts";
import type { Sandbox } from "../engine/script.ts";
import { type Entry, path, replay, type Session } from "../engine/session.ts";
import type { World } from "../engine/world.ts";

export interface Moment {
  w: World;
  /** The entry of the log that comes next. */
  n: number;
  pencil: { at: Point; c: number } | null;
  /** The loop of the magnifying glass. */
  loop: Point[] | null;
  typing: string | null;
}
export interface Rewind { rewind: number }

const STROKES = new Set(["down", "move", "up"]);
const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * `from`: what comes before this step is not shown. `most`: pictures that one drawing may take.
 * `until`: later entries do not happen, but the world goes on. `endless`: it also goes on after the last entry.
 */
export function* tell(entries: Entry[], sandbox: Sandbox | null, o: { from?: number; most?: number; until?: number; endless?: boolean } = {}): Generator<Moment | Rewind, void> {
  const [start, ...rest] = entries, { from = 0, most = Infinity, until = Infinity } = o;
  if (start?.kind !== "start") throw new Error("not the beginning of a log");
  let session: Session = replay([start], () => {}, sandbox).session, odd = false, drew = -1e9, down = 0, pace = 34, idle = 0;
  const home = (): Point => [session.world.W * 0.6, session.world.H * 0.8];
  let last = home();
  const shown = () => session.tick >= from;
  const now = (n: number, more: Partial<Moment> = {}): Moment => ({ w: session.world, n, pencil: null, loop: null, typing: null, ...more });
  const held = () => ({ pencil: { at: last, c: down } });
  function* glide(to: Point, frames: number, n: number) {
    const a = last;
    for (let i = 1; i <= frames; i++) {
      const u = i / frames, v = u * u * (3 - 2 * u);
      last = [a[0] + (to[0] - a[0]) * v, a[1] + (to[1] - a[1]) * v];
      yield now(n, held());
    }
  }
  /** Pixels per picture, so that this drawing is not longer than it may be. */
  const paceOf = (i: number) => {
    let long = 0, lines = 0, at: Point | null = null;
    for (const e of rest.slice(i)) {
      if (e.kind !== "input" || e.author !== "human") continue;
      if (!STROKES.has(e.input.type)) break;
      if (e.input.type === "down") [at, lines] = [e.input.at, lines + 1];
      if (e.input.type === "move") for (const p of e.input.p) [long, at] = [long + (at ? far(at, p) : 0), p];
    }
    return Math.max(34, long / Math.max(8, most - lines * 4));
  };
  try {
    let open = false, gone = 0, busy = false;
    for (const [i, e] of rest.entries()) {
      if (e.n > until) break;
      if (e.kind === "rewind") {
        yield { rewind: e.to };
        session.world.close();
        session = replay(path(entries, e.to), () => {}, sandbox).session;
        continue;
      }
      for (idle = 0; session.tick < e.tick; ) {
        session.step();
        odd = !odd;
        // A hand draws at its own speed, whatever the log says. Nobody wants to watch it think, either.
        if (odd || open || !shown() || (session.world.mode === "draw" && ++idle > 20)) continue;
        yield now(e.n, session.tick - drew < 40 ? held() : {});
      }
      if (e.kind !== "input") continue;
      const { input } = e;
      if (e.author !== "human" || !shown()) {
        session.input(input, e.author);
        continue;
      }
      if (input.type === "down") {
        if (!busy) pace = paceOf(i);
        [open, busy, down, gone] = [true, true, input.c, 0];
        yield* glide(input.at, Math.max(pace > 34 ? 2 : 3, Math.min(pace > 34 ? 4 : 12, Math.round(far(input.at, last) / 45))), e.n);
        session.input(input, "human");
      } else if (input.type === "move") {
        let some: Point[] = [], wide: number[] = [];
        for (const [j, p] of input.p.entries()) {
          gone += far(p, last);
          some.push(p);
          if (input.w) wide.push(input.w[j]);
          last = p;
          if (gone < pace) continue;
          session.input({ type: "move", p: some, ...(input.w && { w: wide }) }, "human");
          yield now(e.n, held());
          [gone, some, wide] = [0, [], []];
        }
        if (some.length) session.input({ type: "move", p: some, ...(input.w && { w: wide }) }, "human");
      } else if (input.type === "fill") {
        down = input.c;
        yield* glide(input.at, 8, e.n);
        session.input(input, "human");
        for (let k = 0; k < 5; k++) yield now(e.n, held());
      } else if (input.type === "peek") {
        for (let k = 2; k <= input.p.length; k += Math.max(2, Math.round(input.p.length / 24))) yield now(e.n, { loop: input.p.slice(0, k) });
        session.input(input, "human");
      } else if (input.type === "talk") {
        for (let k = 0; k <= input.text.length + 9; k++) yield now(e.n, { typing: input.text.slice(0, k) });
        session.input(input, "human");
      } else {
        session.input(input, "human");
        if (input.type === "up") {
          open = false;
          yield now(e.n, held());
        }
      }
      if (STROKES.has(input.type) || input.type === "fill") drew = session.tick;
      else [drew, busy, last] = [-1e9, false, input.type === "done" ? last : home()];
    }
    while (o.endless || session.tick < from) {
      session.step();
      odd = !odd;
      if (!odd && shown()) yield now(Infinity);
    }
  } finally {
    session.world.close();
  }
}
