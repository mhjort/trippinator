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
);
type Body<T> = T extends unknown ? Omit<T, "run" | "n" | "tick"> : never;

/** A world plus its log. All changes go through here, which is what makes replays exact. */
export class Session {
  readonly world: World;
  readonly run: string;
  tick = 0;
  private n = 0;
  private write: (entry: Entry) => void;

  constructor(run: string, options: Options, write: (entry: Entry) => void, sandbox: Sandbox | null = null) {
    this.run = run;
    this.write = write;
    this.world = new World(options, sandbox);
    this.world.onEvent = (event) => this.log({ kind: "event", author: "world", event });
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

  mark() {
    this.log({ kind: "tick", author: "canvas" });
  }

  private log(body: Body<Entry>) {
    this.write({ run: this.run, n: this.n++, tick: this.tick, ...body } as Entry);
  }
}

/** Plays one run back, calling onFrame after every step. Returns the log the replay itself wrote. */
export function replay(entries: Entry[], onFrame: (world: World, tick: number) => void = () => {}, sandbox: Sandbox | null = null) {
  const [start, ...rest] = entries;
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
