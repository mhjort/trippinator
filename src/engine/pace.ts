// Room and silence. A reader can follow one thing at a time, so what nobody has asked for waits until the last moment is
// over, and the page only holds so much. What the person says, draws or asks for never waits.
import { rideable } from "./ride.ts";
import { ScriptIdea } from "./script.ts";
import type { Input, World } from "./world.ts";

/** So many things of the agent fit on a page, and on one where the person wants a crowd. */
export const ROOM = 2, CROWD = 8;
/** Seconds: what comes so soon after a line belongs to it; the silence after something has happened; and when something waiting is let go or done after all. */
const TOGETHER = 3.5, SILENCE = 4, STALE = 10, LATEST = 8, LEAVING = 3;

export interface Pace {
  /** When the last line began, until when one reads it, and until when it stays quiet. */
  line: number;
  read: number;
  quiet: number;
  /** What the last line has brought with it already. */
  with: Input["type"][];
  waiting: { i: Input; since: number }[];
}
export const pace = (): Pace => ({ line: -99, read: 0, quiet: 0, with: [], waiting: [] });

/** How long one reads. */
export const reading = (line: string) => Math.max(4, Math.min(7, 1.8 + line.split(/\s+/).length * 0.35));

export function spoke(w: World, line: string) {
  Object.assign(w.pace, { line: w.T, read: w.T + reading(line), with: [] });
}

/** Is something going on that one should watch? */
export function busy(w: World) {
  return !!(w.turn || w.leaving || w.answer || w.current || w.pending.length || (w.beat && (w.beat.how === "talk" || !w.beat.auto)) || (w.problem && !w.problem.solved && w.problem.phase === "try"));
}
/** Has it been quiet for some seconds? */
export const calmFor = (w: World, seconds: number) => !busy(w) && !w.pace.waiting.length && w.T > Math.max(w.pace.read, w.pace.quiet) + seconds;

const LOUD: Input["type"][] = ["say", "page", "problem", "drop", "interact", "emote"];
/** These must not overtake a page that is about to be turned. */
const ON_PAGE: Input["type"][] = ["problem", "drop", "interact", "emote", "enliven", "goal", "deep", "style", "offer", "switch", "move_hero", "physics"];

function ready(w: World, i: Input, since: number) {
  const p = w.pace, long = w.T - since;
  // Also when that line has had to wait itself.
  if (i.type === "page") return (long >= LEAVING && w.T - p.line >= LEAVING) || w.T >= p.read;
  if (i.type !== "say" && i.type !== "problem" && w.T - p.line < TOGETHER && !p.with.includes(i.type)) return true;
  if (i.type === "interact" && i.how === "talk" && w.beat?.how === "talk" && w.beat.thing?.id === i.thing) return true;
  if ((i.type === "problem" || i.type === "drop") && long > LATEST) return true;
  return !busy(w) && w.T >= Math.max(p.read, p.quiet);
}

/** Does this have to wait? Then it is kept for later, or forgotten if it is only a gesture. */
export function held(w: World, i: Input) {
  const { waiting } = w.pace;
  if (w.mode !== "live" || w.origin) return false;
  if (waiting.some((q) => q.i.type === "page") && ON_PAGE.includes(i.type)) return waiting.push({ i, since: w.T }), true;
  // In a crowd there are many things, not many speeches.
  if (!LOUD.includes(i.type) || (w.crowded && !["say", "page", "interact"].includes(i.type)) || ("asked" in i && i.asked && i.type !== "page")) return done(w, i), false;
  const line = waiting.some((q) => q.i.type === "say");
  if (!(line && i.type !== "say") && ready(w, i, w.T)) return done(w, i), false;
  if (i.type === "emote" && !line) return true;
  // Of two lines that wait, only the newer one is said, and what came with the older one goes too.
  if (i.type === "say") w.pace.waiting = waiting.filter((q) => !["say", "emote", "interact"].includes(q.i.type));
  w.pace.waiting.push({ i, since: w.T });
  return true;
}
function done(w: World, i: Input) {
  if (i.type === "drop" || i.type === "problem" || i.type === "interact") w.pace.quiet = w.T + SILENCE;
  if (LOUD.includes(i.type)) w.pace.with.push(i.type);
}

/** The person does something: what was only going to be said, or played, is out of date. */
export function interrupted(w: World) {
  w.pace.waiting = w.pace.waiting.filter((q) => !["say", "emote", "interact"].includes(q.i.type));
}

/** What may happen now. */
export function next(w: World): Input | null {
  const p = w.pace;
  p.waiting = p.waiting.filter((q) => w.T - q.since < STALE || !["say", "emote", "interact"].includes(q.i.type));
  const q = p.waiting[0];
  if (!q || !(ready(w, q.i, q.since) || (!LOUD.includes(q.i.type) && !p.waiting.some((o) => o.i.type === "page")))) return null;
  p.waiting.shift();
  done(w, q.i);
  return q.i;
}

/** What the agent has on the page, and how much more fits. For the server, before it adds anything. */
export function stage(w: World) {
  const problem = w.problem && !w.problem.solved ? w.problem.prop : null, near = (x: number) => !!w.scene || Math.abs(x - w.W / 2) < w.W * 0.9;
  const own = w.props.filter((o) => o.by === "agent" && !o.owner && !o.gone && near(o.x)), treasures = own.filter((o) => o.treasure);
  const things = own.filter((o) => !o.treasure).map((o) => ({ id: String(o.id), what: o === problem ? `the problem (${w.problem!.text})` : o.body ? `a ${o.body.form}` : "a thing", since: Math.round(w.T - (o.born ?? 0)), asked: !!o.asked || w.riding?.thing === o }));
  if (treasures.length) things.push({ id: treasures.map((o) => o.id).join(","), what: `treasure, ${treasures.length} left`, since: Math.round(w.T - (treasures[0].born ?? 0)), asked: treasures.some((o) => o.asked) });
  for (const p of w.ideas) if (p instanceof ScriptIdea && w.on.has(p.id)) things.push({ id: p.id, what: p.text, since: 0, asked: false });
  const coming = !!w.leaving || w.pace.waiting.some((q) => q.i.type === "page" && !q.i.here), most = w.crowded ? CROWD : ROOM;
  // A page that is about to open is empty.
  return { page: w.at + 1, paced: w.paced, crowded: w.crowded, things: coming ? [] : things, room: Math.max(0, most - (coming ? 0 : things.length)), offered: !coming && w.offered > 0, busy: busy(w), human: w.props.filter((o) => o.by === "human").map((o) => o.id), problem: problem?.id ?? null, rides: w.rides, all: w.props.filter((o) => !o.owner && !o.treasure).map((o) => o.id), carriers: w.props.filter(rideable).map((o) => o.id), page_coming: coming };
}
export type Stage = ReturnType<typeof stage>;
