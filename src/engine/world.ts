import { box, dist, length, mod, type Point, seeded, type Stroke } from "./geometry.ts";
import { type Act, birth, type Hero, potato } from "./hero.ts";
import { type Idea, IDEAS } from "./ideas.ts";

/** Everything that can change the world from outside. The log is a list of these. */
export type Input =
  | { type: "resize"; W: number; H: number }
  | { type: "theme"; dark: boolean }
  | { type: "down"; c: number; at: Point }
  | { type: "move"; p: Point[] }
  | { type: "up" }
  | { type: "undo" }
  | { type: "go" }
  | { type: "act"; act: Act }
  | { type: "yes" }
  | { type: "no" }
  | { type: "origin" }
  | { type: "fresh" }
  | { type: "say"; line: string; sub?: string };

/** Things that happened as a result. Replaying the inputs produces them again. */
export interface WorldEvent {
  type:
    | "character_born" | "object_drawn" | "character_poked" | "turned_back" | "thunder"
    | "proposal_offered" | "proposal_accepted" | "proposal_refused" | "proposal_undone"
    | "origin_replayed" | "started_over";
  [detail: string]: unknown;
}

export interface Options {
  seed: number;
  W: number;
  H: number;
  dark?: boolean;
  /** The person prefers reduced motion. */
  calm?: boolean;
}

export interface Prop {
  ss: Stroke[];
  x: number;
  y: number;
  w: number;
  h: number;
  vy: number;
  sq: number;
}

export interface Tip {
  text: string;
  yes: string;
  no: string;
  at: Point;
  /** Already accepted; the tag only offers to undo it. */
  settled: boolean;
}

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
  private baseDark: boolean;
  private random: () => number;

  mode: "draw" | "live" | "origin" = "draw";
  caption = { title: "Draw someone", sub: "A blob with legs is plenty. Your lines are what will walk." };
  tip: Tip | null = null;

  strokes: Stroke[] = [];
  /** The stroke being drawn now. */
  current: Stroke | null = null;
  /** Finished strokes that wait to become an object. */
  pending: Stroke[] = [];
  private flushAt: number | null = null;

  hero: Hero | null = null;
  idle: Hero | null;
  props: Prop[] = [];
  /** How far the hero has carried the view along the loop. */
  pan = 0;
  /** 0..1, how far the scenery has grown. */
  grow = 0;

  readonly ideas = IDEAS;
  /** Ids of ideas that are switched on. */
  on = new Set<string>();
  offer: Idea | null = null;
  private accepted: string[] = [];
  private refused: string[] = [];
  private nextOffer = 5;
  private tipEnd = 0;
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
  private drawn: { ss: Stroke[]; pan: number }[] = [];
  origin: { n: number; total: number; rate: number; half?: boolean } | null = null;
  private timers: { at: number; run: () => void }[] = [];

  onEvent: (event: WorldEvent) => void = () => {};
  onRumble: (seed: number) => void = () => {};

  constructor(o: Options) {
    this.random = seeded(o.seed);
    this.calm = !!o.calm;
    this.baseDark = !!o.dark;
    this.resize(o.W, o.H);
    this.idle = birth(this, potato(this.W * 0.3, this.G - 60), true);
  }

  // ---- facts about the scene

  get dark() {
    return this.baseDark !== this.on.has("night");
  }
  get gravity() {
    return this.on.has("float") ? 420 : 1500;
  }
  headY() {
    return this.G - this.hero!.h * this.hero!.k;
  }
  sun() {
    const small = this.W < 560, R = small ? 22 : 32;
    return { R, x: this.W - R * 2 - 14, y: small ? 205 : 150 };
  }
  wrapX(x: number) {
    return mod(x + (LOOP - this.W) / 2, LOOP) - (LOOP - this.W) / 2;
  }
  /** Is the hero up and is nothing being drawn? */
  private get flowing() {
    return this.hero?.state === "live" && !this.current && !this.pending.length;
  }

  // ---- inputs

  apply(i: Input) {
    switch (i.type) {
      case "resize": return this.resize(i.W, i.H);
      case "theme": this.baseDark = i.dark; return;
      case "down": return this.penDown(i.c, i.at);
      case "move": return this.penMove(i.p);
      case "up": return this.penUp();
      case "undo": if (this.mode === "draw") this.strokes.pop(); return;
      case "go": return this.go();
      case "act": if (this.mode === "live") this.hero!.act = i.act; return;
      case "yes": return this.yes();
      case "no": return this.no();
      case "origin": return this.startOrigin();
      case "fresh": return this.fresh();
      case "say": return this.say(i.line, i.sub);
    }
  }

  private say(title: string, sub = "") {
    this.caption = { title, sub };
  }

  private resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.G = H - (W < 560 ? 172 : Math.max(H * 0.2, 104));
    for (const o of this.props) if (!o.vy) o.y = this.G;
  }

  private penDown(c: number, at: Point) {
    if (this.mode === "origin" || this.current) return;
    this.flushAt = null;
    if (this.idle) this.idle.gone = true;
    this.current = { c, p: [at] };
  }

  private penMove(points: Point[]) {
    const s = this.current;
    if (s) for (const q of points) if (dist(q, s.p.at(-1)!) > 3) s.p.push(q);
  }

  private penUp() {
    const s = this.current, h = this.hero;
    if (!s) return;
    this.current = null;
    if (this.mode === "draw") {
      this.strokes.push(s);
      if (this.strokes.length === 1) this.say("Go on", "Add legs, a face, whatever it needs.");
      return;
    }
    if (length(s) < 8 && !this.pending.length) {
      const [x, y] = s.p[0];
      if (
        h?.state === "live" && !h.air && Math.abs(x - h.x) < (h.w * h.k) / 2 + 16 &&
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

  /** Strokes drawn close together in time become one object. */
  private flush() {
    this.flushAt = null;
    if (!this.pending.length) return;
    const ss = this.pending;
    this.pending = [];
    this.drawn.push({ ss, pan: this.pan });
    const o = this.addProp(ss);
    this.say("Into the world it goes", "Draw more, tap your character, or watch how it all began.");
    this.onEvent({ type: "object_drawn", strokes: ss.length, width: Math.round(o.w), height: Math.round(o.h) });
  }

  private go() {
    if (this.mode !== "draw" || !this.strokes.length) return;
    this.wake();
    this.say("It's alive", "Now draw something in its way, then lift your pen.");
    const limbs = { leg: 0, arm: 0, hair: 0 };
    for (const s of this.hero!.ss) for (const e of s.seg) if (!e.ref) limbs[e.kind]++;
    this.onEvent({ type: "character_born", strokes: this.strokes.length, legs: limbs.leg, arms: limbs.arm, hair: limbs.hair });
  }

  private wake() {
    this.hero = birth(this, this.strokes);
    this.mode = "live";
  }

  private fresh() {
    this.closeTip();
    for (const id of [...this.on]) this.switchOff(id);
    this.mate = null;
    this.accepted = [];
    this.refused = [];
    this.nextOffer = 5;
    this.flushAt = null;
    this.strokes = [];
    this.props = [];
    this.pending = [];
    this.drawn = [];
    this.pan = this.grow = 0;
    this.hero = this.origin = null;
    this.mode = "draw";
    this.say("Draw someone", "Someone completely different this time.");
    this.onEvent({ type: "started_over" });
  }

  // ---- proposals

  private switchOn(id: string) {
    this.on.add(id);
    this.ideas.find((p) => p.id === id)!.on?.(this);
  }
  private switchOff(id: string) {
    if (this.on.delete(id)) this.ideas.find((p) => p.id === id)!.off?.(this);
  }

  private closeTip() {
    this.offer = null;
    this.tipEnd = 0;
    this.tip = null;
  }

  private propose() {
    const p = this.ideas.find((p) => !this.accepted.includes(p.id) && !this.refused.includes(p.id));
    if (!p) {
      this.nextOffer = 1e9;
      return;
    }
    this.offer = p;
    const [x, y] = p.anchor(this), pitch = p.pitch(this);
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
      this.nextOffer = 9;
      this.tip = { text: "Done", yes: "Undo", no: "", settled: true, at: this.tip!.at };
      this.tipEnd = this.T + 5;
      this.onEvent({ type: "proposal_accepted", id: p.id });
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
    this.onEvent({ type: "proposal_refused", id: p.id });
  }

  // ---- time

  step(dt: number) {
    this.T += dt;
    this.runTimers();
    const live = this.mode === "live" && this.hero?.state === "live";
    if (live) {
      this.grow = this.calm ? 1 : Math.min(1, this.grow + dt * 1.2);
      this.follow(dt);
    }
    this.stepStorm(dt);
    this.stepIdle(dt);
    this.stepOrigin(dt);
    this.stepProps(dt);
    if (this.hero && this.mode === "live") this.stepHero(this.hero, dt);
    this.stepIdeas(dt);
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
      ss: ss.map((s) => ({ c: s.c, p: s.p.map((q): Point => [q[0] - b.cx, q[1] - b.b]) })),
      x: this.wrapX(b.cx + offset), y: Math.min(b.b, this.G - 1),
      w: b.w + PEN, h: b.h + PEN, vy: 1, sq: 0,
    };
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
    if (this.mode !== "live" || !h || this.origin) {
      this.storm = null;
      this.nextStorm = 3;
      return;
    }
    if (!this.storm) {
      if (!this.flowing || (this.nextStorm -= dt) > 0) return;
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
      if (h.state === "live" && !h.air) this.leap(h, 520, 50);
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
    }
  }

  private stepIdeas(dt: number) {
    if (this.mode !== "live" || this.hero?.state !== "live") return;
    if (this.tipEnd && this.T > this.tipEnd) this.closeTip();
    if (!this.offer && !this.tipEnd && !this.origin && this.flowing && (this.nextOffer -= dt) < 0) this.propose();
    for (const p of this.ideas) if (p === this.offer || this.on.has(p.id)) p.step?.(this, dt);
  }

  // ---- the character

  private leap(h: Hero, v: number, jx: number, spin = 0) {
    h.air = true;
    h.vy = -Math.min(v, Math.sqrt(this.gravity * this.H));
    h.jx = jx;
    h.spin = spin;
    h.bob = 0;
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
    h.k += (h.goal - h.k) * Math.min(1, dt * 6);
    h.sq *= Math.exp(-dt * 9);
    const half = (h.w * h.k) / 2;
    if (h.state === "fall") {
      h.vy += gravity * dt;
      h.y += h.vy * dt;
      if (h.y >= G && h.vy > 0) Object.assign(h, { y: G, vy: 0, sq: 0.3, state: "live" });
      return;
    }
    const panic = h.act === "panic", dance = h.act === "dance";
    h.t += dt * (panic ? 22 : dance ? 9 : 8.5);
    const speed = dance ? 0 : (panic ? 330 : 95) * (0.6 + 0.4 * Math.min(1, (h.h * h.k) / 160));
    if (h.air) {
      h.vy += gravity * dt;
      h.y += h.vy * dt;
      h.x += h.face * h.jx * dt;
      if (h.spin) h.tilt += dt * h.spin;
      if (h.y >= G && h.vy > 0) Object.assign(h, { y: G, air: false, spin: 0, tilt: 0, sq: 0.22 });
    } else {
      h.y = G;
      h.x += h.face * speed * dt;
      const s = Math.sin(h.t), hop = Math.abs(Math.sin(h.t * 0.6));
      h.bob = h.legs ? Math.abs(s) * h.h * h.k * 0.035 : hop * h.h * h.k * 0.2;
      if (!h.legs) h.sq = Math.max(h.sq, 0.16 * (1 - Math.min(1, hop * 3)));
      h.tilt = dance ? s * 0.2 : s * 0.035;
      if (speed && this.on.has("float") && this.T > this.hopAt) {
        this.hopAt = this.T + 3.2;
        this.leap(h, 330, speed * 1.1);
      }
      if (speed) this.meetProps(h, half);
    }
    if ((h.x > W - half - 6 && h.face > 0) || (h.x < half + 6 && h.face < 0)) {
      h.face *= -1;
      if (h.air) h.jx *= 0.3;
    }
    h.x = Math.max(Math.min(half + 4, W / 2), Math.min(Math.max(W - half - 4, W / 2), h.x));
  }

  /** Jump over the thing ahead, or turn back when it is too tall. */
  private meetProps(h: Hero, half: number) {
    for (const o of this.props) {
      if (o.vy || o.y < this.G) continue;
      const gap = (o.x - h.x) * h.face - o.w / 2 - half;
      if (gap >= 14 || gap <= -half || (o.x - h.x) * h.face <= 0) continue;
      if (o.h > this.H * 0.38) {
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
    if (this.mode !== "live") return;
    this.flush();
    this.closeTip();
    for (const id of [...this.on]) this.switchOff(id);
    this.mate = null;
    const n = this.strokes.reduce((a, s) => a + s.p.length, 0);
    this.origin = { n: 0, total: n, rate: Math.max(n, 20) / 4 };
    this.hero = null;
    this.props = [];
    this.pan = this.grow = 0;
    this.mode = "origin";
    this.say("In the beginning, there was a line.");
    this.onEvent({ type: "origin_replayed" });
  }

  private stepOrigin(dt: number) {
    const o = this.origin;
    if (this.mode !== "origin" || !o) return;
    o.n += dt * o.rate;
    if (o.n > o.total * 0.5 && !o.half) {
      o.half = true;
      this.say("Nobody knew yet what it would become.");
    }
    if (o.n - o.total <= o.rate * 0.9) return;
    this.say("Then it got up.");
    this.wake();
    const then = (seconds: number, run: () => void) =>
      this.after(seconds, () => {
        if (this.origin === o && this.mode === "live") run();
      });
    this.drawn.forEach((d, i) =>
      then((2600 + i * 1400) / 1000, () => {
        d.pan = this.pan;
        this.addProp(d.ss);
      }),
    );
    const start = 2600 + this.drawn.length * 1400;
    this.accepted.forEach((id, i) => then((start + i * 1400) / 1000, () => this.switchOn(id)));
    then((start + 100 + this.accepted.length * 1400) / 1000, () => {
      this.say("And the world began to fill.", "Your move.");
      this.origin = null;
      this.nextOffer = 5;
    });
  }
}

