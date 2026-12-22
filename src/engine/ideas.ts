import { oval, type Point, sharp, type Stroke } from "./geometry.ts";
import { birth, type Hero, potato } from "./hero.ts";
import { drawCloud, drawHero, drawMoon, type Pen, palette, thinLine } from "./render.ts";
import type { RigStroke } from "./rig.ts";
import type { World } from "./world.ts";

/**
 * A finished change waiting for a yes. ghost() previews it and only draws. on() makes it real, off() removes it.
 * step() runs while the idea is on, and also while it is offered, so a ghost can move.
 * These six are the prototype's. During a trip, agents write new ones: see script.ts.
 */
export interface Idea {
  id: string;
  pitch(w: World): string;
  anchor(w: World): Point;
  ghost(g: Pen, w: World): void;
  on?(w: World): void;
  step?(w: World, dt: number): void;
  draw?(g: Pen, w: World): void;
  /** Drawn behind the characters and objects. */
  back?(g: Pen, w: World): void;
  off?(w: World): void;
}

const egg = (x: number, y: number): Stroke[] => [
  { c: 0, p: oval(x, y, 16, 21) },
  { c: 0, p: sharp([[x - 15, y], [x - 7, y - 5], [x, y + 3], [x + 7, y - 5], [x + 15, y]]) },
];
const eggSpot = (w: World): Point => {
  const s = w.sun();
  return [s.x, s.y + s.R * 2 + 26];
};

function hat(h: Hero): RigStroke[] {
  const core = h.ss.filter((s) => !s.seg.length && !s.hat).flatMap((s) => s.p);
  const top = core.reduce((a, b) => (b[1] < a[1] ? b : a), core[0] || [0, -h.h]);
  const size = Math.max(13, Math.min(h.w * 0.17, 34));
  const part = (p: Point[]): RigStroke => ({
    c: 1, hat: true, seg: [],
    p: sharp(p.map((q): Point => [top[0] + q[0] * size, top[1] + 2 + q[1] * size])),
  });
  return [
    part([[-1.25, 0], [1.25, 0]]),
    part([[-0.75, 0], [-0.7, -1.25], [0.7, -1.25], [0.75, 0]]),
    part([[-0.72, -0.35], [0.72, -0.35]]),
  ];
}

function stepMate(w: World, dt: number) {
  const h = w.hero!;
  if (!w.mate) {
    const m = birth(w, potato(0, 0), true);
    w.mate = Object.assign(m, { state: "live" as const, k: m.goal, x: h.x - h.face * w.W * 0.6, y: w.G });
  }
  const m = w.mate, to = h.x - h.face * ((h.w * h.k) / 2 + 48);
  // It copies the hero's jumps a moment later.
  w.trail.push([w.T, w.G - h.y]);
  while (w.trail.length > 1 && w.trail[0][0] < w.T - 0.22) w.trail.shift();
  m.x += (to - m.x) * Math.min(1, dt * 3);
  m.face = h.face;
  m.act = h.act;
  m.t += dt * (h.act === "panic" ? 24 : 11);
  const up = w.trail[0][1];
  m.air = up > 3;
  m.y = w.G - up;
  m.bob = m.air ? 0 : Math.abs(Math.sin(m.t)) * 3;
  m.tilt = h.act === "dance" ? Math.sin(m.t) * 0.25 : 0;
}

function stepEgg(w: World, dt: number) {
  const e = w.egg;
  if (e && !e.prop.vy && (e.t -= dt) < 0) {
    w.bird = { x: e.prop.x, y: w.G - 24 };
    w.props = w.props.filter((o) => o !== e.prop);
    w.egg = null;
  }
  const b = w.bird, h = w.hero!;
  if (!b) return;
  b.x += (h.x - h.face * 46 - b.x) * Math.min(1, dt * 1.8);
  b.y += (w.headY() - 52 + Math.sin(w.T * 2.2) * 14 - b.y) * Math.min(1, dt * 2);
}

function drawBird(g: Pen, w: World) {
  const b = w.bird;
  if (!b) return;
  const f = w.hero!.face, up = Math.sin(w.T * 15) * 13;
  thinLine(g, w, oval(b.x, b.y, 13, 9), 1, 240);
  thinLine(g, w, [[b.x + f * 12, b.y - 3], [b.x + f * 21, b.y], [b.x + f * 12, b.y + 3]], 0, 241);
  thinLine(g, w, [[b.x + f * 5, b.y - 3], [b.x + f * 5, b.y - 2]], 0, 242);
  thinLine(g, w, [[b.x + f * 2, b.y], [b.x - f * 7, b.y - up], [b.x - f * 15, b.y - up * 1.1]], 1, 243);
}

const drawMate = (g: Pen, w: World) => {
  if (w.mate) drawHero(g, w, w.mate);
};

export const IDEAS: Idea[] = [
  {
    id: "mate",
    pitch: () => "The little one from earlier wants to come along",
    anchor: (w) => [w.W * 0.3, w.headY() - 70],
    ghost: drawMate,
    step: stepMate,
    draw: drawMate,
    off(w) {
      w.mate = null;
      w.trail = [];
    },
  },
  {
    id: "egg",
    pitch: () => "The sun is jealous. It has laid an egg",
    anchor(w) {
      const s = w.sun();
      return [s.x - 150, s.y + s.R * 2 + 22];
    },
    ghost: (g, w) => egg(...eggSpot(w)).forEach((e, i) => thinLine(g, w, e.p, 0, 270 + i)),
    on: (w) => void (w.egg = { prop: w.addProp(egg(...eggSpot(w))), t: 4.5 }),
    step(w, dt) {
      if (w.on.has("egg")) stepEgg(w, dt);
    },
    draw: drawBird,
    off(w) {
      w.props = w.props.filter((o) => o !== w.egg?.prop);
      w.egg = w.bird = null;
    },
  },
  {
    id: "hat",
    pitch: () => "Every hero needs a hat",
    anchor: (w) => [w.W / 2, w.headY() - 105],
    ghost: (g, w) => drawHero(g, w, { ...w.hero!, ss: hat(w.hero!) }),
    on: (w) => void w.hero!.ss.push(...hat(w.hero!)),
    off(w) {
      if (w.hero) w.hero.ss = w.hero.ss.filter((s) => !s.hat);
    },
  },
  {
    // World.dark depends on this idea being on, so there is nothing to switch here.
    id: "night",
    pitch: (w) => (w.dark ? "Let the morning come" : "Let night fall"),
    anchor(w) {
      const s = w.sun();
      return [s.x - 60, s.y + s.R * 2 + 65];
    },
    ghost(g, w) {
      if (!w.dark) drawMoon(g, w);
    },
  },
  {
    id: "rain",
    pitch: () => "One small raincloud, just for them",
    anchor: (w) => [w.W * 0.3, Math.max(w.headY() - 70, 235)],
    ghost: (g, w) => drawCloud(g, w, w.W * 0.3, Math.max(w.headY() - 155, 150)),
    on: (w) => void (w.cloud = { x: w.W * 0.3, y: Math.max(w.headY() - 135, 155) }),
    step(w, dt) {
      const c = w.cloud;
      if (!c) return;
      c.x += (w.hero!.x - c.x) * Math.min(1, dt * 1.6);
      c.y += (Math.max(w.headY() - 125, 150) - c.y) * Math.min(1, dt * 2);
    },
    draw(g, w) {
      if (w.cloud) drawCloud(g, w, w.cloud.x, w.cloud.y, true);
    },
    off: (w) => void (w.cloud = null),
  },
  {
    // World.gravity depends on this idea being on.
    id: "float",
    pitch: () => "Gravity is tired. Let it rest",
    anchor: (w) => [w.W / 2, w.headY() - 125],
    ghost(g, w) {
      const h = w.hero!;
      for (let i = 0; i < 9; i++) {
        const u = i / 8;
        g.fillStyle = palette(w).ink;
        g.beginPath();
        g.arc(h.x + h.face * u * 190, w.headY() + 20 - Math.sin(u * 3.14) * 70, 4, 0, 7);
        g.fill();
      }
    },
  },
];
