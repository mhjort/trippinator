import { box, dist, inside, length, mod, type Point, seeded, type Stroke, through } from "./geometry.ts";
import { calmFor, held, interrupted, next, pace, spoke } from "./pace.ts";
import { beside, seenAt, sides } from "./depth.ts";
import { apart, reached, scatter, settleIn, tread } from "./roam.ts";
import { type Act, birth, type Hero, posed, potato } from "./hero.ts";
import { type Idea, IDEAS } from "./ideas.ts";
import { fillAt, filled, mirrored, smooth, taper, touched } from "./paint.ts";
import { MOODS, MOST_PAGES, type Page, type Scene, TURN } from "./pages.ts";
import { type Answer, type Outcome, type Problem, stepProblem, type Use } from "./problem.ts";
import { type Leaving, type Lens, linkTo, look, stepGate, type Way } from "./gate.ts";
import { afterRide, beforeRide, board, getOff, pull, type Ride, rideable } from "./ride.ts";
import { carry, type Form, guessForm, PACE, shapeAs } from "./form.ts";
import { begin, type Beat, type Deed, hold, letGo, type Line, stepBeat, stop } from "./beats.ts";
import { embody, guessLife, linesOf, stepLife } from "./life.ts";
import { hang, isRound, radius, stepBall } from "./physics.ts";
import { LOOKS, RESTYLE, type Style } from "./styles.ts";
import { addWish, type Place, settle, stepWishes, type Wish } from "./wishes.ts";
import type { Part, RigFix } from "./rig.ts";
import { type Mods, type Proposal, type Sandbox, ScriptIdea } from "./script.ts";

/** Everything that can change the world from outside. The log is a list of these. */
export type Input =
  | { type: "resize"; W: number; H: number }
  | { type: "theme"; dark: boolean }
  /** s: width, w: brush width here, mirror: where the axis is. */
  | { type: "down"; c: number; at: Point; s?: number; w?: number; smooth?: boolean; mirror?: number }
  | { type: "move"; p: Point[]; w?: number[] }
  | { type: "up"; taper?: boolean }
  /** Colours the area around a point, like a paint bucket. */
  | { type: "fill"; c: number; at: Point }
  /** The eraser. A tap that hits no line takes away the colour there. */
  | { type: "rub"; p: Point[]; phase: "start" | "move" | "tap" }
  | { type: "undo" }
  | { type: "redo" }
  /** `roll`: a round character is a ball. Older logs do not have it. */
  | { type: "go"; roll?: boolean; forms?: boolean; lively?: boolean; acts?: boolean; company?: boolean; roams?: boolean; paced?: boolean; rides?: boolean }
  /** The person has finished drawing: no need to wait for one more stroke. */
  | { type: "done" }
  /** What the drawing is: a car, a ship, a bird. */
  | { type: "form"; form: Form }
  /** The character stops for something: picks it up, looks at it, talks with somebody. */
  | { type: "interact"; how: Deed; thing?: number; form?: Form; lines?: Line[]; asked?: boolean }
  /** What a thing in the world is. Null: only a thing, which stands still. */
  | { type: "enliven"; thing: number; form: Form | null }
  | { type: "physics"; on: boolean }
  /** From logs of the time when the page had buttons for it. Nobody steers the character now. */
  | { type: "act"; act: Act }
  | { type: "yes" }
  | { type: "no" }
  | { type: "origin" }
  | { type: "fresh" }
  /** The person says something to the agent. */
  | { type: "talk"; text: string }
  /** The person leafs to a page, counted from 0. One past the last is a new, empty one. */
  | { type: "leaf"; to: number }
  // From the agent:
  /** `wish`: the agent promises to do what the person asked for. */
  /** `asked`, here and below: it answers the person, so it does not wait. See pace.ts. */
  | { type: "say"; line: string; asked?: boolean; wish?: { id: number; what: string; where: Place; thing?: number } }
  | { type: "wish_done"; id: number }
  | { type: "name"; name: string }
  | { type: "move_hero"; move: Act | "jump" | "turn" }
  | { type: "emote"; emote: Emote; asked?: boolean }
  /** Things of the agent leave the page. */
  | { type: "clear"; things: number[] }
  /** The person wants a crowd on this page. */
  | { type: "crowd"; on: boolean }
  /** Nothing that nobody asked for happens for some seconds. */
  | { type: "hush"; seconds: number }
  /** Points run from 0 to 100, with 100 at the ground. */
  | { type: "drop"; strokes: Stroke[]; size: number; where: "ahead" | "behind"; count?: number; treasure?: boolean; form?: Form; depth?: "near" | "far"; ride?: boolean; asked?: boolean }
  /** Strokes are numbered from 1, as in the labelled picture. */
  | { type: "fix_rig"; changes: { stroke: number; part: Part }[] }
  /** New lines on the character. Points are percentages of the character picture. */
  | { type: "draw_on"; strokes: (Stroke & { part: Part })[] }
  | { type: "recolour"; c: number; strokes?: number[]; inside?: boolean }
  | { type: "erase"; strokes: number[] }
  | { type: "resize_hero"; size: number }
  | { type: "goal"; text: string }
  /** Turns to a new page, or with `here` draws the scene on the open one. `bring`: ideas that come along. */
  | { type: "page"; text: string; scene: Omit<Scene, "since">; bring?: string[]; alone?: boolean; here?: boolean; style?: Style; physics?: boolean; deep?: boolean; crowded?: boolean; asked?: boolean; way?: Way; thing?: number; spot?: { at: number[]; size: number } }
  /** Something was circled with the magnifying glass. */
  | { type: "peek"; p: Point[] }
  | { type: "style"; style: Style }
  /** The page pops up into depth, or lies flat again. */
  | { type: "deep"; on: boolean }
  /** Something is in the way. See problem.ts. */
  | { type: "problem"; text: string; line: string; strokes: Stroke[]; size: number; tries: string[]; asked?: boolean }
  /** What the person's answer is, and what it does. Without a thing number, the last thing they drew. */
  | { type: "answer"; thing?: number; use: Use; outcome: Outcome; works: boolean; line: string; after: string }
  | { type: "switch"; id: string; on: boolean }
  /** An idea from an agent. `asked`: the person asked for it, so it needs no yes. */
  | { type: "offer"; proposal: Proposal; asked?: boolean };

export const EMOTES = ["heart", "question", "surprise", "music", "sleep", "sweat", "anger"] as const;
export type Emote = (typeof EMOTES)[number];

/** What the page, not the person, sends, plus what the agent sends. These do not count as being active. */
const NOT_HUMAN: Input["type"][] = ["resize", "theme", "say", "name", "move_hero", "emote", "drop", "fix_rig", "draw_on", "recolour", "erase", "resize_hero", "goal", "switch", "offer", "page", "problem", "answer", "wish_done", "style", "deep", "physics", "form", "enliven", "interact", "done", "clear", "crowd", "hush"];
/** Seconds of silence after which the agent hears about it. After the last one it is left in peace. */
const QUIET = [40, 120];

/** So many agents' ideas fit on the stage. When another comes, the oldest leaves. */
const STAGE = 5;

/** Things that happened as a result. Replaying the inputs produces them again. */
export interface WorldEvent {
  type:
    | "character_born" | "object_drawn" | "character_poked" | "turned_back" | "thunder"
    | "proposal_offered" | "proposal_accepted" | "proposal_refused" | "proposal_undone"
    | "origin_replayed" | "started_over" | "human_spoke" | "human_went_quiet"
    | "proposal_ignored" | "proposal_broke" | "proposal_retired" | "human_changed_character" | "human_changed_object"
    | "wish_waiting" | "characters_met" | "human_looked_closer"
    | "problem_set" | "problem_tried" | "problem_solved" | "answer_failed"
    | "human_turned_page" | "page_turned"
    | "treasure_found" | "goal_reached";
  [detail: string]: unknown;
}

export interface Options {
  seed: number;
  W: number;
  H: number;
  dark?: boolean;
  /** The person prefers reduced motion. */
  calm?: boolean;
  /** Ideas come from agents, not from the built-in list. */
  agent?: boolean;
}

export interface Prop {
  ss: Stroke[];
  x: number;
  y: number;
  w: number;
  h: number;
  vy: number;
  sq: number;
  id: number;
  by?: "human" | "agent";
  /** Extra size, width, height and turn, when something has happened to it. */
  k?: number;
  kx?: number;
  ky?: number;
  tilt?: number;
  /** Not in the way. */
  free?: boolean;
  /** It moves with the character, or through the air. */
  held?: "head" | "feet" | "air";
  follows?: boolean;
  /** On a page with physics: it hangs where it was drawn and carries the ball. */
  solid?: boolean;
  vx?: number;
  /** The hero picks it up instead of jumping over it. */
  treasure?: boolean;
  /** The proposal that made it. */
  owner?: string;
  /** When it came, and since when it is leaving. */
  born?: number;
  /** The size it grows to when somebody rides on it. */
  size?: number;
  /** The person asked for it. */
  asked?: boolean;
  gone?: number;
  /** It lives: its body, where it wants to be beside the character, where it was and how fast it is. See life.ts. */
  body?: Hero;
  plan?: { off: number; until: number; go: boolean; pan: number; z?: number };
  was?: number;
  wasZ?: number;
  /** How far back it stands on a popped-up page, below 0. */
  z?: number;
  speed?: number;
  /** When the character may stop for it again, and whether they have talked. */
  due?: number;
  met?: boolean;
  /** Its entry in the list of drawn objects. */
  from?: Drawn;
}

interface Drawn {
  ss: Stroke[];
  pan: number;
  treasure?: boolean;
  by?: "human" | "agent";
  form?: Form;
  problem?: Pick<Problem, "text" | "tries">;
  z?: number;
}

export interface Tip {
  text: string;
  yes: string;
  no: string;
  at: Point;
  /** Already accepted; the tag only offers to undo it. */
  settled: boolean;
}

/** Where the person's drawing sits in the square character picture. It depends only on their own strokes, so it never moves. */
export function frame(strokes: Stroke[], size: number) {
  const b = box(strokes), k = Math.min(3 * (size / 560), (size * 0.68) / Math.max(b.w, 1), (size * 0.68) / Math.max(b.h, 1));
  return {
    k,
    toPicture: (q: Point): Point => [size / 2 + (q[0] - b.cx) * k, size / 2 + (q[1] - b.cy) * k],
    toPage: (q: Point): Point => [b.cx + (q[0] - size / 2) / k, b.cy + (q[1] - size / 2) / k],
  };
}

/** What belongs to a page and stays behind when it is turned. The rest, such as the character's looks, is shared. */
const LEAF = [
  "hero", "props", "drawn", "pan", "grow", "emote", "mood", "ideas", "on", "accepted", "refused", "nextOffer",
  "mate", "trail", "egg", "bird", "cloud", "hopAt", "storm", "nextStorm", "problem", "answer", "style", "physics", "deep", "pop", "stroll", "crowded", "offered", "stormed", "talked", "riding",
] as const;

export const PEN = 6;
/** The world is a loop of four landscapes. */
export const ZONE = 1000;
export const LOOP = ZONE * 4;

export class World {
  W = 0;
  H = 0;
  /** Ground level. */
  G = 0;
  /** Seconds since the start. The only clock there is. */
  T = 0;
  calm: boolean;
  agent: boolean;
  /** Runs proposals from agents. Set by whoever creates the world. */
  readonly sandbox: Sandbox | null;
  private baseDark: boolean;
  private random: () => number;

  mode: "draw" | "live" | "origin" = "draw";
  caption: { title: string; sub: string; agent?: boolean } = { title: "Draw someone", sub: "A blob with legs is plenty. Your lines are what will walk." };
  /** Until then the agent's line stays, and the world's own small remarks are skipped. */
  private holdCaption = 0;
  tip: Tip | null = null;

  strokes: Stroke[] = [];
  /** The stroke being drawn now. */
  current: Stroke | null = null;
  private pen: { smooth?: boolean; mirror?: number } = {};
  /** Earlier and undone versions of the drawing. */
  private past: Stroke[][] = [];
  private future: Stroke[][] = [];
  /** Where the eraser was last, and whether it has hit anything since it came down. */
  private rubber: { at: Point; hit: boolean } | null = null;
  /** The current stroke began on the character, or just after another that did. It holds still meanwhile. */
  private onHero = false;
  private posing = 0;
  private stuck = 0;
  /** Other changes to the character that the agent has not heard about. */
  private touchUps = { erased: 0, coloured: 0 };
  private objectTouched: { what: "coloured" | "erased"; at: number } | null = null;
  /** Where the person tapped, for one step. */
  tapped: Point | null = null;
  /** Finished strokes that wait to become an object. */
  pending: Stroke[] = [];
  private flushAt: number | null = null;

  hero: Hero | null = null;
  name = "";
  emote: { kind: Emote; since: number; until: number } | null = null;
  /** Lines the agent added to the character. They are numbered after the person's own. */
  private added: Stroke[] = [];
  private erased = new Set<number>();
  private colours: Record<number, number> = {};
  /** Colours inside closed lines, by stroke number. */
  private fills: Record<number, number> = {};
  private size = 1;
  /** Corrected parts by stroke number. */
  private rigFix: RigFix = {};
  goal: { text: string; found: number; total: number } | null = null;
  /** The agent's dance or panic wears off, and the person's own choice comes back. */
  mood: { until: number; before: Act } | null = null;
  idle: Hero | null;
  props: Prop[] = [];
  /** How far the hero has carried the view along the loop. */
  pan = 0;
  /** 0..1, how far the scenery has grown. */
  grow = 0;

  ideas: Idea[] = [...IDEAS];
  /** Ids of ideas that are switched on. */
  on = new Set<string>();
  offer: Idea | null = null;
  private accepted: string[] = [];
  private refused: string[] = [];
  private nextOffer = 5;
  private tipEnd = 0;
  /** An agent's proposal that gets no answer goes away by itself. */
  private ignoreAt = 0;
  mate: Hero | null = null;
  trail: Point[] = [];
  egg: { prop: Prop; t: number } | null = null;
  bird: { x: number; y: number } | null = null;
  cloud: { x: number; y: number } | null = null;
  private hopAt = 0;

  storm: { x: number; y: number; age: number; bolt: number[] } | null = null;
  private nextStorm = 2;
  private seenThunder = false;

  /** Objects in the order they were drawn, for the origin replay. */
  drawn: Drawn[] = [];
  pages: Page[] = [{ scene: null, lines: [], kept: null }];
  /** The open page. */
  at = 0;
  /** A page on its way: which one was open before, and since when. */
  turn: { from: number; since: number } | null = null;
  lens: Lens | null = null;
  leaving: Leaving | null = null;
  /** The agent's next page, waiting until the person has finished a line. */
  private nextPage: Extract<Input, { type: "page" }> | null = null;
  style: Style = "scribble";
  /** The character rolls on this page. */
  physics = false;
  /** The page has popped up, and when it did, or when it went flat again. Null: it was always flat. See depth.ts. */
  deep = false;
  pop: number | null = null;
  /** Does everything wait for its moment? Not in old logs. See pace.ts. */
  paced = false;
  pace = pace();
  crowded = false;
  /** What has happened by itself on this page already: ideas offered, thunder, talks. */
  offered = 0;
  stormed = false;
  talked = 0;
  /** On a popped-up page one walks about in the depth, too, and nothing lands beyond the edges. Not in old logs. See roam.ts. */
  wide = false;
  /** Where the character is going there, and how far back the person is drawing. */
  stroll: { z: number; until: number } | null = null;
  desk: number | null = null;
  /** What it has stopped for, and what it carries. See beats.ts. */
  beat: Beat | null = null;
  carried: { thing: Prop; until: number } | null = null;
  /** Can it ride on things for as long as it likes? Not in old logs. Then: on what, and on what as soon as it can. See ride.ts. */
  rides = false;
  riding: Ride | null = null;
  boarding: { thing: Prop; until: number } | null = null;
  /** Does it stop by itself, too? Not in old logs. Then: not before this time, and when it next takes a rest. */
  acts = false;
  /** Do friends come along to a new page? Not in old logs. */
  private company = false;
  breathe = 0;
  restAt = 0;
  /** Do things that are drawn later come alive, too? Not in old logs. */
  private lively = false;
  /** What kind of body the character has, on every page. Null: two legs, or hopping. */
  form: Form | null = null;
  /** The style is changing: from which one, and since when. */
  restyle: { from: Style; since: number } | null = null;
  wishes: Wish[] = [];
  private asked = 0;
  problem: Problem | null = null;
  answer: Answer | null = null;
  /** Set anew in every step: how much faster the character walks, and how high it sits on what it rides. */
  haste = 1;
  perch = 0;
  private things = 0;
  origin: { n: number; total: number; rate: number; half?: boolean } | null = null;
  private lastActive = 0;
  private quietTold = 0;
  private timers: { at: number; run: () => void }[] = [];

  onEvent: (event: WorldEvent) => void = () => {};
  onRumble: (seed: number) => void = () => {};

  constructor(o: Options, sandbox: Sandbox | null = null) {
    this.sandbox = sandbox;
    this.agent = !!o.agent;
    this.random = seeded(o.seed);
    this.calm = !!o.calm;
    this.baseDark = !!o.dark;
    this.resize(o.W, o.H);
    this.idle = birth(this, potato(this.W * 0.3, this.G - 60), true);
  }

  // ---- facts about the scene

  /** The strongest wish of the agents' proposals that are on. */
  private wish<K extends keyof Mods>(key: K): Mods[K] | undefined {
    if (!this.on.size) return undefined;
    for (const p of this.ideas) if (p instanceof ScriptIdea && this.on.has(p.id) && p.mods[key] !== undefined) return p.mods[key];
  }
  get dark() {
    return LOOKS[this.style].dark ?? this.wish("dark") ?? (this.scene ? MOODS[this.scene.mood][2] : this.baseDark) !== this.on.has("night");
  }
  get scene() {
    return this.pages[this.at].scene;
  }
  /** The character is not on this page. */
  get away() {
    return this.scene?.hero.doing === "away";
  }
  get nightFell() {
    return this.on.has("night") || !!this.wish("dark");
  }
  get gravity() {
    return (this.on.has("float") ? 420 : 1500) * (this.wish("gravity") ?? 1);
  }
  headY() {
    return this.G - this.hero!.h * this.hero!.k - (this.hero!.alt ?? 0);
  }
  sun() {
    const small = this.W < 560, R = small ? 22 : 32;
    return { R, x: this.W - R * 2 - 14, y: small ? 205 : 150 };
  }
  wrapX(x: number) {
    return mod(x + (LOOP - this.W) / 2, LOOP) - (LOOP - this.W) / 2;
  }
  /** Is the hero up and is nothing being drawn? */
  get roams() {
    return this.wide && this.deep && !this.physics;
  }
  private get flowing() {
    return this.hero?.state === "live" && !this.current && !this.pending.length;
  }

  // ---- inputs

  apply(i: Input, now = false) {
    if (this.paced && !now) {
      if (!NOT_HUMAN.includes(i.type) && i.type !== "down" && i.type !== "move" && i.type !== "peek") interrupted(this);
      if (held(this, i)) return;
    }
    if (!NOT_HUMAN.includes(i.type)) {
      this.lastActive = this.T;
      this.quietTold = 0;
    }
    switch (i.type) {
      case "resize": return this.resize(i.W, i.H);
      case "theme": this.baseDark = i.dark; return;
      case "down": return this.penDown(i);
      case "move": return this.penMove(i.p, i.w);
      case "up": return this.penUp(i.taper);
      case "fill": return this.fill(i.c, i.at);
      case "rub": return this.rub(i.p, i.phase);
      case "undo": return this.travel(this.past, this.future);
      case "redo": return this.travel(this.future, this.past);
      case "go":
        if (this.mode !== "draw" || !this.strokes.length) return;
        this.go();
        this.lively = !!i.lively;
        this.acts = !!i.acts;
        this.company = !!i.company;
        this.wide = !!i.roams;
        this.paced = !!i.paced;
        this.rides = !!i.rides;
        // First somebody is born, and one looks at them.
        this.pace.quiet = this.T + 6;
        this.breathe = this.T + 4;
        this.restAt = 0;
        if (i.roll && this.hero && isRound(this.hero)) this.physics = true;
        else if (i.forms && this.hero) this.setForm(guessForm(this.hero));
        this.born();
        return;
      case "interact": {
        if (i.how === "ride") {
          // Without a number: the newest thing that carries somebody.
          const o = i.thing === undefined ? this.props.findLast(rideable) : this.props.find((o) => o.id === i.thing);
          if (!o || !this.rides || this.mode !== "live") return;
          if (i.form && o.body?.form !== i.form) this.enliven(o, i.form);
          return this.ride(o);
        }
        const o = i.thing === undefined ? null : this.props.find((o) => o.id === i.thing);
        if (o === undefined || this.hero?.state !== "live" || this.mode !== "live") return;
        if (o) o.met = true;
        return begin(this, i.how, o, i.lines);
      }
      case "enliven": {
        const o = this.props.find((o) => o.id === i.thing);
        return o && this.enliven(o, i.form);
      }
      case "done": return this.finish();
      case "form": return this.setForm(i.form);
      case "physics": return this.setPhysics(i.on);
      case "act":
        if (this.beat) stop(this);
        if (this.mode === "live") this.hero!.act = i.act;
        this.mood = null;
        return;
      case "yes": return this.yes();
      case "no": return this.no();
      case "origin": return this.startOrigin();
      case "fresh": return this.fresh();
      case "talk":
        this.tell("human", i.text);
        if (this.mode === "live") addWish(this, ++this.asked, i.text);
        else this.caption = { ...this.caption, sub: `You: ${i.text}` };
        this.onEvent({ type: "human_spoke", text: i.text, ...(this.mode === "live" && { wish: this.asked }), ...this.unsolved });
        return;
      case "say":
        if (i.wish) {
          const { id, what, where, thing } = i.wish, wish = this.wishes.find((q) => q.id === id);
          if (wish?.state === "heard") Object.assign(wish, { text: what, where, thing, state: "promised", since: this.T });
        }
        return this.speak(i.line);
      case "clear": return this.clear(i.things);
      case "crowd": this.crowded = i.on; return;
      case "hush": this.pace.quiet = Math.max(this.pace.quiet, this.T + i.seconds); return;
      case "style": return this.setStyle(i.style);
      case "deep": return this.setDeep(i.on);
      case "wish_done":
        for (const q of this.wishes) if (q.id === i.id) settle(this, q, "done");
        return;
      case "problem": return this.setProblem(i);
      case "answer": return this.tryAnswer(i);
      case "peek":
        if (this.mode === "live" && !this.origin && !this.leaving && i.p.length) this.onEvent({ type: "human_looked_closer", ...look(this, i.p) });
        return;
      case "leaf": return this.leaf(i.to);
      case "page":
        if (this.current || this.pending.length) this.nextPage = i;
        else this.openPage(i);
        return;
      case "name": this.name = i.name; return;
      case "move_hero": return this.moveHero(i.move);
      case "emote": this.emote = { kind: i.emote, since: this.T, until: this.T + 4 }; return;
      case "drop": return this.drop(i);
      case "fix_rig":
        for (const { stroke, part } of i.changes) this.rigFix[stroke] = part;
        return this.reshape();
      case "draw_on": return this.drawOn(i.strokes);
      case "recolour":
        for (const { n } of this.figure()) if (!i.strokes || i.strokes.includes(n)) (i.inside ? this.fills : this.colours)[n] = i.c;
        return this.reshape();
      case "erase": return this.erase(i.strokes);
      case "resize_hero":
        this.size = i.size;
        return this.reshape();
      case "goal": this.goal = i.text ? { text: i.text, found: 0, total: this.props.filter((o) => o.treasure).length } : null; return;
      case "offer": return this.receive(i.proposal, !!i.asked);
      case "switch": return this.agentSwitch(i.id, i.on);
    }
  }

  speak(line: string) {
    this.caption = { title: line, sub: "", agent: true };
    this.holdCaption = this.T + 7;
    spoke(this, line);
    this.tell("agent", line);
    // Whatever was not promised was only talk, and has its answer now.
    for (const q of this.wishes) if (q.state === "heard") settle(this, q, "gone");
  }
  /** Writes it in the book. */
  private tell(who: "agent" | "human", text: string) {
    const { lines } = this.pages[this.at];
    if (this.mode !== "draw" && lines.length < 60) lines.push({ who, text });
  }

  // ---- problems

  /** For events, so that the agent knows what an answer may be for. */
  private get unsolved() {
    return this.problem && !this.problem.solved && { problem: this.problem.text };
  }
  /** The person's or the agent's dance comes first. */
  get busy() {
    return !!this.mood;
  }

  private setProblem({ text, line, strokes, size, tries }: Extract<Input, { type: "problem" }>) {
    const h = this.hero;
    if (this.mode !== "live" || !h || this.away || this.origin) return;
    if (this.problem && !this.problem.solved) this.props = this.props.filter((o) => o !== this.problem!.prop);
    // On the road it is ahead, on a page on the other side.
    const k = size / 100, x = !this.scene ? h.x + h.face * this.W * 0.4 : this.W * (h.x < this.W / 2 ? 0.7 : 0.3);
    const ss = strokes.map((s) => ({ ...s, p: through(...s.p.map((q): Point => [x + (q[0] - 50) * k, 30 + q[1] * k])) }));
    const from: Drawn = { ss, pan: this.pan, by: "agent", problem: { text, tries } };
    this.drawn.push(from);
    this.block(Object.assign(this.addProp(ss), { from, by: "agent" as const }), text, tries);
    this.speak(line);
    this.onEvent({ type: "problem_set", text });
  }
  private block(prop: Prop, text: string, tries: string[]) {
    this.answer = null;
    this.problem = { text, tries, prop, tried: 0, phase: "approach", until: 0, solved: false };
  }

  private tryAnswer({ thing: id, use, outcome, works, line, after }: Extract<Input, { type: "answer" }>) {
    if (this.mode !== "live" || !this.unsolved) return;
    if (this.riding && (use === "ride" || (id && id === this.riding.thing.id))) getOff(this, true);
    const own = this.props.filter((o) => o !== this.problem!.prop && !o.held);
    const thing = use === "talk" ? null : ((id ? own.find((o) => o.id === id) : own.findLast((o) => o.by === "human")) ?? null);
    for (const o of this.props) if (o === this.answer?.thing) o.held = undefined;
    this.answer = { thing, use: thing ? use : "talk", outcome, works, after, phase: "fetch", since: this.T };
    this.mood = null;
    this.speak(line);
  }

  /** It goes there and gets on, now or as soon as it has its hands free. */
  ride(thing: Prop) {
    if (this.answer || this.leaving || this.turn || this.hero?.state !== "live") this.boarding = { thing, until: this.T + 15 };
    else begin(this, "ride", thing);
  }

  /** They shrink and are gone. What the person drew stays, and so does an open problem. */
  private clear(things: number[]) {
    const open = this.problem && !this.problem.solved ? this.problem.prop : null;
    for (const o of this.props) if (things.includes(o.id) && o.by === "agent" && o !== open && o !== this.answer?.thing && o !== this.riding?.thing) o.gone ??= this.T;
  }
  private stepLeaving() {
    const left = (o: Prop) => o.gone !== undefined && (this.calm || this.T - o.gone > 0.7);
    for (const o of this.props) if (o.gone !== undefined) Object.assign(o, { free: true, k: Math.max(0.02, 1 - (this.T - o.gone) / 0.7) });
    if (!this.props.some(left)) return;
    this.drawn = this.drawn.filter((d) => !this.props.some((o) => left(o) && o.from === d));
    this.props = this.props.filter((o) => !left(o));
    if (this.goal && !this.props.some((o) => o.treasure) && this.goal.found < this.goal.total) this.goal = null;
  }

  cheer() {
    this.feel("heart");
    this.mood = { until: this.T + 2.2, before: "walk" };
    if (this.hero) this.hero.act = "dance";
  }

  // ---- pages

  /** Somebody else decided to go elsewhere first: the page behind the door is turned to later. */
  private wait() {
    if (!this.leaving) return;
    this.nextPage = { ...this.leaving.page, way: undefined };
    this.leaving = null;
  }
  /** It has gone through the door, or the door is no more. */
  /** Whoever lives, or has joined, goes where the character goes. Through a magnifying glass it goes alone. */
  private friends({ alone }: { alone?: boolean }, way: string) {
    if (!this.company || alone || (way !== "turn" && way !== "door")) return [];
    const open = this.problem && !this.problem.solved ? this.problem.prop : null;
    return this.props.filter((o) => (o.body || o.follows) && o !== open && !o.owner && !o.treasure).slice(-3);
  }
  /** They stay on the page they come from as well, as the character does, and keep their numbers. */
  private arrive(friends: Prop[], k: number) {
    const h = this.hero!;
    return friends.map((o, i) => {
      const wide = o.w * k, x = Math.max(wide / 2 + 8, Math.min(this.W - wide / 2 - 8, h.x - h.face * ((h.w * h.k + wide) / 2 + 20 + i * 60)));
      const ss = o.ss.map((s) => ({ ...s, p: s.p.map((q): Point => [x + q[0] * k, this.G + q[1] * k]) })), from: Drawn = { ss, pan: 0, by: o.by, form: o.body?.form };
      const c = Object.assign(this.addProp(ss), { id: o.id, x, y: this.G, vy: 0, by: o.by, from, follows: o.follows, free: o.free, met: true });
      this.things--; // it has its old number
      this.drawn.push(from);
      if (o.body) this.enliven(c, o.body.form!);
      if (o.asked) c.asked = true;
      return c;
    });
  }
  leave() {
    if (this.leaving) this.openPage(this.leaving.page);
  }
  private setForm(form: Form | null) {
    if (!this.hero || this.mode !== "live") return;
    this.form = form;
    this.setPhysics(false);
    this.reshape();
    Object.assign(this.hero, { bob: 0, tilt: 0 });
  }
  private setPhysics(on: boolean) {
    if (this.mode !== "live" || on === this.physics) return;
    this.physics = on;
    const h = this.hero;
    if (h?.roll) Object.assign(h, { roll: undefined, air: h.y < this.G - 1, jx: h.roll.vx, spin: 0, tilt: 0 });
    // What hung in the air comes down.
    if (!on) for (const o of this.props) if (o.solid) Object.assign(o, { solid: undefined, vy: 1 });
  }
  private setDeep(on: boolean, wait = 0) {
    if (this.mode !== "live" || on === this.deep) return;
    this.deep = on;
    this.pop = this.T + (this.calm ? 0 : wait);
    this.stroll = null;
    if (this.roams) scatter(this);
  }
  /** On a popped-up page nobody is mirrored. They turn around. */
  private turnBodies(dt: number) {
    for (const h of [this.hero, this.mate, ...this.props.map((o) => o.body)])
      if (h) {
        const away = h.away ?? 0, to = h.face < 0 ? Math.PI - away : away;
        h.yaw = h.yaw === undefined ? to : h.yaw + (to - h.yaw) * Math.min(1, dt * 9);
      }
  }
  /** What is the same for everybody in the depth, also on a page where one cannot walk about. */
  private stepDepth(dt: number) {
    if (this.desk !== null && !this.current && !this.pending.length) this.desk = null;
    if (this.hero) this.hero.away = 0;
    if (this.mate && this.hero) this.mate.z = (this.mate.z ?? 0) + ((this.hero.z ?? 0) - 30 - (this.mate.z ?? 0)) * Math.min(1, dt * 2);
    if (this.roams) return;
    // A ball and its ramps are all in one plane.
    if (this.physics) for (const o of [this.hero, ...this.props]) if (o?.z) o.z *= Math.exp(-dt * 4);
    // On a flat page one cannot stand beyond the edge.
    if (this.scene) for (const o of this.props) if (!o.held && !o.vy) {
      const [l, r] = sides(this, o), edge = Math.min(o.w / 2, this.W / 2);
      if (o !== this.answer?.thing && o !== this.problem?.prop) o.x = Math.max(l + edge - o.w * 0.4, Math.min(r - edge + o.w * 0.4, o.x));
    }
  }
  private setStyle(style: Style) {
    if (this.mode === "draw" || style === this.style) return;
    this.restyle = this.calm || this.turn ? null : { from: this.style, since: this.T };
    this.style = style;
  }
  /** The same world in another style. Only for drawing. */
  inStyle(style: Style): World {
    return Object.assign(Object.create(this), { style, restyle: null });
  }

  /** The world as it looks on another page. Only for drawing. */
  seen(n: number): World {
    const { kept } = this.pages[n];
    if (n === this.at || !kept) return this;
    return Object.assign(Object.create(this), kept, { at: n, mode: "live", offer: null, turn: null, pending: [], current: null, idle: null, wishes: [], beat: null, restyle: null, lens: null, leaving: null });
  }

  /** Puts the open page away and opens another. Offers without an answer come along. */
  /** Nothing is left in the air, on the head or half said when this scene is left. */
  private settleDown() {
    if (this.beat) stop(this);
    letGo(this);
  }
  private goTo(n: number) {
    this.flush();
    this.settleDown();
    if (this.offer instanceof ScriptIdea) this.offer.off(this);
    this.closeTip();
    const waiting = this.ideas.filter((p) => p instanceof ScriptIdea && !this.accepted.includes(p.id) && !this.refused.includes(p.id));
    this.ideas = this.ideas.filter((p) => !waiting.includes(p));
    const me = this as unknown as Record<string, unknown>, from = this.at;
    this.pages[from].kept = Object.fromEntries(LEAF.map((k) => [k, me[k]]));
    this.at = n;
    this.restyle = this.lens = null;
    this.turn = this.calm ? null : { from, since: this.T };
    this.posing = 0;
    const page = this.pages[n];
    if (page.kept) {
      Object.assign(this, page.kept);
      page.kept = null;
      this.reshape(); // the character may have changed meanwhile
    } else {
      this.props = [];
      this.drawn = [];
      this.pan = this.grow = this.hopAt = 0;
      this.emote = this.mood = this.mate = this.egg = this.bird = this.cloud = this.storm = null;
      this.problem = this.answer = null;
      this.trail = [];
      this.ideas = [...IDEAS];
      this.on = new Set();
      this.accepted = [];
      this.refused = [];
      this.nextOffer = 5;
      this.deep = false;
      this.pop = this.stroll = null;
      this.crowded = this.stormed = false;
      this.offered = this.talked = 0;
      this.riding = this.boarding = null;
      this.place();
    }
    this.ideas.push(...waiting);
  }

  /** Puts the character where the scene wants it. */
  private place() {
    const at = this.scene?.hero ?? { at: 35, size: 1, doing: "walk" as const }, x = (this.W * at.at) / 100, h = this.shaped();
    this.hero = Object.assign(h, {
      state: "live" as const, k: h.goal, x, y: this.G, face: at.at > 55 ? -1 : 1, act: at.doing === "away" ? ("stand" as const) : at.doing,
    });
  }

  private leaf(to: number) {
    if (this.mode !== "live" || this.origin || this.current || to === this.at || to < 0 || to > this.pages.length || to >= MOST_PAGES) return;
    const blank = to === this.pages.length;
    if (blank) this.pages.push({ scene: { mood: "day", sun: false, backdrop: [], hero: { at: 30, size: 1, doing: "walk" }, since: this.T }, lines: [], kept: null });
    this.nextPage = this.leaving = null;
    this.goTo(to);
    this.announce(blank ? "A new page" : (this.pages[to].lines.find((l) => l.who === "agent")?.text ?? "Back here"), blank ? "Draw something on it, or say where we are." : "");
    this.onEvent({ type: "human_turned_page", page: to + 1, of: this.pages.length, ...(blank && { empty: true }) });
  }

  private openPage({ text, scene, bring = [], here, style, physics, deep, ...how }: Extract<Input, { type: "page" }>) {
    this.nextPage = null;
    if (this.mode !== "live" || this.origin) return;
    const page = { text, scene, bring, here, style, physics, deep, ...how }, link = here ? null : linkTo(this, page);
    const door = link?.way === "door" ? this.props.find((o) => o.id === how.thing) : undefined;
    if (door && !this.leaving && !this.away && !this.calm && this.pages.length < MOST_PAGES) {
      // First it has to get there. The page opens when it has gone in.
      const mount = this.riding && this.riding.thing !== door ? this.riding.thing : undefined;
      getOff(this, true);
      this.leaving = { page, door, since: this.T, phase: "walk", k: 1, x: 0, y: door.y, ...(mount && { mount }) };
      this.answer = this.mood = null;
      if (door.held) door.held = undefined;
      return;
    }
    const way = link?.way ?? "turn", mount = way === "turn" || way === "door" ? (this.riding?.thing ?? this.leaving?.mount) : undefined;
    this.leaving = null;
    if (door && this.problem && !this.problem.solved) {
      // Whoever has left through a door has left the problem behind, too.
      const { prop, text } = this.problem;
      this.problem.solved = prop.free = true;
      if (prop.from) prop.from.problem = undefined;
      this.answer = null;
      this.onEvent({ type: "problem_solved", text, how: "door", thing: door.id });
    }
    const backdrop = scene.backdrop.map((s) => ({ ...s, p: through(...s.p.map((q): Point => [q[0] * 10, q[1] * 10])).map((q): Point => [q[0] / 10, q[1] / 10]) }));
    const drawn: Scene = { ...scene, backdrop, since: this.T + (here || this.calm ? 0 : TURN / 2) };
    if (here) {
      if (style) this.setStyle(style);
      if (physics !== undefined) this.setPhysics(physics);
      if (deep !== undefined) this.setDeep(deep);
      if (how.crowded !== undefined) this.crowded = how.crowded;
      this.pages[this.at].scene = drawn;
      this.pan = 0;
      // Hats and followers stay on. Only the character may move.
      const { act, ss } = this.hero!;
      this.place();
      this.hero!.ss.push(...ss.filter((s) => s.hat));
      if (scene.hero.doing === "walk") this.hero!.act = act;
    } else {
      if (this.pages.length >= MOST_PAGES) return;
      const friends = this.friends(page, way).filter((o) => o !== mount), was = this.hero!.goal;
      const along = this.ideas.filter((p) => bring.includes(p.id) && this.on.has(p.id));
      this.pages.push({ scene: drawn, lines: [], kept: null, ...(link && { link: { page: this.at, ...link } }) });
      this.goTo(this.pages.length - 1);
      if (style) this.style = style;
      if (physics !== undefined) this.setPhysics(physics);
      // First it is a page like any other.
      if (deep) this.setDeep(true, TURN + 0.4);
      if (how.crowded) this.crowded = true;
      if (door && !this.away) {
        // The other side of the same door.
        const k = scene.hero.size, o = this.addProp(door.ss.map((s) => ({ ...s, p: s.p.map((q): Point => [q[0] * k, q[1] * k]) })));
        Object.assign(o, { x: this.hero!.x, y: this.G, vy: 0, free: true, by: "agent" });
      }
      if (!this.away) this.arrive(friends, this.hero!.goal / was);
      // What it rides on comes along, even when nobody else does.
      if (mount && !mount.owner && !this.away) board(this, this.arrive([mount], (this.hero!.goal / was) * (mount.k ?? 1))[0]);
      for (const p of along) {
        if (p instanceof ScriptIdea) this.ideas.push(p.copy());
        this.accepted.push(p.id);
        this.switchOn(p.id);
      }
    }
    this.speak(text);
    this.onEvent({ type: "page_turned", page: this.at + 1, of: this.pages.length });
  }

  /** A turning point, which replaces whatever is on the page. */
  private announce(title: string, sub = "") {
    this.caption = { title, sub };
    this.holdCaption = 0;
  }
  /** A small remark, which does not interrupt the agent. */
  private say(title: string, sub = "") {
    if (this.T >= this.holdCaption) this.announce(title, sub);
  }

  // ---- the agent's small changes

  private moveHero(move: Act | "jump" | "turn") {
    const h = this.hero;
    if (this.mode !== "live" || h?.state !== "live") return;
    if (this.beat) stop(this);
    if (move === "turn") h.face *= -1;
    else if (move === "jump") {
      if (!h.air) this.leap(h, 620, 60);
    } else {
      const before = this.mood?.before ?? h.act;
      this.mood = move === "walk" || move === "stand" ? null : { until: this.T + 6, before };
      h.act = move;
    }
  }

  private drop({ strokes, size, where, count = 1, treasure = false, form, depth, ride, asked }: Extract<Input, { type: "drop" }>) {
    const h = this.hero;
    if (this.mode !== "live" || !h) return;
    const k = size / 100, first = h.x + h.face * this.W * (where === "ahead" ? 0.35 : -0.25);
    for (let n = 0; n < count; n++) {
      // Several things are spread along the way ahead, so that finding them takes a walk.
      const x = first + h.face * n * Math.min(450, (LOOP * 0.8) / count);
      const ss = strokes.map((s) => ({ ...s, p: through(...s.p.map((q): Point => [x + (q[0] - 50) * k, 30 + q[1] * k])) }));
      const from: Drawn = { ss, pan: this.pan, treasure, by: "agent" };
      this.drawn.push(from);
      const o = Object.assign(this.addProp(ss), { treasure, from, by: "agent" as const });
      if (asked) o.asked = true;
      if (this.wide && this.scene) this.keepIn(o, n, count);
      if (this.roams) from.z = o.z = reached(this, treasure || !!depth, depth);
      if (form && !treasure) this.enliven(o, form);
      if (ride && !n && !treasure && this.rides) this.boarding = { thing: o, until: this.T + 15 };
    }
    if (treasure && this.goal) this.goal.total += count;
  }

  /** A drawn page has edges, and what lies beyond them would never be found. Several things share the way that is left. */
  private keepIn(o: Prop, n: number, count: number) {
    const h = this.hero!, edge = o.w / 2 + 10;
    if (o.x >= edge && o.x <= this.W - edge) return;
    const wide = this.W - edge * 2, start = (h.x - edge) / wide, u = mod(start + (n + 1) / (count + 1), 1);
    o.x = edge + wide * u;
  }

  /** The character as it is now: the person's strokes and the agent's, with their numbers. */
  figure() {
    return [...this.strokes, ...this.added]
      .map((s, i) => ({ s: { ...s, c: this.colours[i + 1] ?? s.c, ...(i + 1 in this.fills && { in: this.fills[i + 1] }) }, n: i + 1 }))
      .filter(({ n }) => !this.erased.has(n));
  }

  private shaped() {
    const figure = this.figure(), fix: RigFix = {};
    figure.forEach(({ n }, i) => this.rigFix[n] && (fix[i] = this.rigFix[n]));
    const h = birth(this, figure.map((f) => f.s), false, fix);
    h.ss.forEach((s, i) => (s.n = figure[i].n));
    if (this.form) {
      h.form = this.form;
      shapeAs(this.form, h.ss);
    }
    h.goal *= this.size * (this.scene?.hero.size ?? 1);
    return h;
  }

  /** Gives the living character its new shape without interrupting what it is doing. */
  private reshape() {
    const h = this.hero;
    if (!h) return;
    const { ss, w, h: height, B, legs, goal, form } = this.shaped();
    Object.assign(h, { ss: [...ss, ...h.ss.filter((s) => s.hat)], w, h: height, B, legs, goal, ...((form || h.form) && { form }) });
  }

  private drawOn(strokes: (Stroke & { part: Part })[]) {
    if (!this.strokes.length) return;
    const { toPage } = frame(this.strokes, 100);
    for (const s of strokes) {
      this.added.push({ c: s.c, f: s.f, p: through(...s.p.map(toPage)) });
      this.rigFix[this.strokes.length + this.added.length] = s.part;
    }
    this.reshape();
  }

  private erase(numbers: number[]) {
    const left = this.figure().filter(({ n }) => !numbers.includes(n));
    if (!left.some(({ s }) => !s.u)) return; // somebody has to stay
    for (const n of numbers) this.erased.add(n);
    this.reshape();
  }

  private agentSwitch(id: string, on: boolean) {
    if (this.mode !== "live" || this.hero?.state !== "live" || !this.ideas.some((p) => p.id === id)) return;
    if (this.offer?.id === id) this.no();
    this.accepted = this.accepted.filter((i) => i !== id);
    this.refused = this.refused.filter((i) => i !== id);
    (on ? this.accepted : this.refused).push(id);
    if (on === this.on.has(id)) return;
    if (this.tip?.settled) this.closeTip(); // its undo would hit the wrong thing now
    if (on) this.switchOn(id);
    else this.switchOff(id);
  }

  private stepTreasure() {
    const h = this.hero;
    if (this.mode !== "live" || h?.state !== "live" || this.away) return;
    for (const o of this.props) {
      if (!o.treasure || o.vy || apart(this, o) || Math.abs(o.x - h.x) > (h.w * h.k + o.w) / 2 || h.y < o.y - o.h - 10) continue;
      this.props = this.props.filter((p) => p !== o);
      this.emote = { kind: "heart", since: this.T, until: this.T + 1.5 };
      if (this.origin) continue; // the replay only shows it
      const found = this.goal ? ++this.goal.found : 1, left = this.props.filter((p) => p.treasure).length;
      this.onEvent({ type: "treasure_found", found, left });
      if (!left && this.goal) this.onEvent({ type: "goal_reached", goal: this.goal.text });
    }
  }

  private resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.G = H - (W < 560 ? 172 : Math.max(H * 0.2, 104));
    for (const { kept } of this.pages) for (const o of (kept?.props ?? []) as Prop[]) if (!o.vy) o.y = this.G;
    for (const o of this.props) if (!o.vy) o.y = this.G;
  }

  private penDown({ c, at, s, w, smooth, mirror }: Extract<Input, { type: "down" }>) {
    if (this.mode === "origin" || this.current) return;
    this.flushAt = null;
    if (this.idle) this.idle.gone = true;
    this.current = { c, p: [at], ...(s && { s }), ...(w !== undefined && { w: [w] }) };
    this.pen = { smooth, mirror: this.mode === "draw" ? mirror : undefined };
    if (this.roams && !this.pending.length) this.desk = this.hero?.z ?? 0;
    this.onHero = this.touches(at);
  }

  private penMove(points: Point[], widths?: number[]) {
    const s = this.current;
    if (!s) return;
    points.forEach((q, i) => {
      if (dist(q, s.p.at(-1)!) <= 3) return;
      s.p.push(q);
      s.w?.push(widths?.[i] ?? s.w.at(-1)!);
    });
  }

  /** The line under the pen, with its mirror image. */
  drawing() {
    const s = this.current;
    return !s ? [] : this.pen.mirror === undefined ? [s] : mirrored(s, this.pen.mirror);
  }

  private penUp(thin = false) {
    const s = this.current, h = this.hero;
    if (!s) return;
    if (thin && s.w) s.w = taper(s.w);
    if (this.pen.smooth) s.p = smooth(s.p);
    const done = this.drawing();
    this.current = null;
    if (this.mode === "draw") {
      this.redraw([...this.strokes, ...done]);
      if (this.strokes.length === 1) this.say("Go on", "Add legs, a face, whatever it needs.");
      return;
    }
    if (this.onHero && !this.pending.length && (length(s) >= 8 || this.T < this.posing) && this.belongs(s)) return this.stick(s);
    if (length(s) < 8 && !this.pending.length) {
      const [x, y] = s.p[0];
      this.tapped = s.p[0];
      if (
        h?.state === "live" && !this.away && !h.air && Math.abs(x - h.x) < (h.w * h.k) / 2 + 16 &&
        y > h.y - h.h * h.k - 20 && y < h.y + 16
      ) {
        this.leap(h, 620, 40, h.face * 7.6);
        this.say("Hey!", "It felt that.");
        this.onEvent({ type: "character_poked" });
      }
      return;
    }
    this.pending.push(s);
    this.flushAt = this.T + 0.85;
  }

  // ---- the other tools

  /** A new version of the drawing, which undo can take back. */
  private redraw(strokes: Stroke[]) {
    this.past.push(this.strokes);
    this.future = [];
    this.strokes = strokes.some((s) => !s.u) ? strokes : [];
  }
  private travel(from: Stroke[][], to: Stroke[][]) {
    if (this.mode !== "draw" || this.current || !from.length) return;
    to.push(this.strokes);
    this.strokes = from.pop()!;
  }
  get canUndo() {
    return this.mode === "draw" && this.past.length > 0;
  }
  get canRedo() {
    return this.mode === "draw" && this.future.length > 0;
  }

  private fill(c: number, at: Point) {
    if (this.mode === "origin" || this.current) return;
    this.flush();
    const gap = () => this.say("The colour would run out", "Close the gap in the line, then try again.");
    if (this.mode === "draw") {
      const f = fillAt(this.strokes, at);
      return f ? this.redraw(filled(this.strokes, f, c)) : gap();
    }
    if (this.touches(at)) {
      const figure = this.figure(), f = fillAt(figure.map((e) => e.s), this.toBody(at));
      if (f) {
        if ("patch" in f) this.added.push({ c, u: true, p: f.patch });
        else if ("again" in f) this.colours[figure[f.again].n] = c;
        else this.fills[figure[f.inside].n] = c;
        return this.touchUp("coloured");
      }
    }
    for (const o of this.props.toReversed()) {
      const q = beside(this, at, o), f = fillAt(o.ss, [(q[0] - o.x) * (o.body?.face ?? 1), q[1] - o.y]);
      if (!f) continue;
      if (o.from) {
        const b = box(o.from.ss), patch = "patch" in f && { patch: f.patch.map((q): Point => [q[0] + b.cx, q[1] + b.b]) };
        o.from.ss = filled(o.from.ss, patch || f, c);
      }
      o.ss = filled(o.ss, f, c);
      if (o.body) this.enliven(o, o.body.form!);
      this.objectTouched = { what: "coloured", at: this.T + 1.5 };
      return;
    }
    gap();
  }

  private rub(points: Point[], phase: "start" | "move" | "tap") {
    if (this.mode === "origin" || this.current || !points.length) return;
    if (phase === "start") {
      this.flush();
      this.rubber = { at: points[0], hit: false };
    }
    const rubber = this.rubber;
    if (!rubber || (phase === "tap" && rubber.hit)) return;
    const path = [rubber.at, ...points], at = points.at(-1)!;
    rubber.at = at;
    const lines = (ss: Stroke[], points = (i: number) => ss[i].p) => ss.map((s, i) => ({ p: s.u ? [] : points(i), half: (PEN * (s.s ?? 1)) / 2 }));
    /** A tap on colour. The smallest patch wins, because it lies on top. */
    const colourAt = (ss: Stroke[], q: Point) => {
      const size = (s: Stroke) => box([s]).w * box([s]).h;
      return ss.map((s, i) => ({ s, i })).filter(({ s }) => (s.u || s.in !== undefined) && inside(q, s.p)).sort((a, b) => size(a.s) - size(b.s))[0];
    };
    const bare = ({ in: _, ...s }: Stroke): Stroke => s;

    if (this.mode === "draw") {
      let next: Stroke[] | null = null;
      if (phase === "tap") {
        const spot = colourAt(this.strokes, at);
        if (spot) next = spot.s.u ? this.strokes.filter((s) => s !== spot.s) : this.strokes.map((s) => (s === spot.s ? bare(s) : s));
      } else {
        const hits = touched(lines(this.strokes), path, 8);
        if (hits.length) next = this.strokes.filter((_, i) => !hits.includes(i));
      }
      if (!next) return;
      // One sweep of the eraser is one step to undo.
      if (rubber.hit) this.strokes = next.some((s) => !s.u) ? next : [];
      else this.redraw(next);
      rubber.hit = true;
      return;
    }

    const h = this.hero;
    if (h?.state === "live" && path.some((q) => this.touches(q))) {
      this.posing = this.T + 1.2;
      const own = h.ss.filter((s) => !s.hat), local = path.map((q): Point => {
        const [x, y] = this.toBody(q);
        return [x - h.B.cx, y - h.B.b];
      });
      if (phase === "tap") {
        const spot = colourAt(own, local.at(-1)!);
        if (spot) {
          const n = own[spot.i].n!;
          if (spot.s.u) this.erased.add(n);
          else {
            delete this.fills[n];
            const mine = n <= this.strokes.length ? this.strokes : this.added, i = n <= this.strokes.length ? n - 1 : n - 1 - this.strokes.length;
            mine[i] = bare(mine[i]);
          }
          rubber.hit = true;
          return this.touchUp("coloured");
        }
      } else {
        const hits = touched(lines(own, (i) => posed(h, i, this.T)), local, 8 / h.k).map((i) => own[i].n!);
        if (hits.length && own.some((s) => !s.u && !hits.includes(s.n!))) {
          for (const n of hits) this.erased.add(n);
          rubber.hit = true;
          return this.touchUp("erased", hits.length);
        }
      }
    }
    if (phase === "tap") return;
    const gone = this.props.filter((o) => o !== this.egg?.prop && touched(lines(o.ss, linesOf(o, this.T)), path.map((p) => beside(this, p, o)).map((q): Point => [q[0] - o.x, q[1] - o.y]), 8).length);
    if (!gone.length) return;
    this.props = this.props.filter((o) => !gone.includes(o));
    this.drawn = this.drawn.filter((d) => !gone.some((o) => o.from === d));
    rubber.hit = true;
    if (this.answer?.thing && gone.includes(this.answer.thing)) this.answer = null;
    if (this.problem && !this.problem.solved && gone.includes(this.problem.prop)) {
      // Rubbing the problem out is an answer too.
      this.problem.solved = true;
      this.answer = null;
      this.cheer();
      this.onEvent({ type: "problem_solved", text: this.problem.text, how: "erased" });
      return;
    }
    this.objectTouched = { what: "erased", at: this.T + 1.5 };
  }

  private touchUp(what: "erased" | "coloured", count = 1) {
    this.touchUps[what] += count;
    this.posing = this.T + 1.2;
    this.reshape();
  }

  // ---- drawing on the living character

  /** From the page to the coordinates the character was drawn in. */
  private toBody([x, y]: Point): Point {
    const { roll } = this.hero!;
    if (roll) {
      const h = this.hero!, r = radius(h), c = Math.cos(-roll.a), s = Math.sin(-roll.a), dx = x - h.x, dy = y - h.y + r;
      return [(dx * c - dy * s) / h.k + h.B.cx, (dx * s + dy * c + (h.h * h.k) / 2) / h.k + h.B.b];
    }
    const h = this.hero!, dx = x - h.x - h.dx, dy = y - h.y + h.bob, c = Math.cos(-h.tilt), s = Math.sin(-h.tilt);
    return [(dx * c - dy * s) / (h.k * h.face * (1 + h.sq)) + h.B.cx, (dx * s + dy * c) / (h.k * (1 - h.sq)) + h.B.b];
  }
  private inBody(q: Point, margin: number) {
    const { B, k } = this.hero!, [x, y] = this.toBody(q), m = margin / k;
    return x > B.x - m && x < B.r + m && y > B.y - m && y < B.b + m;
  }
  private touches(q: Point) {
    return this.mode === "live" && this.hero?.state === "live" && !this.away && !this.origin && this.inBody(q, 12);
  }
  /** Eyes and buttons lie inside the character; tails and hats begin on one of its lines. */
  private belongs(s: Stroke) {
    if (s.p.filter((q) => this.inBody(q, 12)).length >= s.p.length * 0.8) return true;
    const from = this.toBody(s.p[0]), reach = 16 / this.hero!.k;
    return this.figure().some((f) => f.s.p.some((q) => dist(q, from) < reach));
  }
  private stick(s: Stroke) {
    this.added.push({ ...s, p: s.p.map((q) => this.toBody(q)) });
    this.posing = this.T + 1.2;
    this.stuck++;
    this.reshape();
  }
  private stepPose() {
    if (this.objectTouched && this.T > this.objectTouched.at) {
      this.onEvent({ type: "human_changed_object", what: this.objectTouched.what });
      this.objectTouched = null;
    }
    const { erased, coloured } = this.touchUps;
    if (!(this.stuck + erased + coloured) || this.current || this.T < this.posing) return;
    this.say("Better", "It suits them.");
    this.onEvent({ type: "human_changed_character", strokes: this.stuck, ...(erased && { erased }), ...(coloured && { coloured }) });
    this.stuck = 0;
    this.touchUps = { erased: 0, coloured: 0 };
  }
  /** Has something been drawn, erased or coloured that may still get another stroke? */
  get unfinished() {
    return this.pending.length + this.stuck + this.touchUps.erased + this.touchUps.coloured > 0;
  }
  /** Has this eraser stroke or this patch of colour changed anything? */
  get touchedUp() {
    return this.unfinished || !!this.objectTouched || !!this.rubber?.hit;
  }
  /** Nobody looks at this world any more: ends the agents' code in it. */
  close() {
    for (const ideas of [this.ideas, ...this.pages.map((p) => (p.kept?.ideas ?? []) as Idea[])]) for (const p of ideas) if (p instanceof ScriptIdea) p.off(this);
  }
  private finish() {
    if (this.current) return;
    this.flush();
    this.posing = Math.min(this.posing, this.T);
  }
  private get still() {
    return (!!this.current && this.onHero) || this.T < this.posing || this.away;
  }

  /** How far back the last drawing has found its place. */
  settledAt = 0;
  /** Strokes drawn close together in time become one object. */
  private flush() {
    this.flushAt = null;
    if (!this.pending.length) return;
    const ss = this.roams ? settleIn(this, this.pending) : this.pending, z = this.settledAt;
    this.pending = [];
    const from: Drawn = { ss, pan: this.pan, by: "human" };
    this.drawn.push(from);
    const o = this.addProp(ss);
    Object.assign(o, { from, by: "human" });
    if (this.roams) from.z = o.z = z;
    this.desk = null;
    const form = this.lively ? guessLife(ss) : null;
    if (form) this.enliven(o, form);
    else if (this.physics && !this.origin) hang(o, ss);
    this.say("Into the world it goes", "Draw more, tap your character, or watch how it all began.");
    this.onEvent({ type: "object_drawn", strokes: ss.length, width: Math.round(o.w), height: Math.round(o.h), thing: o.id, ...(form && { moves_as: form }), ...this.unsolved });
  }

  private go() {
    this.wake();
    this.announce("It's alive", "Now draw something in its way, then lift your pen.");
  }

  private isBorn = false;
  private enliven(o: Prop, form: Form | null) {
    if (o.from) o.from.form = form ?? undefined;
    if (!form) {
      if (o.body && !o.held && !o.vy) Object.assign(o, { y: Math.min(o.y, this.G - 1), vy: 1 });
      o.body = undefined;
      return;
    }
    const { face = 1, t = 0, way = 0, alt = 0 } = o.body ?? {};
    o.body = Object.assign(embody(o.ss, form), { face, t, way, alt });
    if (o.solid) Object.assign(o, { solid: false, vy: 1 });
  }
  chance() {
    return this.random();
  }

  private born() {
    if (!this.hero || this.isBorn) return;
    this.isBorn = true;
    const limbs = { leg: 0, arm: 0, hair: 0 };
    for (const s of this.hero!.ss) if (!s.u) for (const e of s.seg) if (!e.ref) limbs[e.kind]++;
    this.onEvent({ type: "character_born", strokes: this.strokes.filter((s) => !s.u).length, legs: limbs.leg, arms: limbs.arm, hair: limbs.hair, ...(this.hero && isRound(this.hero) && { round: true }), ...(this.form && { moves_as: this.form }) });
  }

  private wake() {
    this.hero = this.shaped();
    this.mode = "live";
  }

  private fresh() {
    this.closeTip();
    for (const id of [...this.on]) this.switchOff(id);
    this.pages.forEach((page, n) => {
      if (page.kept) for (const p of page.kept.ideas as Idea[]) if (p instanceof ScriptIdea) p.off(this.seen(n));
    });
    this.pages = [{ scene: null, lines: [], kept: null }];
    this.at = 0;
    this.turn = this.nextPage = null;
    this.mate = null;
    this.ideas = [...IDEAS];
    this.stuck = this.posing = 0;
    this.accepted = [];
    this.refused = [];
    this.nextOffer = 5;
    this.flushAt = null;
    this.strokes = [];
    this.past = [];
    this.future = [];
    this.fills = {};
    this.touchUps = { erased: 0, coloured: 0 };
    this.rubber = this.objectTouched = null;
    this.rigFix = {};
    this.added = [];
    this.erased.clear();
    this.colours = {};
    this.size = 1;
    this.goal = null;
    this.wishes = [];
    this.style = "scribble";
    this.deep = false;
    this.pop = null;
    this.physics = this.isBorn = false;
    this.form = null;
    this.lens = this.leaving = this.beat = this.carried = this.riding = this.boarding = null;
    this.restyle = null;
    this.problem = this.answer = null;
    this.name = "";
    this.emote = this.mood = null;
    this.props = [];
    this.pending = [];
    this.drawn = [];
    this.pan = this.grow = 0;
    this.hero = this.origin = null;
    this.mode = "draw";
    this.announce("Draw someone", "Someone completely different this time.");
    this.onEvent({ type: "started_over" });
  }

  // ---- proposals

  private switchOn(id: string) {
    this.on.add(id);
    const p = this.ideas.find((p) => p.id === id)!;
    this.guarded(p, () => p.on?.(this));
  }
  private switchOff(id: string) {
    if (this.on.delete(id)) this.ideas.find((p) => p.id === id)!.off?.(this);
  }

  private closeTip() {
    this.offer = null;
    this.tipEnd = 0;
    this.tip = null;
  }

  /** Agents' own names for things they may ask of the character. */
  push(what: Act | "jump" | "turn", power = 1) {
    const h = this.hero;
    if (what === "jump") {
      if (h?.state === "live" && !h.air) this.leap(h, 620 * power, 60);
    } else this.moveHero(what);
  }
  feel(kind: Emote) {
    if (this.emote?.kind !== kind) this.emote = { kind, since: this.T, until: this.T + 3 };
  }
  private quietUntil = 0;
  remark(line: string, sub = "") {
    if (this.T < this.quietUntil) return;
    this.quietUntil = this.T + 6;
    this.say(line, sub);
  }

  private receive(proposal: Proposal, asked: boolean) {
    if (this.mode === "draw" || this.ideas.some((p) => p.id === proposal.id)) return;
    this.ideas.push(new ScriptIdea(proposal));
    if (asked) this.agentSwitch(proposal.id, true);
  }

  /** Runs an agent's code. If it misbehaves, it is out, and nothing of it stays. */
  private guarded(p: Idea, run: () => void) {
    try {
      run();
    } catch (error) {
      if (!(p instanceof ScriptIdea)) throw error;
      if (this.offer === p || this.tip?.settled) this.closeTip();
      this.on.delete(p.id);
      p.off(this);
      this.accepted = this.accepted.filter((i) => i !== p.id);
      this.refused.push(p.id);
      this.nextOffer = Math.min(this.nextOffer, 3);
      this.onEvent({ type: "proposal_broke", id: p.id, pitch: p.text, error: String((error as Error).message ?? error) });
    }
  }

  private propose() {
    const free = (p: Idea) => !this.accepted.includes(p.id) && !this.refused.includes(p.id);
    const p = this.ideas.find((p) => free(p) && (!this.agent || p instanceof ScriptIdea));
    if (!p) {
      this.nextOffer = this.agent ? 0 : 1e9;
      return;
    }
    if (this.paced && this.agent && !this.crowded && (this.offered || (this.problem && !this.problem.solved) || !calmFor(this, 2))) return;
    this.offered++;
    if (this.agent) this.ignoreAt = this.T + 30;
    this.offer = p;
    const [x, y] = this.wide ? seenAt(this, p.anchor(this)) : p.anchor(this), pitch = p.pitch(this);
    this.tip = {
      text: pitch, yes: "Do it", no: "No", settled: false,
      at: [Math.max(136, Math.min(this.W - 136, x)), Math.max(170, Math.min(this.G - 50, y))],
    };
    this.onEvent({ type: "proposal_offered", id: p.id, pitch });
  }

  private yes() {
    const p = this.offer;
    if (p) {
      this.offer = null;
      this.accepted.push(p.id);
      this.switchOn(p.id);
      if (!this.on.has(p.id)) return; // it broke at once
      this.nextOffer = 9;
      this.tip = { text: "Done", yes: "Undo", no: "", settled: true, at: this.tip!.at };
      this.tipEnd = this.T + 5;
      this.onEvent({ type: "proposal_accepted", id: p.id, pitch: p.pitch(this) });
    } else if (this.tip?.settled) {
      const id = this.accepted.pop()!;
      this.switchOff(id);
      this.refused.push(id);
      this.closeTip();
      this.nextOffer = 5;
      this.onEvent({ type: "proposal_undone", id });
    }
  }

  private no() {
    const p = this.offer;
    if (!p) return;
    this.refused.push(p.id);
    p.off?.(this); // a ghost may have left something behind
    this.closeTip();
    this.nextOffer = 6;
    this.onEvent({ type: "proposal_refused", id: p.id, pitch: p.pitch(this) });
  }

  // ---- time

  step(dt: number) {
    this.T += dt;
    if (this.pop !== null) this.turnBodies(dt);
    if (this.wide) this.stepDepth(dt);
    this.runTimers();
    if (this.paced) this.stepPace();
    if (this.turn && this.T - this.turn.since > TURN) this.turn = null;
    if (this.restyle && this.T - this.restyle.since > RESTYLE) this.restyle = null;
    if (this.nextPage && !this.origin && !this.current && !this.pending.length) this.openPage(this.nextPage);
    const live = this.mode === "live" && this.hero?.state === "live";
    if (live) {
      this.grow = this.calm ? 1 : Math.min(1, this.grow + dt * 1.2);
      this.follow(dt);
    }
    this.stepStorm(dt);
    this.stepIdle(dt);
    this.stepOrigin(dt);
    this.stepProps(dt);
    if (live && this.leaving) Object.assign(this, { haste: 2.6, perch: 0 });
    else if (live && !this.still && !this.origin) {
      // It does not try its luck while it talks to somebody.
      if (!this.beat || this.beat.auto || this.answer) stepProblem(this, dt);
      stepBeat(this, dt);
    }
    if (this.hero && this.mode === "live" && !this.still) {
      if (live && this.rides && !this.origin) beforeRide(this, dt);
      this.stepHero(this.hero, dt);
      if (this.riding) Object.assign(this.hero, { bob: 0, tilt: 0, alt: 0, sq: Math.min(this.hero.sq, 0.03) });
      hold(this.hero);
      afterRide(this);
    }
    if (live && !this.origin) stepGate(this, dt);
    this.stepPose();
    stepWishes(this, dt);
    this.stepTreasure();
    this.stepIdeas(dt);
    if (this.mood && this.T > this.mood.until) {
      if (this.hero) this.hero.act = this.mood.before;
      this.mood = null;
    }
    if (this.emote && this.T > this.emote.until) this.emote = null;
    this.stepQuiet();
  }

  /** Does the person need company? Only while the character lives and nothing is being drawn. */
  private stepQuiet() {
    if (!this.flowing || this.mode !== "live" || this.origin) return;
    const quiet = this.T - this.lastActive;
    if (this.quietTold >= QUIET.length || quiet < QUIET[this.quietTold]) return;
    this.onEvent({ type: "human_went_quiet", seconds: QUIET[this.quietTold++], ...this.unsolved });
  }

  private stepPace() {
    this.stepLeaving();
    if (this.mode !== "live") return void (this.pace.waiting = []);
    for (let i = next(this); i; i = next(this)) this.apply(i, true);
  }

  private after(seconds: number, run: () => void) {
    this.timers.push({ at: this.T + seconds, run });
  }
  private runTimers() {
    if (this.flushAt !== null && this.T >= this.flushAt) this.flush();
    const due = this.timers.filter((t) => t.at <= this.T).sort((a, b) => a.at - b.at);
    this.timers = this.timers.filter((t) => t.at > this.T);
    for (const t of due) t.run();
  }

  addProp(ss: Stroke[], offset = 0): Prop {
    const b = box(ss);
    const prop: Prop = {
      id: ++this.things,
      ss: ss.map((s) => ({ ...s, p: s.p.map((q): Point => [q[0] - b.cx, q[1] - b.b]) })),
      x: this.wrapX(b.cx + offset), y: Math.min(b.b, this.G - 1),
      w: b.w + PEN, h: b.h + PEN, vy: 1, sq: 0,
    };
    if (this.paced) prop.born = this.T;
    if (this.roams) prop.z = (this.hero?.z ?? 0) - 30;
    this.props.push(prop);
    return prop;
  }

  private shift(d: number) {
    this.pan += d;
    this.hero!.x -= d;
    if (this.storm) this.storm.x -= d;
    for (const o of this.props) o.x = this.wrapX(o.x - d);
  }

  private follow(dt: number) {
    if (!this.flowing) return;
    const h = this.hero!, W = this.W;
    if (this.still || this.scene) return;
    if (this.calm) {
      // No scrolling: jump to the next view at the edge.
      const half = (h.w * h.k) / 2;
      if (h.face > 0 ? h.x > W - half - 24 : h.x < half + 24) this.shift(h.face * Math.max(0, W - half * 2 - 70));
      return;
    }
    this.shift((h.x - W * (0.5 - h.face * 0.1)) * Math.min(1, dt * 4));
  }

  /** A dark cloud gathers ahead, one bolt lands, the character jumps, and the rumble follows the light. */
  private stepStorm(dt: number) {
    const h = this.hero;
    if (this.mode !== "live" || !h || this.origin || this.scene) {
      this.storm = null;
      this.nextStorm = 3;
      return;
    }
    if (!this.storm) {
      if (!this.flowing || this.beat || (this.nextStorm -= dt) > 0) return;
      // A page has one thunder, and it does not talk over anybody.
      if (this.paced && (this.stormed || this.offer || (this.problem && !this.problem.solved) || !calmFor(this, 8))) return;
      this.stormed = true;
      this.storm = {
        x: Math.max(70, Math.min(this.W - 70, h.x + h.face * this.W * 0.3)),
        y: Math.max(165, this.H * 0.24),
        age: 0,
        bolt: Array.from({ length: 6 }, (_, i) => (i % 2 ? 1 : -1) * (12 + this.random() * 16)),
      };
    }
    const s = this.storm, was = s.age;
    s.age += dt;
    if (was < 1.2 && s.age - 1.2 >= 0) {
      if (h.state === "live" && !h.air && !this.beat) this.leap(h, 520, 50);
      if (!this.seenThunder) {
        this.seenThunder = true;
        this.say("Thunder!", "The sky has opinions too.");
      }
      this.onEvent({ type: "thunder" });
    }
    if (was < 1.5 && s.age >= 1.5) this.onRumble(Math.floor(this.T * 1000));
    if (s.age > 3.4) {
      this.storm = null;
      this.nextStorm = 9 + this.random() * 7;
    }
  }

  private stepIdle(dt: number) {
    const h = this.idle;
    if (!h || this.calm) return;
    if (!h.gone) return this.stepHero(h, dt);
    h.act = "panic";
    h.t += dt * 22;
    h.x += 420 * dt;
    h.y = this.G;
    if (h.x > this.W + 90) this.idle = null;
  }

  private stepProps(dt: number) {
    for (const o of this.props) {
      // An egg about to hatch shivers.
      if (o === this.egg?.prop && !o.vy && this.egg.t < 1.4) o.sq = Math.sin((this.T - dt) * 38) * 0.09;
      if (o.vy) {
        o.vy += 1500 * dt;
        o.y += o.vy * dt;
        if (o.y >= this.G) {
          o.y = this.G;
          o.vy = 0;
          o.sq = 0.25;
        }
      }
      o.sq *= Math.exp(-dt * 8);
      const h = this.hero;
      if (h && this.roams && (o.held || o.follows)) o.z = o.held ? h.z : (o.z ?? 0) + ((h.z ?? 0) - 30 - (o.z ?? 0)) * Math.min(1, dt * 2);
      if (!h || !(o.held || o.follows)) {
        if (o.body) stepLife(this, o, dt);
        continue;
      }
      if (o.held === "head") Object.assign(o, { x: h.x, y: h.y - h.h * h.k - h.bob + 6, vy: 0 });
      if (o.held === "feet") Object.assign(o, { x: h.x, y: h.y + this.perch, vy: 0 });
      if (o.follows) o.x += (h.x - h.face * ((h.w * h.k + o.w) / 2 + 24) - o.x) * Math.min(1, dt * 2.5);
      if (o.body) stepLife(this, o, dt);
    }
  }

  private stepIdeas(dt: number) {
    if (this.mode !== "live" || this.hero?.state !== "live") return;
    if (this.tipEnd && this.T > this.tipEnd) this.closeTip();
    if (this.agent && this.offer && this.T > this.ignoreAt) {
      const { id } = this.offer;
      this.refused.push(id);
      this.offer.off?.(this);
      this.closeTip();
      this.nextOffer = 8;
      this.onEvent({ type: "proposal_ignored", id });
    }
    if (!this.offer && !this.tipEnd && !this.origin && this.flowing && (this.nextOffer -= dt) < 0) this.propose();
    for (const p of this.ideas) if (p.step && (p === this.offer || this.on.has(p.id))) this.guarded(p, () => p.step!(this, dt));
    this.tapped = null;
    if (this.tip) return; // an undo must still find everything as it was
    const playing = this.accepted.filter((id) => this.on.has(id) && this.ideas.some((p) => p.id === id && p instanceof ScriptIdea));
    if (playing.length > STAGE) {
      this.agentSwitch(playing[0], false);
      this.onEvent({ type: "proposal_retired", id: playing[0] });
    }
  }

  // ---- the character

  leap(h: Hero, v: number, jx: number, spin = 0) {
    if (h.roll) {
      h.vy = -Math.min(v, Math.sqrt(this.gravity * this.H));
      h.roll.vx = h.face * jx;
      h.air = true;
      return;
    }
    h.air = true;
    h.vy = -Math.min(v, Math.sqrt(this.gravity * this.H));
    h.jx = jx;
    h.spin = spin;
    if (h.alt) h.y -= h.alt;
    h.bob = 0;
    if (h.alt) h.alt = 0;
  }

  private stepHero(h: Hero, dt: number) {
    const { G, W, gravity } = this;
    h.age += dt;
    if (h.state === "wake") {
      h.twitch = 0.13 * Math.min(1, h.age * 2);
      h.dx = Math.sin(h.age * 45) * 3 * h.age;
      if (h.age > 0.7) Object.assign(h, { state: "fall", twitch: 0, dx: 0, vy: -260 });
      return;
    }
    h.k += (h.goal * (h === this.hero ? (this.wish("size") ?? 1) : 1) - h.k) * Math.min(1, dt * 6);
    h.sq *= Math.exp(-dt * 9);
    const on = h === this.hero ? this.riding : null, floor = on ? G - this.perch : G;
    const half = Math.max((h.w * h.k) / 2, on ? (on.thing.w * (on.thing.k ?? 1)) / 2 : 0);
    if (h.state === "fall") {
      h.vy += gravity * dt;
      h.y += h.vy * dt;
      if (h.y >= G && h.vy > 0) Object.assign(h, { y: G, vy: 0, sq: 0.3, state: "live" });
      return;
    }
    if (this.physics && h === this.hero && !this.origin) return stepBall(this, h, dt);
    if (h.roll) h.roll = undefined;
    const panic = h.act === "panic", dance = h.act === "dance", stand = h.act === "stand";
    h.t += dt * (panic ? 22 : dance ? 9 : stand ? 2.5 : 8.5);
    const speed = (this.wish("speed") ?? 1) * (h === this.hero ? this.haste : 1) * (dance || stand ? 0 : 1) * (panic ? 330 : 95) * (0.6 + 0.4 * Math.min(1, (h.h * h.k) / 160)) * (on ? pull(this) : h.form ? PACE[h.form] : 1);
    if (h.air) {
      h.vy += gravity * dt;
      h.y += h.vy * dt;
      h.x += h.face * h.jx * dt;
      if (h.spin) h.tilt += dt * h.spin;
      if (h.y >= floor && h.vy > 0) Object.assign(h, { y: floor, air: false, spin: 0, tilt: 0, sq: 0.22 });
    } else {
      h.y = G - (h === this.hero ? this.perch : 0);
      let pace = speed;
      if (h.form) {
        // A car and a ship need a moment to get going, also after turning round.
        if (h.ahead !== h.face) Object.assign(h, { ahead: h.face, v: 0 });
        h.want = speed;
        h.v = (h.v ?? 0) + (speed - (h.v ?? 0)) * Math.min(1, dt * (h.form === "ship" ? 1.6 : h.form === "car" ? 2.6 : 9));
        pace = h.v;
        h.way = (h.way ?? 0) + (pace * dt) / h.k;
      }
      if (this.roams && h === this.hero && !this.origin) tread(this, h, pace, dt);
      else h.x += h.face * pace * dt;
      const bump = h.sq, s = Math.sin(h.t), hop = Math.abs(Math.sin(h.t * 0.6));
      h.bob = h.legs && h.form !== "hopper" ? Math.abs(s) * h.h * h.k * 0.035 : hop * h.h * h.k * 0.2;
      if (!h.legs || h.form === "hopper") h.sq = Math.max(h.sq, 0.16 * (1 - Math.min(1, hop * 3)));
      h.tilt = dance ? s * 0.2 : s * 0.035;
      if (stand) Object.assign(h, { bob: 0, sq: 0.012 + s * 0.012, tilt: s * 0.01 });
      if (h.form && h.form !== "biped" && h.form !== "hopper") {
        h.sq = bump;
        carry(h, dt, { H: this.H, low: this.leaving?.phase === "enter" });
      }
      if (speed && this.on.has("float") && this.T > this.hopAt) {
        this.hopAt = this.T + 3.2;
        this.leap(h, 330, speed * 1.1);
      }
      // A horse jumps. A boat goes past.
      if (speed && (!on || on.thing.body?.form === "animal")) this.meetProps(h, half);
    }
    const [l, r] = sides(this, h);
    if ((h.x > r - half - 6 && h.face > 0) || (h.x < l + half + 6 && h.face < 0)) {
      h.face *= -1;
      if (h.air) h.jx *= 0.3;
    }
    h.x = Math.max(Math.min(l + half + 4, W / 2), Math.min(Math.max(r - half - 4, W / 2), h.x));
  }

  /** Jump over the thing ahead, or turn back when it is too tall. */
  private meetProps(h: Hero, half: number) {
    for (const o of this.props) {
      if (o === this.leaving?.door || o === this.beat?.thing || o.held || o.treasure || o.vy || o.y < this.G || o.free || o.follows || (o.body && o !== this.problem?.prop) || o === this.answer?.thing || (o === this.problem?.prop && !this.problem.solved && !this.leaving)) continue;
      const gap = (o.x - h.x) * h.face - o.w / 2 - half;
      if (gap >= 14 || gap <= -half || (o.x - h.x) * h.face <= 0) continue;
      if (o.h + 12 < (h.alt ?? 0) || apart(this, o)) continue; // it flies over that, or walks past it
      if (o.h > this.H * 0.38 && !this.answer && !this.leaving) {
        h.face *= -1;
        h.sq = 0.15;
        this.say("Nope", "That one's too tall, so it turned back.");
        this.onEvent({ type: "turned_back" });
      } else {
        const v = Math.sqrt(2 * this.gravity * (o.h + 30));
        this.leap(h, v, (o.w + half * 2 + 50) / ((2 * v) / this.gravity));
      }
      return;
    }
  }

  // ---- the origin replay

  private startOrigin() {
    this.wait();
    if (this.mode !== "live") return;
    this.flush();
    this.closeTip();
    for (const id of [...this.on]) this.switchOff(id);
    this.mate = null;
    const n = this.strokes.reduce((a, s) => a + s.p.length, 0);
    this.origin = { n: 0, total: n, rate: Math.max(n, 20) / 4 };
    this.hero = this.mood = this.beat = this.carried = this.riding = this.boarding = null;
    this.problem = this.answer = null;
    this.props = [];
    this.pan = this.grow = 0;
    this.mode = "origin";
    this.announce("In the beginning, there was a line.");
    this.onEvent({ type: "origin_replayed" });
  }

  private stepOrigin(dt: number) {
    const o = this.origin;
    if (this.mode !== "origin" || !o) return;
    o.n += dt * o.rate;
    if (o.n > o.total * 0.5 && !o.half) {
      o.half = true;
      this.announce("Nobody knew yet what it would become.");
    }
    if (o.n - o.total <= o.rate * 0.9) return;
    this.announce("Then it got up.");
    this.wake();
    const then = (seconds: number, run: () => void) =>
      this.after(seconds, () => {
        if (this.origin === o && this.mode === "live") run();
      });
    this.drawn.forEach((d, i) =>
      then((2600 + i * 1400) / 1000, () => {
        d.pan = this.pan;
        const o = Object.assign(this.addProp(d.ss), { treasure: d.treasure, from: d, by: d.by });
        if (this.roams) o.z = d.z ?? -30;
        if (d.form) this.enliven(o, d.form);
        if (d.problem && d === this.drawn.findLast((e) => e.problem)) this.block(o, d.problem.text, d.problem.tries);
      }),
    );
    const start = 2600 + this.drawn.length * 1400;
    this.accepted.forEach((id, i) => then((start + i * 1400) / 1000, () => this.switchOn(id)));
    then((start + 100 + this.accepted.length * 1400) / 1000, () => {
      this.announce("And the world began to fill.", "Your move.");
      this.origin = null;
      this.nextOffer = 5;
    });
  }
}

