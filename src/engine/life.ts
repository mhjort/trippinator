// Things that the person draws later may live, too: a car drives about, a dog trots along. Inside such a thing is a body
// like the character's own, so it moves in the same way. It stays near the character, and holds still when it is needed.
import { spoken } from "./beats.ts";
import { sides } from "./depth.ts";
import { type Form, carry, guessForm, PACE, roundish, shapeAs, wheels } from "./form.ts";
import { box, dist, length, type Stroke } from "./geometry.ts";
import { birth, type Hero, posed } from "./hero.ts";
import { within } from "./roam.ts";
import type { Prop, World } from "./world.ts";

const closed = (s: Stroke) => dist(s.p[0], s.p.at(-1)!) < length(s) * 0.18;

export function embody(ss: Stroke[], form: Form): Hero {
  const h = birth({ W: 1000, H: 1000 }, ss);
  shapeAs(form, h.ss);
  return Object.assign(h, { form, k: 1, goal: 1, state: "live" as const, act: "stand" as const });
}

/**
 * Is it surely something that moves? Stricter than for the character, which moves in any case: a table has four legs,
 * and glasses are two circles. What is not sure stays a thing, until the agent has seen it.
 */
export function guessLife(ss: Stroke[]): Form | null {
  const lines = ss.filter((s) => !s.u);
  if (lines.length < 2) return null;
  const all = box(lines), h = birth({ W: 1000, H: 1000 }, ss), form = guessForm(h);
  const heads = lines.filter((s) => { const b = box([s]); return closed(s) && Math.max(b.w, b.h) < Math.max(all.w, all.h) * 0.6 && Math.min(b.w, b.h) > 8; });
  if (form === "car") {
    // Something has to rest on the wheels.
    const on = wheels(ss), xs = on.map((w) => w.x), top = Math.min(...on.map((w) => w.y - w.r));
    return lines.some((s) => { const b = box([s]); return b.x < Math.min(...xs) + 6 && b.r > Math.max(...xs) - 6 && b.y < top; }) ? form : null;
  }
  // A head sticks out at one end.
  if (form === "animal") return heads.some((s) => { const b = box([s]); return Math.abs(b.cx - all.cx) > all.w * 0.22 && b.cy < all.y + all.h * 0.6 && b.h > all.h * 0.12; }) ? form : null;
  // It has an eye, or it is just a line.
  if (form === "snake") return lines.length < 6 && lines.some((s) => { const b = box([s]); return Math.max(b.w, b.h) < all.w * 0.15 && Math.abs(b.cx - all.cx) > all.w * 0.3; }) ? form : null;
  if (form) return form;
  // A person: a head on top, two arms and two legs.
  const limbs = new Set(h.ss.flatMap((s) => s.seg.filter((e) => !e.ref))), count = (kind: string) => [...limbs].filter((e) => e.kind === kind).length;
  const head = heads.some((s) => { const b = box([s]); return roundish(s) && b.y < all.y + all.h * 0.15 && b.h > all.h * 0.12 && Math.abs(b.cx - all.cx) < all.w * 0.3; });
  return count("leg") === 2 && count("arm") === 2 && head ? "biped" : null;
}

/** Its lines as they are on the page now, seen from where it stands. */
export function linesOf(o: Prop, T: number) {
  const b = o.body;
  return (i: number) => (b ? posed(b, i, T).map((q): [number, number] => [q[0] * b.face, q[1]]) : o.ss[i].p);
}

export function stepLife(w: World, o: Prop, dt: number) {
  const b = o.body!, h = w.mode === "live" && !w.away && w.hero?.state === "live" ? w.hero : null, { problem: p } = w, open = p && !p.solved ? p.prop : null;
  const needed = o === open || o === w.answer?.thing || o === w.leaving?.door || o === w.beat?.thing;
  const talks = w.beat?.how === "talk" && w.beat.thing === o && !!h && !o.held;
  const roams = !needed && !o.held && !o.follows && !o.vy && !o.tilt && !o.treasure && w.mode === "live";
  if (roams) {
    const near = h ? h.x : w.W / 2, room = h ? (h.w * h.k + o.w) / 2 : 0, plan = (o.plan ??= { off: 0, until: 0, go: false, pan: w.pan });
    if (w.T >= plan.until) {
      plan.off = (w.chance() < 0.5 ? -1 : 1) * (room + 24 + w.chance() * w.W * 0.2);
      plan.until = w.T + 4 + w.chance() * 5;
      if (w.roams) plan.z = within((h?.z ?? 0) + (w.chance() - 0.6) * 320);
    }
    const [l, r] = sides(w, o);
    let low = l + o.w / 2 + 8, high = r - o.w / 2 - 8;
    // It does not walk through the problem either.
    if (open && h) {
      if (open.x > h.x) high = Math.min(high, open.x - (open.w + o.w) / 2 - 6);
      else low = Math.max(low, open.x + (open.w + o.w) / 2 + 6);
    }
    const to = low > high ? (low + high) / 2 : Math.max(low, Math.min(high, near + plan.off)), d = to - o.x;
    // On the road the view moves on. Whoever comes along keeps up with it.
    const drift = Math.abs(w.pan - plan.pan) < 12 ? w.pan - plan.pan : 0;
    plan.pan = w.pan;
    if (Math.abs(d) < 12 && Math.abs(drift) < 0.3) plan.go = false;
    else if (Math.abs(d) > 45) plan.go = true;
    const most = Math.max(95 * PACE[b.form!] * 1.5, Math.abs(d) > 220 ? 560 : 0);
    if (w.roams && plan.z !== undefined) {
      const d = plan.z - (o.z ?? 0);
      if (Math.abs(d) > 4) o.z = (o.z ?? 0) + Math.max(-80, Math.min(80, d * 1.5)) * dt;
    }
    if (plan.go) o.x += Math.max(-most, Math.min(most, d * 1.5)) * dt + drift;
  }

  if (talks && w.beat!.phase === "do") {
    // Nobody talks well from inside the other one.
    const off = Math.sign(o.x - h!.x) || 1, room = (h!.w * h!.k + o.w) / 2 + 26;
    if (Math.abs(o.x - h!.x) < room && o.x > o.w / 2 + 8 && o.x < w.W - o.w / 2 - 8) o.x += off * 130 * dt;
  }

  // Wheels and legs follow from how it really moved, whoever moved it.
  const x = o.x + w.pan, moved = (x - (o.was ?? x)) / dt, real = Math.abs(moved) < 1200 ? moved : 0, up = o.held === "head" || o.held === "air" || !!o.vy;
  o.was = x;
  o.speed = (o.speed ?? 0) + ((up ? 0 : real) - (o.speed ?? 0)) * Math.min(1, dt * 7);
  const v = Math.abs(o.speed), tall = b.h;
  // To the back and to the front one walks, too.
  const deeper = w.roams && o.wasZ !== undefined ? ((o.z ?? 0) - o.wasZ) / dt : 0, busy = Math.max(v, Math.min(200, Math.abs(deeper)));
  o.wasZ = w.roams ? (o.z ?? 0) : undefined;
  b.away = up ? 0 : Math.max(-0.75, Math.min(0.75, Math.atan2(-deeper, Math.max(v, 30))));
  if (o.held && h) b.face = h.face;
  else if (v > 24) b.face = Math.sign(o.speed);
  if (talks) b.face = h!.x >= o.x ? 1 : -1;
  b.act = busy > 14 ? "walk" : h?.act === "dance" && !needed ? "dance" : "stand";
  b.air = up;
  const pace = Math.hypot(real, deeper);
  b.want = up ? 0 : pace;
  b.v = busy;
  b.way = (b.way ?? 0) + (up ? 0 : pace * dt);
  const usual = 95 * PACE[b.form!];
  b.t += dt * (b.act === "dance" ? 9 : b.act === "walk" ? 8.5 * Math.max(0.6, Math.min(2, busy / usual)) : b.form === "flyer" || b.form === "fish" ? 7 : 2.5);
  b.sq = 0;
  const s = Math.sin(b.t), hop = Math.abs(Math.sin(b.t * 0.6)), still = b.act === "stand";
  b.bob = still ? 0 : b.form === "hopper" ? hop * tall * 0.2 : Math.abs(s) * tall * 0.035;
  b.tilt = b.act === "dance" ? s * 0.2 : still ? s * 0.01 : s * 0.035;
  if (b.form !== "biped" && b.form !== "hopper") carry(b, dt, { H: w.H, low: !roams && w.riding?.thing !== o });
  if (talks && spoken(w)?.who === "thing") {
    b.tilt += b.face * (0.05 + Math.sin(w.T * 9) * 0.035);
    b.hands = "talk";
  } else b.hands = undefined;
  if (!o.held && !o.vy) o.y = w.G - (b.alt ?? 0);
}
