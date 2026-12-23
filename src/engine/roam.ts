// Walking about on a popped-up page: to the back and to the front, over to treasures, around what stands in the way.
// For a talk, a problem or a door the character comes to the same depth. Then everything goes on as on a flat page.
import { BACK, FRONT, popped, small } from "./depth.ts";
import { box, type Point, type Stroke } from "./geometry.ts";
import type { Hero } from "./hero.ts";
import type { Prop, World } from "./world.ts";

/** So much nearer or further back still counts as the same place. */
const ROOM = 35;
/** So far in front of the things it meets does it stand, so that they do not end up inside each other. */
const BEFORE = 24;

export const within = (z: number) => Math.max(BACK, Math.min(FRONT, z));
/** How much is missing until the character stands at the same depth. Always 0 on a flat page. */
export const apart = (w: World, o: Prop) => (w.roams && !o.held ? Math.max(0, Math.abs((o.z ?? 0) - (w.hero?.z ?? 0)) - ROOM) : 0);

/** Where the story needs it now, and how close it has to come. */
function errand(w: World, h: Hero): { x: number; z: number; reach: number } | null {
  const half = (h.w * h.k) / 2, to = (o: Prop, reach: number) => ({ x: o.x, z: within((o.z ?? 0) + BEFORE), reach });
  if (w.leaving) return to(w.leaving.door, 8);
  const p = w.problem && !w.problem.solved ? w.problem : null, a = w.answer;
  if (p && a) return a.phase === "fetch" && a.thing && !a.thing.held ? to(a.thing, half) : a.phase === "pass" ? null : to(p.prop, 0);
  if (w.beat) return w.beat.thing && !w.beat.thing.held ? to(w.beat.thing, 0) : null;
  if (p && !w.busy) return p.phase === "back" ? null : to(p.prop, half + p.prop.w / 2 + 12);
  if (w.busy || h.act !== "walk") return null;
  // The nearest treasure. On the road only what lies ahead, because the road goes on.
  let best: Prop | null = null, least = Infinity;
  for (const o of w.props) {
    const dx = o.x - h.x, far = Math.hypot(dx, (o.z ?? 0) - (h.z ?? 0));
    if (o.treasure && !o.vy && far < least && (w.scene || (dx * h.face > 0 && far < w.W))) [best, least] = [o, far];
  }
  return best && { x: best.x, z: best.z ?? 0, reach: 0 };
}

/** One step of the way. `pace` is how fast it walks now. */
export function tread(w: World, h: Hero, pace: number, dt: number) {
  const z = (h.z ??= 0), to = errand(w, h);
  let vx = pace, vz = 0;
  if (to) {
    const dx = Math.max(0, Math.abs(to.x - h.x) - to.reach), dz = to.z - z, ahead = (to.x - h.x) * h.face >= 0, long = Math.hypot(dx, dz);
    w.stroll = null;
    // Straight there. It turns around only when it has clearly gone past.
    if (!w.beat && !w.problem && !w.leaving && !ahead && dx > 30) h.face *= -1;
    if (Math.abs(dz) > 3) {
      const least = Math.max(pace, h.act === "walk" ? 60 : 0);
      vz = (Math.sign(dz) * Math.min(least * Math.abs(dz) / Math.max(long, 1), Math.abs(dz) * 6));
      vx = long > 1 ? (pace * dx) / long : 0;
    }
  } else if (pace > 0) {
    const passes = w.answer || w.beat || (w.problem && !w.problem.solved);
    if (passes) w.stroll = null;
    else {
      if (!w.stroll || (w.T > w.stroll.until && Math.abs(w.stroll.z - z) < 12)) {
        // Now it is far away, now it comes close.
        const u = w.chance(), far = z > (BACK + FRONT) / 2;
        w.stroll = { z: far ? BACK + u * 140 : FRONT - u * 140, until: w.T + 3 + w.chance() * 4 };
      }
      around(w, h);
      const dz = w.stroll.z - z;
      if (Math.abs(dz) > 3) vz = Math.max(-pace * 0.85, Math.min(pace * 0.85, dz * 2));
      vx = Math.sqrt(Math.max(0, pace * pace - vz * vz));
    }
  }
  h.x += h.face * vx * dt;
  h.z = within(z + vz * dt);
  // It turns its back or its face to us a little. Seen quite from behind, a drawing is only an edge.
  h.away = Math.abs(vz) > 4 ? Math.max(-0.75, Math.min(0.75, Math.atan2(-vz, Math.max(vx, 1)))) : 0;
}

/** Small things are fun to jump over. Around large ones there is a way. */
function around(w: World, h: Hero) {
  const half = (h.w * h.k) / 2, z = h.z ?? 0;
  for (const o of w.props) {
    if (o.held || o.treasure || o.vy || o.free || o.follows || o.body || o.h < h.h * h.k * 0.35) continue;
    const gap = (o.x - h.x) * h.face - o.w / 2 - half, dz = z - (o.z ?? 0), clear = ROOM + 30;
    if (gap < -(o.w + half * 2) || gap > 190 || Math.abs(dz) > clear) continue;
    // On the side where it is already, if there is room.
    const front = (o.z ?? 0) + clear + 10, back = (o.z ?? 0) - clear - 10;
    const z1 = dz >= 0 ? (FRONT - (o.z ?? 0) > ROOM ? within(front) : back) : (o.z ?? 0) - BACK > ROOM ? within(back) : front;
    w.stroll = { z: z1, until: w.T + 1.5 };
    return;
  }
}

const over = (a: Stroke[], b: ReturnType<typeof box>) => {
  const c = box(a), x = Math.min(c.r, b.r) - Math.max(c.x, b.x), y = Math.min(c.b, b.b) - Math.max(c.y, b.y);
  return x > 0 && y > 0 && x * y > 0.25 * Math.min(Math.max(1, c.w * c.h), Math.max(1, b.w * b.h));
};
const placed = (o: Prop) => o.ss.map((s) => ({ ...s, p: s.p.map((q): Point => [o.x + q[0], o.y + q[1]]) }));

/** The page pops up: what is on it finds a place in the depth. What was drawn on top of something else stays with it. */
export function scatter(w: World) {
  const tall = w.hero ? w.hero.h * w.hero.k : 200, done: { o: Prop; b: ReturnType<typeof box> }[] = [];
  for (const o of w.props) {
    const b = box(placed(o)), host = done.findLast((d) => over(placed(o), d.b));
    const calm = o.held || o.follows || o === w.problem?.prop || o === w.answer?.thing || o === w.leaving?.door || o === w.beat?.thing;
    // Large things stand further back, where they hide nobody.
    o.z ??= calm ? -BEFORE : host ? within((host.o.z ?? 0) + 24) : o.h > tall * 0.9 ? -170 - w.chance() * 200 : 20 - w.chance() * 330;
    if (o.from) o.from.z = o.z;
    done.push({ o, b });
  }
}

/** How far back something new lands: anywhere, where the agent wants it, or near the character. */
export function reached(w: World, anywhere: boolean, depth?: "near" | "far") {
  const u = w.chance();
  if (depth === "far") return BACK + u * 90;
  if (depth === "near") return FRONT - u * 70;
  return anywhere ? FRONT - 10 - u * 400 : within((w.hero?.z ?? 0) - 30 + (u - 0.5) * 160);
}

/** What the person has just drawn stands a little behind the character, or in front of what it was drawn on. It looks the same from there. */
export function settleIn(w: World, ss: Stroke[]): Stroke[] {
  const from = w.desk ?? w.hero?.z ?? 0, b = box(ss);
  let z = from - 30;
  for (const o of w.props) if (Math.abs((o.z ?? 0) - z) < 45 && over(placed(o), b)) z = Math.max(z, (o.z ?? 0) + 24);
  z = w.settledAt = within(z);
  const e = popped(w), k = small(from * e) / small(z * e);
  return ss.map((s) => ({ ...s, p: s.p.map((q): Point => [w.W / 2 + (q[0] - w.W / 2) * k, w.G + (q[1] - w.G) * k]) }));
}
