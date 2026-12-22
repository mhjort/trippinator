import { type Box, box, dist, inside, length, type Point, type Stroke } from "./geometry.ts";

/** Hair is anything that sways: tails and ears too. */
export type LimbKind = "leg" | "arm" | "hair";
export type Part = LimbKind | "body";
/** Corrections by stroke index, for when the guess is wrong. */
export type RigFix = Record<number, Part>;

/** A part of a stroke, up to point index `to`, that swings around the pivot (x, y). */
export interface Limb {
  to: number;
  x: number;
  y: number;
  kind: LimbKind;
  tx: number;
  ph: number;
  side: number;
  ref?: Limb;
}
export interface RigStroke extends Stroke {
  /** Empty for strokes that belong to the body. */
  seg: Limb[];
  hat?: boolean;
  /** The wheel that it turns with. See form.ts. */
  wheel?: { x: number; y: number; r: number };
  /** Its number in the labelled picture. */
  n?: number;
}
export interface Rig {
  ss: RigStroke[];
  w: number;
  h: number;
  B: Box;
  legs: boolean;
}

/**
 * Work out which of the person's strokes are body, legs, arms and hair. Nothing is redrawn:
 * points are only moved so that (0, 0) is the middle of the feet.
 */
export function rig(source: Stroke[], fix: RigFix = {}): Rig {
  const B = box(source);
  const ss: RigStroke[] = source.map((s) => ({ ...s, p: s.p.map((q): Point => [q[0] - B.cx, q[1] - B.b]), seg: [] }));
  // Patches of colour are no limbs. They move with the line they lie at.
  const lines = ss.some((s) => !s.u) ? ss.filter((s) => !s.u) : ss, patches = ss.filter((s) => !lines.includes(s));
  const parts = lines.map((s) => {
    const i = ss.indexOf(s);
    const b = box([s]);
    return { s, b, fix: fix[i] as Part | undefined, area: b.w * b.h, closed: s.p.length > 5 && dist(s.p[0], s.p.at(-1)!) < length(s) * 0.18 };
  });
  type Piece = (typeof parts)[number];

  // The body is the biggest closed shape, or the biggest stroke when nothing is closed.
  const free = parts.filter((i) => !i.fix || i.fix === "body"), able = free.length ? free : parts;
  const pool = able.some((i) => i.closed) ? able.filter((i) => i.closed) : able;
  const body = pool.reduce((a, b) => (b.area > a.area ? b : a));
  const core = new Set<Piece>([body]);
  // A head: closed, above the body, roughly centred.
  for (const i of parts)
    if (i.closed && i.area > body.area * 0.12 && i.b.cy < body.b.cy && Math.abs(i.b.cx - body.b.cx) < body.b.w * 0.6) core.add(i);
  // Faces and buttons: mostly inside a closed core shape.
  const hulls = [...core].filter((i) => i.closed);
  for (const i of parts)
    if (hulls.some((h) => i.s.p.filter((q) => inside(q, h.s.p)).length > i.s.p.length * 0.6)) core.add(i);
  // A stick figure's spine.
  for (const i of parts)
    if (
      !core.has(i) && !i.closed && i.b.b > body.b.b && i.b.b < -B.h * 0.16 && i.b.w < i.b.h * 0.5 &&
      Math.abs(i.b.cx - body.b.cx) < Math.max(body.b.w * 0.3, 12)
    )
      core.add(i);

  for (const i of parts)
    if (i.fix === "body") core.add(i);
    else if (i.fix && i !== body) core.delete(i);

  const near = (s: Stroke, points: Point[]) => {
    let d = 1e9, k = 0, o = 0;
    s.p.forEach((q, i) =>
      points.forEach((r, j) => {
        const e = dist(q, r);
        if (e < d) [d, k, o] = [e, i, j];
      }),
    );
    return { d, k, o };
  };
  const thin = (p: Point[]) => p.filter((_, i) => i % 3 === 0 || i === p.length - 1);
  const corePoints = [...core].flatMap((i) => thin(i.s.p));
  const rest = parts
    .filter((i) => !core.has(i))
    .map((i) => ({ ...i, n: near(i.s, corePoints) }))
    .sort((a, b) => a.n.d - b.n.d);

  const limbs: Limb[] = [];
  const done: Piece[] = [];
  for (const i of rest) {
    // Closer to another limb than to the body: a hand, a shoe. It moves with that limb.
    let host: Limb | null = null, hostDistance = i.n.d * 0.6;
    if (!i.fix) for (const d of done) {
      const n = near(i.s, d.s.p);
      if (n.d < hostDistance) {
        hostDistance = n.d;
        host = d.s.seg.find((e) => n.o <= e.to) || d.s.seg[0];
      }
    }
    if (host) {
      i.s.seg = [{ ...host, to: 1e9, ref: host }];
      continue;
    }
    // A stroke that crosses the body in its middle is two limbs, such as both arms in one line.
    const P = i.s.p, k = i.n.k;
    const cut = !i.closed && k > P.length * 0.15 && k < P.length * 0.85;
    for (const [from, to] of cut ? [[0, k], [k + 1, 1e9]] : [[0, 1e9]]) {
      const pivot = P[k];
      const tip = P.slice(from, to + 1).reduce((m, q) => (dist(q, pivot) > dist(m, pivot) ? q : m), pivot);
      const dx = tip[0] - pivot[0], dy = tip[1] - pivot[1];
      const kind: LimbKind =
        i.fix && i.fix !== "body" ? i.fix
        : tip[1] > -B.h * 0.22 && dy > Math.abs(dx) * 0.4 ? "leg"
        : dy < 0 && Math.abs(dx) < -dy * 0.8 && pivot[1] < body.b.cy ? "hair"
        : "arm";
      const limb: Limb = { to, x: pivot[0], y: pivot[1], kind, tx: tip[0], ph: 0, side: dx < 0 ? -1 : 1 };
      i.s.seg.push(limb);
      limbs.push(limb);
    }
    done.push(i);
  }

  for (const patch of patches) {
    const votes = new Map<RigStroke, number[]>();
    for (const q of patch.p.filter((_, i) => i % 4 === 0)) {
      let best = lines[0], at = 0, d = 1e9;
      for (const s of lines) s.p.forEach((r, i) => dist(q, r) < d && ([best, at, d] = [s, i, dist(q, r)]));
      votes.set(best, [...(votes.get(best) ?? []), at]);
    }
    const [host, hits] = [...votes].reduce((a, b) => (b[1].length > a[1].length ? b : a));
    const middle = hits.sort((a, b) => a - b)[hits.length >> 1], limb = host.seg.find((e) => middle <= e.to) ?? host.seg[0];
    if (limb) patch.seg = [{ ...limb, to: 1e9, ref: limb.ref ?? limb }];
  }

  // Neighbouring legs swing in opposite phase, and arms oppose the legs.
  const ordered = (kind: LimbKind) => limbs.filter((l) => l.kind === kind).sort((a, b) => a.tx - b.tx);
  ordered("leg").forEach((l, i) => (l.ph = (i % 2) * Math.PI));
  ordered("arm").forEach((l, i) => (l.ph = ((i + 1) % 2) * Math.PI));
  for (const s of ss) for (const e of s.seg) if (e.ref) e.ph = e.ref.ph;

  return { ss, w: Math.max(B.w, 20), h: Math.max(B.h, 20), B, legs: limbs.some((l) => l.kind === "leg") };
}
