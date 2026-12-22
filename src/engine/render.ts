// Draws a world. Never changes it: the same world always gives the same picture.
import { box, jitter, mod, oval, type Point, sharp, type Stroke } from "./geometry.ts";
import { type Hero, posed } from "./hero.ts";
import { fold, layout, MOODS, type Scene, SKETCH, TURN } from "./pages.ts";
import { type Emote, LOOP, PEN, type World, ZONE } from "./world.ts";

/** The part of a canvas context the engine uses. */
export type Pen = CanvasRenderingContext2D;

const LIGHT = { paper: "rgb(255, 208, 46)", ink: "rgb(27, 25, 22)", ground: "rgb(242, 96, 60)" };
const DARK = { paper: "rgb(28, 43, 102)", ink: "rgb(255, 242, 207)", ground: "rgb(201, 69, 43)" };
/** A page has its own colours, unless night or day falls on it. */
export function palette(w: World) {
  const mood = w.scene && MOODS[w.scene.mood], plain = w.dark ? DARK : LIGHT;
  return mood && mood[2] === w.dark ? { paper: mood[0], ink: plain.ink, ground: mood[1] } : plain;
}

/** Pen colours. Number 0 is ink, which follows the light. The person has the first four, the agent has all. */
export const COLOURS = ["ink", "#d6213a", "#1769e0", "#ffffff", "#f5a800", "#2f9e4f", "#8a5a2b", "#f48fb1", "#1b1916"];
export const COLOUR_NAMES = ["ink", "red", "blue", "white", "gold", "green", "brown", "pink", "black"] as const;

/** A hand-drawn line that shivers a little, seven times a second. */
export function line(g: Pen, w: World, P: Point[], c: number, width: number, seed = 0, brush?: number[]) {
  if (!P.length) return;
  const f = w.calm ? 0 : (Math.floor(w.T * 7) % 3) + 1;
  const shaky = (q: Point, i: number): Point => [
    q[0] + jitter(i + seed * 7, f) * 1.4,
    q[1] + jitter(i + seed * 7, f + 9) * 1.4,
  ];
  g.strokeStyle = c ? COLOURS[c] : palette(w).ink;
  // A brush changes its width on the way, in steps too small to see.
  const wide = (i: number) => Math.max(0.5, Math.round(width * (brush?.[i] ?? 1) * 2) / 2);
  let now = brush ? wide(0) : width;
  g.lineWidth = now;
  g.beginPath();
  g.moveTo(...shaky(P[0], 0));
  const last = P.at(-1)!;
  if (P.length < 3) g.lineTo(last[0] + 0.1, last[1]);
  for (let i = 1; i < P.length - 1; i++) {
    const b = shaky(P[i], i), d = shaky(P[i + 1], i + 1);
    if (brush && wide(i) !== now) {
      const a = shaky(P[i - 1], i - 1);
      g.stroke();
      g.lineWidth = now = wide(i);
      g.beginPath();
      if (i === 1) g.moveTo(a[0], a[1]);
      else g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    g.quadraticCurveTo(b[0], b[1], (b[0] + d[0]) / 2, (b[1] + d[1]) / 2);
  }
  if (P.length > 2) g.lineTo(last[0], last[1]);
  g.stroke();
}
export const thinLine = (g: Pen, w: World, P: Point[], c: number, seed: number) => line(g, w, P, c, PEN * 0.75, seed);

/** A stroke, filled first if it should be. */
export function drawStroke(g: Pen, w: World, s: Stroke, P: Point[], width: number, seed: number) {
  if (s.f) {
    g.fillStyle = s.c ? COLOURS[s.c] : palette(w).ink;
    fillShape(g, P);
  }
  line(g, w, P, s.c, width * (s.s ?? 1), seed, s.w);
}

/** Many strokes. Colours filled in by the person lie under all of the lines, large ones first, as in a colouring book. */
export function drawStrokes(g: Pen, w: World, all: Stroke[], width: number, seed = 0, points: (s: Stroke, i: number) => Point[] = (s) => s.p) {
  const fills = all.flatMap((s, i) => {
    if (!s.u && s.in === undefined) return [];
    const b = box([s]);
    return [{ c: s.u ? s.c : s.in!, P: points(s, i), size: b.w * b.h }];
  });
  for (const { c, P } of fills.sort((a, b) => b.size - a.size)) {
    g.fillStyle = c ? COLOURS[c] : palette(w).ink;
    fillShape(g, P);
  }
  all.forEach((s, i) => s.u || drawStroke(g, w, s, points(s, i), width, seed + i));
}

function fillShape(g: Pen, P: Point[]) {
  g.beginPath();
  for (const p of P) g.lineTo(p[0], p[1]);
  g.fill();
}

export function drawHero(g: Pen, w: World, h: Hero) {
  const live = h.state === "live";
  g.save();
  g.translate(h.x, h.y);
  if (live) {
    const lift = w.G - h.y;
    g.fillStyle = "#0003";
    g.beginPath();
    g.ellipse(0, lift + 5, (h.w * h.k * 0.42) / (1 + lift / 200), 6, 0, 0, 7);
    g.fill();
  }
  g.translate(h.dx, -h.bob);
  g.rotate(h.tilt);
  g.scale(h.k * h.face * (1 + h.sq), h.k * (1 - h.sq));
  drawStrokes(g, w, h.ss, PEN / Math.sqrt(h.k), 0, (_, n) => posed(h, n, w.T));
  g.restore();
}

export function drawMoon(g: Pen, w: World) {
  const { R, x, y } = w.sun();
  const outer = Array.from({ length: 15 }, (_, i): Point => {
    const t = 0.9 + (i / 14) * 4.48;
    return [x + Math.cos(t) * R, y + Math.sin(t) * R];
  });
  const inner = Array.from({ length: 9 }, (_, i): Point => {
    const t = -0.9 + (i / 8) * 1.8;
    return [x + R * 1.0 - Math.cos(t) * R * 0.95, y + Math.sin(t) * R * 0.78];
  });
  thinLine(g, w, [...outer, ...inner], 0, 230);
}

function drawSun(g: Pen, w: World) {
  if (w.dark && w.nightFell) return drawMoon(g, w);
  const { R, x, y } = w.sun(), turn = w.calm ? 0 : w.T * 0.15;
  const at = (t: number, r: number): Point => [x + Math.cos(t) * r, y + Math.sin(t) * r];
  g.fillStyle = w.scene ? LIGHT.ground : palette(w).ground;
  g.beginPath();
  g.arc(x + 2, y + 2, R, 0, 7);
  g.fill();
  thinLine(g, w, Array.from({ length: 25 }, (_, i) => at((i / 24) * 6.283, R * (1 + 0.03 * Math.sin(i * 2)))), 0, 200);
  for (let i = 0; i < 9; i++) {
    const t = turn + (i / 9) * 6.283;
    thinLine(g, w, [at(t, R * 1.35), at(t + 0.03, R * 1.55), at(t, R * (i % 2 ? 1.75 : 1.95))], 0, 210 + i);
  }
}

export function drawCloud(g: Pen, w: World, x: number, y: number, wet = false, tone = "#fff9") {
  const P: Point[] = [[-34, 11], [-42, 0], [-29, -11], [-19, -25], [3, -28], [14, -15], [32, -13], [41, 2], [31, 12], [-34, 11]];
  if (wet)
    for (let i = 0; i < 9; i++) {
      const u = mod(w.T * 1.7 + i * 0.37, 1), px = x - 30 + i * 7.5, py = y + 18 + u * (w.G - y - 30);
      line(g, w, [[px, py], [px - 1, py + 11]], 2, 3, 250 + i);
    }
  const moved = P.map((p): Point => [x + p[0], y + p[1]]);
  g.fillStyle = tone;
  fillShape(g, moved);
  thinLine(g, w, moved, 0, 260);
}

function drawStorm(g: Pen, w: World) {
  const s = w.storm;
  if (!s) return;
  const hit = s.age - 1.2;
  if (hit >= 0 && hit < 0.6) {
    const f = 1 - hit / 0.6, y = s.y + 22;
    if (!w.calm) {
      g.save();
      g.globalAlpha = 0.4 * f;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w.W, w.H);
      g.restore();
    }
    const bolt = sharp([
      [s.x, y],
      ...s.bolt.map((z, i): Point => [s.x + z, y + (w.G - y) * ((i + 1) / 7 + (i % 2 ? -0.035 : 0.035))]),
      [s.x, w.G + 2],
    ]);
    g.save();
    g.globalAlpha = Math.min(1, f * 2.5);
    line(g, w, bolt, 0, 15, 280);
    line(g, w, bolt, 3, 8, 280);
    g.restore();
  }
  g.save();
  g.globalAlpha = Math.min(1, s.age * 1.4, (3.4 - s.age) * 1.2);
  g.translate(s.x, s.y);
  g.scale(1.5, 1.5);
  drawCloud(g, w, 0, 0, false, w.dark ? "#0b1130cc" : "#4a4658cc");
  g.restore();
}

/** Per landscape: light and dark ground colour, hill height, peak height. */
const LAND: [number[], number[], number, number][] = [
  [[242, 96, 60], [201, 69, 43], 0.05, 0],
  [[74, 160, 92], [44, 116, 69], 0.1, 0],
  [[142, 112, 212], [92, 74, 158], 0.08, 0.2],
  [[222, 92, 132], [156, 58, 94], 0.04, 0],
];

/** The landscape under the view, blended with the next one near a border. */
function landscape(w: World) {
  const f = mod(w.pan + ZONE / 2, LOOP) / ZONE, i = Math.floor(f) % 4;
  const t = Math.max(0, ((f % 1) - 0.7) / 0.3), k = t * t * (3 - 2 * t);
  const A = LAND[i], B = LAND[(i + 1) % 4], mix = (a: number, b: number) => a + (b - a) * k;
  const a = A[w.dark ? 1 : 0], b = B[w.dark ? 1 : 0];
  return {
    colour: `rgb(${a.map((v, j) => Math.round(mix(v, b[j]))).join()})`,
    hill: mix(A[2], B[2]),
    peak: mix(A[3], B[3]),
  };
}

function drawScenery(g: Pen, w: World, L: ReturnType<typeof landscape>) {
  if (!w.grow) return;
  const { W, H, G, pan, grow } = w;
  g.save();
  g.fillStyle = L.colour;
  g.globalAlpha = 0.4;
  g.beginPath();
  g.moveTo(0, G + 8);
  for (let x = 0; x <= W + 10; x += 10) {
    const u = x - W / 2 + pan * 0.5;
    const peak = (n: number, o: number) => 1 - Math.abs((mod(u + o, n) / n) * 2 - 1);
    const hills = L.hill * (1.1 + 0.6 * Math.sin(u * 0.009) + 0.3 * Math.sin(u * 0.021));
    g.lineTo(x, G - grow * H * (hills + L.peak * Math.max(peak(290, 0), peak(410, 120) * 0.8)));
  }
  g.lineTo(W + 10, G + 8);
  g.fill();
  g.restore();

  // Flowers, trees, rocks and houses.
  for (let i = 0; i < 32; i++) {
    const wx = i * 125 + jitter(i, 3) * 60, x = w.wrapX(wx + W / 2 - pan);
    if (x < -60 || x > W + 60) continue;
    const zone = Math.floor(mod(wx + ZONE / 2, LOOP) / ZONE), k = 1 + jitter(i, 5) * 0.5;
    const mark = (P: Point[], n: number, filled = false) => {
      if (filled) {
        g.globalAlpha = 0.55;
        g.fillStyle = L.colour;
        fillShape(g, P);
      }
      g.globalAlpha = 0.5;
      line(g, w, sharp(P), 0, 3, 300 + i * 5 + n);
    };
    g.save();
    g.translate(x, G + 3);
    g.scale(k, k * grow);
    if (zone === 0) {
      mark([[0, 0], [3, -14], [0, -27]], 0);
      mark([[0, -14], [9, -20]], 1);
      mark(Array.from({ length: 9 }, (_, j): Point => [Math.cos(j * 0.785) * 8, -34 + Math.sin(j * 0.785) * 8]), 2, true);
    } else if (zone === 1) {
      mark([[0, 0], [0, -20]], 0);
      mark([[-24, -20], [-9, -50], [-16, -50], [0, -88], [16, -50], [9, -50], [24, -20], [-24, -20]], 1, true);
    } else if (zone === 2) {
      mark([[-27, 0], [-17, -20], [3, -31], [20, -14], [28, 0]], 0, true);
      mark([[3, -31], [-2, -18], [4, -10]], 1);
    } else {
      mark([[-24, 0], [-24, -46], [-30, -44], [2, -72], [30, -44], [24, -46], [24, 0]], 0, true);
      mark([[-6, 0], [-6, -19], [6, -19], [6, 0]], 1);
      mark([[9, -40], [17, -40], [17, -31], [9, -31], [9, -40]], 2);
    }
    g.restore();
  }
}

function drawGround(g: Pen, w: World, colour: string) {
  const { W, H, G, pan } = w;
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(0, H);
  g.lineTo(0, G);
  for (let x = 0; x <= W + 20; x += 20) g.lineTo(x, G + 3 + Math.sin((x + pan) * 0.021) * 2.5 + Math.sin((x + pan) * 0.057) * 1.5);
  g.lineTo(W + 20, H);
  g.fill();
}

function drawIdeas(g: Pen, w: World) {
  if (w.mode !== "live" || w.hero?.state !== "live") return;
  if (w.offer) {
    g.save();
    g.globalAlpha = w.calm ? 0.4 : 0.38 + 0.14 * Math.sin(w.T * 3.5);
    w.offer.ghost(g, w);
    g.restore();
  }
  for (const p of w.ideas) if (w.on.has(p.id)) p.draw?.(g, w);
}

const EMOTE_SHAPES: Record<Emote, [colour: number, points: Point[]][]> = {
  heart: [[1, [[0, 14], [-13, 0], [-12, -10], [-5, -13], [0, -6], [5, -13], [12, -10], [13, 0], [0, 14]]]],
  question: [[0, [[-8, -8], [-4, -14], [4, -14], [8, -8], [4, -2], [0, 2], [0, 6]]], [0, [[0, 13], [0, 14]]]],
  surprise: [[1, sharp([[0, -15], [0, 5]])], [1, [[0, 13], [0, 14]]]],
  music: [[0, sharp([[-3, 10], [-3, -12], [9, -15], [9, 6]])], [0, oval(-7, 11, 4, 3, 8)], [0, oval(5, 7, 4, 3, 8)]],
  sleep: [[0, sharp([[-12, -4], [-2, -4], [-12, 8], [-2, 8]])], [0, sharp([[3, -14], [11, -14], [3, -5], [11, -5]])]],
  sweat: [[2, [[0, -12], [-6, 2], [-3, 9], [3, 9], [6, 2], [0, -12]]]],
  anger: [[1, sharp([[-12, -4], [-4, -4], [-4, -12]])], [1, sharp([[4, -12], [4, -4], [12, -4]])], [1, sharp([[12, 4], [4, 4], [4, 12]])], [1, sharp([[-4, 12], [-4, 4], [-12, 4]])]],
};

/** The agent's additions: a name under the feet, and a feeling above the head. */
function drawLabels(g: Pen, w: World) {
  const h = w.hero;
  if (w.mode !== "live" || h?.state !== "live") return;
  if (w.goal) {
    const { text, found, total } = w.goal;
    g.font = '26px "Patrick Hand", cursive';
    g.textAlign = "left";
    g.fillStyle = palette(w).ink;
    g.fillText(total ? `${text}  ${found}/${total}` : text, 20, w.W < 560 ? 175 : 150);
  }
  if (w.away) return;
  if (w.name) {
    g.font = '24px "Patrick Hand", cursive';
    g.textAlign = "center";
    g.fillStyle = palette(w).ink;
    g.fillText(w.name, h.x, w.G + 34);
  }
  const e = w.emote;
  if (e) {
    g.save();
    g.translate(h.x + h.face * 18, h.y - h.h * h.k - h.bob - 34 - Math.sin(w.T * 4) * 4);
    const pop = Math.min(1, (w.T - e.since) * 6, (e.until - w.T) * 6);
    g.scale(1.5 * pop, 1.5 * pop);
    EMOTE_SHAPES[e.kind].forEach(([c, P], i) => line(g, w, P, c, 3.5, 290 + i));
    g.restore();
  }
}

/** The place of a composed page. A new one draws itself. */
function drawScene(g: Pen, w: World, scene: Scene) {
  const place = layout(w), total = scene.backdrop.reduce((n, s) => n + s.p.length, 0);
  let n = w.calm ? total : ((w.T - scene.since) / SKETCH) * total;
  const begun = scene.backdrop.flatMap((s): Stroke[] => {
    const left = n;
    n -= s.p.length;
    return left <= 0 ? [] : [n >= 0 ? s : { ...s, f: false, p: s.p.slice(0, Math.ceil(left)) }];
  });
  g.save();
  g.globalAlpha = 0.88; // it stays a little behind the story
  drawStrokes(g, w, begun, 4.5, 500, (s) => s.p.map(place));
  g.restore();
}

export function drawWorld(g: Pen, w: World) {
  if (!w.turn) return drawPage(g, w);
  const before = w.seen(w.turn.from), forward = w.at > w.turn.from, p = Math.min(1, (w.T - w.turn.since) / TURN);
  // Leafing back is the same movement the other way round.
  const [under, over] = forward ? [w, before] : [before, w], { flat, back } = fold(w.W, w.H, forward ? p : 1 - p);
  const path = (P: Point[], dx = 0, dy = 0) => {
    g.beginPath();
    P.forEach((q, i) => (i ? g.lineTo(q[0] + dx, q[1] + dy) : g.moveTo(q[0] + dx, q[1] + dy)));
    g.closePath();
  };
  drawPage(g, under);
  if (flat.length > 2) {
    g.save();
    path(flat);
    g.clip();
    drawPage(g, over);
    g.restore();
  }
  if (back.length < 3) return;
  g.save();
  for (const d of [26, 14, 6]) {
    g.fillStyle = "#00000014";
    path(back, d, d * 0.6);
    g.fill();
  }
  g.fillStyle = palette(over).paper;
  path(back);
  g.fill();
  g.fillStyle = over.dark ? "#ffffff2b" : "#ffffff8c";
  g.fill();
  g.restore();
  line(g, over, sharp([...back, back[0]]), 0, 4, 560);
}

export function drawPage(g: Pen, w: World) {
  g.lineCap = g.lineJoin = "round";
  g.fillStyle = palette(w).paper;
  g.fillRect(0, 0, w.W, w.H);
  if (!w.scene || w.scene.sun) drawSun(g, w);
  if (w.scene) {
    drawGround(g, w, palette(w).ground);
    drawScene(g, w, w.scene);
  } else {
    const L = landscape(w);
    drawScenery(g, w, L);
    drawStorm(g, w);
    drawGround(g, w, L.colour);
  }
  if (w.idle && !w.calm) drawHero(g, w, w.idle);
  if (w.mode === "draw") drawStrokes(g, w, w.strokes, PEN);
  if (w.mode === "origin") {
    let n = w.origin!.n;
    const begun = w.strokes.flatMap((s): Stroke[] => {
      const left = n;
      n -= s.p.length;
      if (left <= 0 || (s.u && n < 0)) return [];
      return [n >= 0 ? s : { ...s, in: undefined, p: s.p.slice(0, Math.ceil(left)) }];
    });
    drawStrokes(g, w, begun, PEN);
  }
  if (w.mode === "live" && w.hero?.state === "live") for (const p of w.ideas) if (w.on.has(p.id)) p.back?.(g, w);
  for (const o of w.props) {
    g.save();
    g.translate(o.x, o.y);
    g.scale(1 + o.sq, 1 - o.sq);
    drawStrokes(g, w, o.ss, PEN, 30);
    g.restore();
  }
  if (w.hero && w.mode === "live" && !w.away) drawHero(g, w, w.hero);
  drawIdeas(g, w);
  drawLabels(g, w);
  drawStrokes(g, w, w.pending, PEN, 60);
  drawStrokes(g, w, w.drawing(), PEN, 99);
}
