// Pages where the character rolls. It is a ball: gravity moves it, lines that the person draws hang in the air as
// solid ramps, and it steers itself no more than anybody else does.
import { box, dist, type Point, type Stroke } from "./geometry.ts";
import type { Hero } from "./hero.ts";
import type { Prop, World } from "./world.ts";

/** Is this drawing round enough to roll by nature? One closed, round line holds nearly all of it, and no legs. */
export function isRound(h: Hero): boolean {
  const all = h.ss.filter((s) => !s.u), whole = box(all);
  if (!all.length || all.some((s) => s.seg.some((e) => e.kind === "leg"))) return false;
  return all.some((s) => {
    const b = box([s]), size = Math.max(b.w, b.h), closed = dist(s.p[0], s.p.at(-1)!) < size * 0.25;
    if (!closed || Math.min(b.w, b.h) < size * 0.75 || size < Math.max(whole.w, whole.h) * 0.75) return false;
    const c: Point = [b.x + b.w / 2, b.y + b.h / 2];
    return s.p.every((q) => dist(q, c) > size * 0.33 && dist(q, c) < size * 0.62);
  });
}

export const radius = (h: Hero) => ((h.w + h.h) * h.k) / 4;

/** Speed for a jump of this height, but never high enough to clear an open problem. */
export const hop = (w: World, height: number) =>
  Math.sqrt(2 * w.gravity * Math.min(height, w.problem && !w.problem.solved ? w.problem.prop.h * 0.6 : Infinity));

const PARTS = 4, BOUNCE = 0.45, FASTEST = 1300;

/** Lines of a prop that the ball can touch, in world coordinates. */
function walls(o: Prop, problem: boolean): Point[][] {
  if (!problem) return o.ss.filter((s) => !s.u).map((s) => s.p.map((q): Point => [q[0] + o.x, q[1] + o.y]));
  // A creature is a block: nobody should get caught between its arms.
  const w = (o.w * (o.k ?? 1)) / 2, h = o.h * (o.k ?? 1);
  return [[[o.x - w, o.y], [o.x - w * 0.8, o.y - h], [o.x + w * 0.8, o.y - h], [o.x + w, o.y]]];
}

export function stepBall(w: World, h: Hero, dt: number) {
  const r = radius(h), R = (h.roll ??= { a: 0, v: 0, vx: h.face * 60, since: w.T, x: h.x + w.pan, y: h.y, stuck: 0, through: 0 });
  const panic = h.act === "panic", dance = h.act === "dance", stand = h.act === "stand";
  Object.assign(h, { bob: 0, tilt: 0, spin: 0 });
  h.t += dt * 6;

  // The problem holds even when it jumps out of a pit, but not when there is a door to go to.
  const solid = w.props.filter((o) => ((o.solid && w.T >= R.through) || (o === w.problem?.prop && !w.leaving)) && !o.free && !o.held && !o.vy && Math.abs(o.x - h.x) < o.w / 2 + r + 30)
    .flatMap((o) => walls(o, o === w.problem?.prop));
  let touching = false;
  const d = dt / PARTS;
  for (let n = 0; n < PARTS; n++) {
    h.vy += w.gravity * d;
    const speed = Math.hypot(R.vx, h.vy);
    if (speed > FASTEST) (R.vx *= FASTEST / speed), (h.vy *= FASTEST / speed);
    h.x += R.vx * d;
    h.y += h.vy * d;
    /** Something solid at this distance from the middle of the ball, in this direction. */
    const hit = (nx: number, ny: number, gap: number) => {
      h.x += nx * (r - gap);
      h.y += ny * (r - gap);
      const into = R.vx * nx + h.vy * ny;
      if (into < 0) {
        const back = into < -90 ? 1 + BOUNCE : 1;
        if (into < -260) h.sq = Math.max(h.sq, Math.min(0.24, -into / 3000) * Math.abs(ny));
        R.vx -= into * back * nx;
        h.vy -= into * back * ny;
      }
      if (ny > -0.35) return;
      touching = true;
      // Its own small will: along the ground, never fast.
      const want = stand || dance ? 0 : h.face * (panic ? 420 : 130 * w.haste), tx = -ny, along = R.vx * tx + h.vy * nx;
      // Downhill it may run faster than it wants to.
      const pull = Math.abs(along) > Math.abs(want) && along * want > 0 ? -along * 0.35 : Math.max(-1400, Math.min(1400, (want - along) * 9));
      R.vx += pull * d * tx;
      h.vy += pull * d * nx;
      R.v = (R.vx * tx + h.vy * nx) / r;
    };
    for (const line of solid) for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i], cx = h.x, cy = h.y - r, ex = bx - ax, ey = by - ay;
      const u = Math.max(0, Math.min(1, ((cx - ax) * ex + (cy - ay) * ey) / (ex * ex + ey * ey || 1)));
      const nx = cx - ax - ex * u, ny = cy - ay - ey * u, gap = Math.hypot(nx, ny);
      if (gap < r && gap > 0.01) hit(nx / gap, ny / gap, gap);
    }
    if (h.y > w.G) hit(0, -1, r - (h.y - w.G)); // last, so that nothing presses it into the ground
    R.a += R.v * d;
  }
  h.air = !touching;
  if (touching && dance) h.vy = -hop(w, 90);

  // Things that the agent put there are loose: they get knocked along.
  for (const o of w.props) {
    if (o.vx) {
      o.x += o.vx * dt;
      if (!o.vy) o.vx *= Math.exp(-dt * 2.5);
      if (Math.abs(o.vx) < 8) o.vx = 0;
      if (w.scene && Math.abs(o.x - w.W / 2) > w.W / 2 - o.w / 2) o.vx *= -0.6;
    }
    if (o.solid || o.treasure || o.free || o.held || o.follows || o === w.problem?.prop || o === w.answer?.thing) continue;
    const side = o.x >= h.x ? 1 : -1;
    if (Math.abs(o.x - h.x) > o.w / 2 + r || h.y < o.y - o.h || R.vx * side < 40 || Math.abs(o.vx ?? 0) > 60) continue;
    Object.assign(o, { vx: R.vx * 1.3 + side * 90, vy: -240, y: o.y - 1, sq: 0.15 });
    R.vx *= 0.6;
  }

  // It must not rest in a hollow for ever: it tries the other way, and then jumps out through whatever holds it.
  const calm = stand || dance || !!w.answer, x = h.x + w.pan; // on the road the view moves along
  if (Math.hypot(x - R.x, h.y - R.y) > r * 0.9 || calm) {
    // Rolling to and fro in a pit is no way out: only a while of real travel makes it forget.
    R.stuck = calm ? 0 : Math.max(0, R.stuck - 0.25);
    Object.assign(R, { x, y: h.y, since: w.T });
  }
  if (w.T - R.since > 2) {
    R.since = w.T;
    if (++R.stuck < 1.7) h.face *= -1;
    else {
      R.stuck = 0.8;
      R.through = w.T + 0.9;
      if (w.scene) h.face = h.x < w.W / 2 ? 1 : -1; // to where there is room
      h.vy = -hop(w, 170);
      R.vx = h.face * 260;
      w.feel("sweat");
    }
  }
  const edge = h.x > w.W - r - 4 ? 1 : h.x < r + 4 ? -1 : 0;
  if (edge) {
    h.x = edge > 0 ? w.W - r - 4 : r + 4;
    if (R.vx * edge > 0) R.vx *= -0.6;
    if (h.face === edge) h.face *= -1;
  }
}

/** A line from the person stays where it was drawn. */
export const hang = (o: Prop, ss: Stroke[]) => Object.assign(o, { solid: true, vy: 0, y: box(ss).b });
