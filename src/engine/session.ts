import type { Sandbox } from "./script.ts";
import { type Input, type Options, World, type WorldEvent } from "./world.ts";

/** The world always moves in steps of this size, whatever the screen does. */
export const STEP = 1 / 60;

/** One line of the log. `tick` counts steps, so a replay knows exactly when each thing happened. */
export type Entry = { run: string; n: number; tick: number } & (
  | { kind: "start"; author: "canvas"; options: Options; version: 1 }
  | { kind: "input"; author: "human" | "agent" | "canvas"; input: Input }
  | { kind: "event"; author: "world"; event: WorldEvent }
  /** Written now and then, so the log knows how long the session lasted. */
  | { kind: "tick"; author: "canvas" }
  /** From here on the story continues after entry `to`. What came after that stays in the log as another version. */
  | ({ kind: "rewind"; author: "human"; to: number } & Rewound)
);
/** For the agent: what is taken back or brought back, and which things are gone or there again. */
export interface Rewound {
  back: boolean;
  what: string;
  things: number[];
  page: number;
  problem: string | null;
}
type Body<T> = T extends unknown ? Omit<T, "run" | "n" | "tick"> : never;

/** The entries that lead to entry `to`, or to the last one: the version of the story that is told there. */
export function path(entries: Entry[], to = Infinity): Entry[] {
  const parts: { from: number; after: number; list: Entry[] }[] = [{ from: -1, after: -1, list: [] }];
  for (const e of entries)
    if (e.kind === "rewind") parts.push({ from: e.n, after: e.to, list: [] });
    else parts.at(-1)!.list.push(e);
  const way: Entry[][] = [];
  for (let i = parts.length - 1, end = to; i >= 0; ) {
    const { from, after, list } = parts[i];
    if (from <= end) {
      way.unshift(list.filter((e) => e.n <= end));
      if (after < 0) break;
      end = after;
    }
    i--;
  }
  return way.flat();
}

/** A world plus its log. All changes go through here, which is what makes replays exact. */
export class Session {
  world: World;
  /** All versions, in the order in which they were played. */
  readonly entries: Entry[] = [];
  readonly run: string;
  tick = 0;
  /** Number of the next entry. */
  n = 0;
  private write: (entry: Entry) => void;
  private options: Options;
  private sandbox: Sandbox | null;

  constructor(run: string, options: Options, write: (entry: Entry) => void, sandbox: Sandbox | null = null) {
    this.run = run;
    this.write = write;
    this.options = options;
    this.sandbox = sandbox;
    this.world = new World(options, sandbox);
    this.listen();
    this.log({ kind: "start", author: "canvas", options, version: 1 });
  }

  input(input: Input, author: "human" | "agent" | "canvas" = "human") {
    this.log({ kind: "input", author, input });
    this.world.apply(input);
  }

  step() {
    this.tick++;
    this.world.step(STEP);
  }

  /** Returns the number of this place in the log. */
  mark() {
    this.log({ kind: "tick", author: "canvas" });
    return this.n - 1;
  }

  /** Continues from another place in the log. The world is built again up to there, which takes milliseconds. */
  goTo(to: number, about: (now: World, then: World) => Rewound) {
    const way = path(this.entries, to), then = new World(this.options, this.sandbox), before = this.world;
    let tick = 0;
    for (const e of way) {
      for (; tick < e.tick; tick++) then.step(STEP);
      if (e.kind === "input") then.apply(e.input);
    }
    this.log({ kind: "rewind", author: "human", to, ...about(before, then) });
    then.onRumble = before.onRumble;
    this.world = then;
    this.tick = tick;
    this.listen();
    before.close();
  }

  private listen() {
    this.world.onEvent = (event) => this.log({ kind: "event", author: "world", event });
  }

  private log(body: Body<Entry>) {
    const entry = { run: this.run, n: this.n++, tick: this.tick, ...body } as Entry;
    this.entries.push(entry);
    this.write(entry);
  }
}

/** Plays the last version of one run back, calling onFrame after every step. Returns the log the replay itself wrote. */
export function replay(entries: Entry[], onFrame: (world: World, tick: number) => void = () => {}, sandbox: Sandbox | null = null) {
  const [start, ...rest] = path(entries);
  if (start?.kind !== "start") throw new Error("A run must begin with a start entry");
  const again: Entry[] = [];
  const session = new Session(start.run, start.options, (e) => again.push(e), sandbox);
  const until = (tick: number) => {
    while (session.tick < tick) {
      session.step();
      onFrame(session.world, session.tick);
    }
  };
  for (const e of rest) {
    until(e.tick);
    if (e.kind === "input") session.input(e.input, e.author);
    else if (e.kind === "tick") session.mark();
  }
  return { session, entries: again };
}
