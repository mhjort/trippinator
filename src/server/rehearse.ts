// Tries a proposal in a hidden copy of the world before anybody sees it.
import type { Pen } from "../engine/render.ts";
import { drawWorld } from "../engine/render.ts";
import type { Proposal, Sandbox } from "../engine/script.ts";
import { ScriptIdea } from "../engine/script.ts";
import type { Entry } from "../engine/session.ts";
import { type Input, World } from "../engine/world.ts";

/** Canvas calls as data, so that the page can paint what the server rehearsed. */
export type Tape = [name: string, ...args: unknown[]][];

function record(world: World): Tape {
  const tape: Tape = [];
  const state: Record<string, unknown> = { globalAlpha: 1 }, stack: Record<string, unknown>[] = [];
  const pen = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => {
      if (name in state) return state[name];
      return (...args: unknown[]) => {
        if (name === "save") stack.push({ ...state });
        if (name === "restore") Object.assign(state, stack.pop());
        tape.push([name, ...args]);
      };
    },
    set: (_, name: string, value) => {
      state[name] = value;
      tape.push(["=", name, value]);
      return true;
    },
  });
  drawWorld(pen as unknown as Pen, world);
  return tape;
}

/** What shapes the world. Talk, answers and other proposals do not matter for a rehearsal. */
const SHAPING: Input["type"][] = [
  "resize", "theme", "down", "move", "up", "undo", "redo", "fill", "rub", "go", "act", "name", "drop", "fix_rig", "draw_on", "recolour", "erase", "resize_hero", "goal", "leaf", "page", "problem", "style", "deep", "physics", "form", "enliven", "interact", "done", "clear", "crowd",
];

/** The world as the log describes it, without the waiting in between. */
function copyOf(entries: Entry[], sandbox: Sandbox) {
  const start = entries[0];
  if (start?.kind !== "start") throw new Error("the canvas is not open yet");
  const world = new World({ ...start.options, agent: true }, sandbox);
  const again = entries.findLastIndex((e) => e.kind === "input" && e.input.type === "fresh");
  let last = 0;
  entries.forEach((e, i) => {
    if (e.kind !== "input" || !SHAPING.includes(e.input.type)) return;
    const sizeOrLight = e.input.type === "resize" || e.input.type === "theme";
    if (i < again && !sizeOrLight) return;
    for (let n = Math.min(20, e.tick - last); n > 0; n--) world.step(1 / 60);
    last = e.tick;
    // Nobody walks to a door in a rehearsal.
    // And nothing waits for its moment.
    world.apply(e.input.type === "page" ? { ...e.input, way: undefined } : e.input.type === "go" ? { ...e.input, paced: false } : e.input);
  });
  if (world.mode !== "live") throw new Error("there is no living character yet");
  return world;
}

export interface Rehearsal {
  /** Why it failed, for its author. */
  problem?: string;
  /** Before the yes, and two seconds after it. */
  pictures: Tape[];
  size: [number, number];
}

export function rehearse(entries: Entry[], proposal: Proposal, sandbox: Sandbox): Rehearsal {
  const world = copyOf(entries, sandbox), pictures: Tape[] = [];
  const result = (problem?: string): Rehearsal => ({ problem, pictures, size: [world.W, world.H] });
  let broke = "";
  world.onEvent = (e) => {
    if (e.type === "proposal_broke") broke = String(e.error);
  };
  world.apply({ type: "offer", proposal });
  const me = world.ideas.at(-1) as ScriptIdea;

  /** Runs for a while. Returns in how many steps there was something to see. */
  const run = (steps: number, picture = -1) => {
    let seen = 0;
    for (let i = 0; i < steps && !broke; i++) {
      world.step(1 / 60);
      if (me.visible(world)) seen++;
      if (i === picture) pictures.push(record(world));
    }
    return seen;
  };

  for (let i = 0; i < 60 * 20 && world.offer !== me && !broke; i++) world.step(1 / 60);
  if (broke) return result(`ghost: ${broke}`);
  if (world.offer !== me) return result("the world was too busy to show it; try again");
  const ghost = run(60, 40);
  if (broke) return result(`ghost: ${broke}`);
  if (!ghost) return result("ghost() draws nothing that is on the screen");

  // Processor time, not the clock: a busy computer must not fail a good idea.
  const began = process.cpuUsage();
  world.apply({ type: "yes" });
  let seen = run(150, 120);
  // Life goes on around it.
  for (const act of ["dance", "panic", "walk"] as const) {
    world.apply({ type: "act", act });
    world.apply({ type: "move_hero", move: act === "panic" ? "turn" : "jump" });
    seen += run(60);
  }
  if (broke) return result(`after the yes: ${broke}`);
  const { user, system } = process.cpuUsage(began), cost = (user + system) / 1000 / 330;
  if (cost > 4) return result(`it is too slow: ${cost.toFixed(1)} ms per frame, at most 4`);
  if (!seen && !Object.keys(me.mods).length && !world.props.some((o) => o.owner === me.id))
    return result("after the yes there is nothing to see: draw() shows nothing on the screen");

  world.apply({ type: "switch", id: me.id, on: false });
  world.step(1 / 60);
  if (world.props.some((o) => o.owner === me.id) || Object.keys(me.mods).length || me.visible(world)) return result("it leaves something behind when switched off");
  return result();
}
