// Draws a world. Never changes it: the same world always gives the same picture.
import { hullNow } from "./ride.ts";
import { box, jitter, mod, oval, type Point, sharp, type Stroke } from "./geometry.ts";
import { type Hero, posed } from "./hero.ts";
import { fold, layout, MOODS, type Scene, SKETCH, TURN } from "./pages.ts";
import { popped as burst, shape, target, type Wish } from "./wishes.ts";
import { type Affine, BACK, beyond, type Camera, cameraOf, FAR, isLow, depthOf, drawnAt, lane, NEAR, onScreen, popped, seenAt, sheets, small } from "./depth.ts";
import { between, type Lens, lensSeen, type Link } from "./gate.ts";
import { radius } from "./physics.ts";
import { spoken } from "./beats.ts";
import { fontOf, LOOKS, RESTYLE, tint } from "./styles.ts";
import { type Emote, LOOP, PEN, type World, ZONE } from "./world.ts";

/** The part of a canvas context the engine uses. */
export type Pen = CanvasRenderingContext2D;

const LIGHT = { paper: "rgb(255, 208, 46)", ink: "rgb(27, 25, 22)", ground: "rgb(242, 96, 60)" };
const DARK = { paper: "rgb(28, 43, 102)", ink: "rgb(255, 242, 207)", ground: "rgb(201, 69, 43)" };
/** A page has its own colours, unless night or day falls on it. */
export function palette(w: World) {
  const mood = w.scene && MOODS[w.scene.mood], plain = w.dark ? DARK : LIGHT;
  const own = mood && mood[2] === w.dark ? { paper: mood[0], ink: plain.ink, ground: mood[1] } : plain, { style, dark } = w;
  if (style === "scribble") return own;
  return { paper: tint(style, own.paper, "paper", dark), ink: tint(style, own.ink, "ink", dark), ground: tint(style, own.ground, "ground", dark) };
}
/** A pen colour as the style shows it. Number 0 is ink. */
export const penColour = (w: World, c: number) => (c ? tint(w.style, COLOURS[c], "pen", w.dark) : palette(w).ink);

/** Pen colours. Number 0 is ink, which follows the light. The person has the first four, the agent has all. */
export const COLOURS = ["ink", "#d6213a", "#1769e0", "#ffffff", "#f5a800", "#2f9e4f", "#8a5a2b", "#f48fb1", "#1b1916"];
export const COLOUR_NAMES = ["ink", "red", "blue", "white", "gold", "green", "brown", "pink", "black"] as const;

/** A hand-drawn line, in the manner of the style. */
export function line(g: Pen, w: World, P: Point[], c: number, width: number, seed = 0, brush?: number[]) {
  if (!P.length) return;
  const { style } = w, look = LOOKS[style], wide = width * look.width;
  if (style === "scribble") return trace(g, w, P, c, width, seed, brush);
  const base = g.globalAlpha;
  const pass = (alpha: number, k: number, n: number) => {
    g.globalAlpha = base * alpha;
    trace(g, w, P, c, Math.max(0.8, wide * k), seed + n, brush);
  };
  if (style === "neon") {
    pass(0.16, 4.2, 0);
    pass(0.3, 2.2, 0);
    pass(1, 1, 0);
  } else if (style === "chalk") {
    pass(0.5, 1.5, 0);
    pass(0.55, 0.8, 3);
    pass(0.45, 0.5, 6);
  } else if (style === "ink") {
    pass(1, 1, 0);
    pass(0.6, 0.45, 4);
  } else if (style === "watercolour") pass(0.8, 1, 0);
  else {
    if (style === "papercut" && width > 2) {
      g.save();
      g.translate(5, 7);
      g.globalAlpha = base * 0.2;
      trace(g, w, P, 8, wide, seed, brush);
      g.restore();
    }
    pass(1, 1, 0);
  }
  g.globalAlpha = base;
}

/** One stroke of the pen. It shivers a little, seven times a second. */
function trace(g: Pen, w: World, P: Point[], c: number, width: number, seed: number, brush?: number[]) {
  const shake = 1.4 * LOOKS[w.style].shake;
  const f = w.calm ? 0 : (Math.floor(w.T * 7) % 3) + 1;
  const shaky = (q: Point, i: number): Point => [
    q[0] + jitter(i + seed * 7, f) * shake,
    q[1] + jitter(i + seed * 7, f + 9) * shake,
  ];
  g.strokeStyle = penColour(w, c);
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
    g.fillStyle = penColour(w, s.c);
    fillShape(g, w, P);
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
    g.fillStyle = penColour(w, c);
    fillShape(g, w, P);
  }
  all.forEach((s, i) => s.u || drawStroke(g, w, s, points(s, i), width, seed + i));
}

/** Fills a shape with the current colour, in the manner of the style. */
function fillShape(g: Pen, w: World, P: Point[]) {
  const outline = (dx = 0, dy = 0) => {
    g.beginPath();
    for (const p of P) g.lineTo(p[0] + dx, p[1] + dy);
  };
  const { fill } = LOOKS[w.style], base = g.globalAlpha;
  if (fill === "flat") {
    outline();
    return g.fill();
  }
  const colour = g.fillStyle, b = box([{ p: P }]), size = b.w * b.h;
  if (fill === "glow") {
    g.globalAlpha = base * 0.3;
    outline();
    g.fill();
  } else if (fill === "shadow") {
    // A sheet that lies a little above the paper, with its cut edge in the light.
    g.fillStyle = "#00000030";
    outline(7, 10);
    g.fill();
    g.fillStyle = "#ffffffb0";
    outline(-2, -2.5);
    g.fill();
    g.fillStyle = colour;
    if (base > 0.8) g.globalAlpha = 1; // paper hides what lies under it
    outline();
    g.fill();
  } else if (fill === "wash") {
    // Three thin layers that do not quite meet.
    for (const [dx, dy, a] of [[0, 0, 0.5], [2.5, -2, 0.3], [-2, 2.5, 0.3]]) {
      g.globalAlpha = base * a;
      outline(dx, dy);
      g.fill();
    }
  } else {
    outline();
    g.globalAlpha = base * (fill === "hatch" ? (w.dark ? 0.2 : 0.3) : 1);
    g.fill();
    if (size < 60) return void (g.globalAlpha = base);
    g.save();
    outline();
    g.clip();
    // Large areas get wider gaps, so that they cost no more than small ones.
    const gap = Math.max(fill === "dots" ? 7 : 6, Math.sqrt(size) / (fill === "dots" ? 20 : 34));
    g.beginPath();
    if (fill === "dots") {
      g.globalAlpha = base * 0.2;
      g.fillStyle = COLOURS[8];
      for (let y = b.y + gap / 2, n = 0; y < b.b; y += gap, n++)
        for (let x = b.x + (n % 2 ? gap : gap / 2); x < b.r; x += gap) {
          const r = gap * 0.36 * Math.min(1, 0.25 + (y - b.y) / b.h);
          g.moveTo(x + r, y);
          g.arc(x, y, r, 0, 6.3);
        }
      g.fill();
    } else {
      const carved = fill === "carved";
      g.strokeStyle = carved ? palette(w).paper : colour;
      g.globalAlpha = base * (carved ? 0.75 : 0.85);
      g.lineWidth = carved ? 1.6 : Math.min(2.2, gap * 0.24);
      for (let d = -b.h, n = 0; d < b.w; d += carved ? gap * 2 : gap, n++) {
        const u = carved ? 0.55 + jitter(n, 3) * 0.7 : 0, v = carved ? u + 0.2 + jitter(n, 4) * 0.2 : 1, wobble = jitter(n, 7) * gap * 0.5;
        g.moveTo(b.x + d + b.h * (1 - u) + wobble, b.y + b.h * u);
        g.lineTo(b.x + d + b.h * (1 - v) - wobble, b.y + b.h * v);
      }
      g.stroke();
    }
    g.restore();
  }
  g.fillStyle = colour;
  g.globalAlpha = base;
}

/** What the paper itself looks like. */
function drawTexture(g: Pen, w: World) {
  const { W, H, style, pan } = w;
  if (style === "scribble" || style === "papercut" || style === "ink") return;
  g.save();
  g.beginPath();
  if (style === "blueprint" || style === "neon") {
    g.strokeStyle = style === "neon" ? "#ff4fd8" : "#ffffff";
    g.globalAlpha = style === "neon" ? 0.1 : 0.13;
    g.lineWidth = 1;
    for (let x = -mod(pan, 40); x < W; x += 40) (g.moveTo(x, 0), g.lineTo(x, H));
    for (let y = 0; y < H; y += 40) (g.moveTo(0, y), g.lineTo(W, y));
    g.stroke();
  } else if (style === "comic") {
    g.fillStyle = w.dark ? "#ffffff" : "#ffffff";
    g.globalAlpha = w.dark ? 0.1 : 0.32;
    const gap = Math.max(15, W / 60);
    for (let y = 0, n = 0; y < H * 0.62; y += gap, n++) {
      const r = gap * 0.42 * (1 - y / (H * 0.62));
      for (let x = n % 2 ? gap / 2 : 0; x < W; x += gap) (g.moveTo(x + r, y), g.arc(x, y, r, 0, 6.3));
    }
    g.fill();
  } else if (style === "linocut") {
    // Marks of the knife that were left standing.
    g.strokeStyle = palette(w).ink;
    g.globalAlpha = 0.2;
    g.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      const x = mod((jitter(i, 1) + 0.5) * W * 1.4 - pan * 0.2, W * 1.2) - W * 0.1, y = (jitter(i, 2) + 0.5) * H, l = 12 + jitter(i, 5) * 18;
      g.moveTo(x, y);
      g.lineTo(x + l, y - l * 0.25);
    }
    g.stroke();
  } else {
    // Wet spots, or a badly wiped board.
    g.fillStyle = "#ffffff";
    for (let i = 0; i < 9; i++) {
      g.globalAlpha = style === "chalk" ? 0.025 : 0.13;
      g.beginPath();
      g.ellipse((jitter(i, 1) + 0.5) * W, (jitter(i, 2) + 0.5) * H, W * (0.12 + jitter(i, 3) * 0.12), H * (0.1 + jitter(i, 4) * 0.1), jitter(i, 5), 0, 6.3);
      g.fill();
    }
  }
  g.restore();
}

export function drawHero(g: Pen, w: World, h: Hero, shadow = true) {
  const live = h.state === "live";
  g.save();
  g.translate(h.x, h.y);
  if (live && shadow) {
    const lift = w.G - h.y, high = lift + (h.alt ?? 0);
    g.fillStyle = "#0003";
    g.beginPath();
    g.ellipse(0, lift + 5, (h.w * h.k * 0.42) / (1 + high / 200), 6, 0, 0, 7);
    g.fill();
  }
  g.translate(h.dx, -h.bob);
  if (h.roll) {
    // It turns around its middle and is not mirrored: a ball has no front.
    g.scale(1 + h.sq, 1 - h.sq);
    g.translate(0, -radius(h));
    g.rotate(h.roll.a);
    g.translate(0, (h.h * h.k) / 2);
    g.scale(h.k, h.k);
  } else {
    g.rotate(h.tilt);
    g.scale(h.k * h.face * (1 + h.sq), h.k * (1 - h.sq));
  }
  drawStrokes(g, w, h.ss, PEN / Math.sqrt(h.k), 0, (_, n) => posed(h, n, w.T));
  g.restore();
  drawTraces(g, w, h);
}
/** The character. Inside a boat its legs are hidden, even when the boat is only an outline. */
function drawRider(g: Pen, w: World, h: Hero, shadow: boolean) {
  const hull = hullNow(w);
  if (!hull) return drawHero(g, w, h, shadow);
  g.save();
  g.beginPath();
  for (const [x, y] of [[-w.W, -w.H], [w.W * 2, -w.H], [w.W * 2, w.H * 2], [-w.W, w.H * 2]]) g.lineTo(x, y);
  g.closePath();
  hull.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  g.closePath();
  g.clip("evenodd");
  drawHero(g, w, h, shadow);
  g.restore();
}
/** The sea around a ship, and the smoke behind a car. */
export function drawTraces(g: Pen, w: World, h: Hero) {
  if (h.state !== "live" || h.air) return;
  if (h.form === "ship") drawWater(g, w, h);
  if (h.form === "car" && (h.v ?? 0) > 60) drawExhaust(g, w, h);
}

/** How deep a ship lies in the water. A face on the hull stays dry. */
const depth = (h: Hero) => h.h * h.k * 0.06 + 7;
/** A ship brings its own piece of sea. */
function drawWater(g: Pen, w: World, h: Hero) {
  const half = (h.w * h.k) / 2 + 46, deep = depth(h);
  const wave = (y: number, high: number, speed: number, narrow: number) =>
    Array.from({ length: 33 }, (_, i): Point => {
      const u = i / 16 - 1, x = h.x + u * (half - narrow);
      return [x, y + Math.sin((x + w.pan) * 0.045 + w.T * speed) * high * (1 - u * u * 0.6) + u * u * 9];
    });
  const top = wave(h.y - deep, 5, 2.4, 0);
  g.save();
  const base = g.globalAlpha;
  g.globalAlpha = base * 0.62;
  g.fillStyle = penColour(w, 2);
  fillShape(g, w, [...top, [h.x + half * 0.84, h.y + deep + 6], [h.x - half * 0.84, h.y + deep + 6], top[0]]);
  g.globalAlpha = base;
  g.restore();
  line(g, w, top, 0, 4, 590);
  line(g, w, wave(h.y - deep * 0.3, 3, -1.9, half * 0.35), 3, 3, 591);
}

function drawExhaust(g: Pen, w: World, h: Hero) {
  const from = h.x - h.face * (h.w * h.k * 0.5 + 6), y = h.y - h.h * h.k * 0.16, base = g.globalAlpha;
  for (let i = 0; i < 3; i++) {
    const u = w.calm ? (i + 1) / 4 : mod(w.T * 1.1 + i / 3, 1), r = 4 + u * 11;
    g.globalAlpha = base * (1 - u) * 0.8;
    line(g, w, Array.from({ length: 13 }, (_, j): Point => [from - h.face * u * 62 + Math.cos(j * 0.5236) * r, y - u * 24 + Math.sin(j * 0.5236) * r]), 0, 3, 594 + i);
  }
  g.globalAlpha = base;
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
  g.fillStyle = w.scene ? tint(w.style, LIGHT.ground, "pen", w.dark) : palette(w).ground;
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
  fillShape(g, w, moved);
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
    colour: tint(w.style, `rgb(${a.map((v, j) => Math.round(mix(v, b[j]))).join()})`, "ground", w.dark),
    hill: mix(A[2], B[2]),
    peak: mix(A[3], B[3]),
  };
}

/** `wide`: how far beyond the edges of the view. */
function drawHills(g: Pen, w: World, L: ReturnType<typeof landscape>, wide = 0) {
  if (!w.grow) return;
  const { W, H, G, pan, grow } = w;
  g.save();
  g.fillStyle = L.colour;
  g.globalAlpha = 0.4;
  g.beginPath();
  g.moveTo(-wide, G + 8);
  for (let x = -wide; x <= W + wide + 10; x += 10) {
    const u = x - W / 2 + pan * 0.5;
    const peak = (n: number, o: number) => 1 - Math.abs((mod(u + o, n) / n) * 2 - 1);
    const hills = L.hill * (1.1 + 0.6 * Math.sin(u * 0.009) + 0.3 * Math.sin(u * 0.021));
    g.lineTo(x, G - grow * H * (hills + L.peak * Math.max(peak(290, 0), peak(410, 120) * 0.8)));
  }
  g.lineTo(W + wide + 10, G + 8);
  g.fill();
  g.restore();
}

function drawPlants(g: Pen, w: World, L: ReturnType<typeof landscape>, wide = 0) {
  if (!w.grow) return;
  const { W, G, pan, grow } = w;
  // Flowers, trees, rocks and houses.
  for (let i = 0; i < 32; i++) {
    const wx = i * 125 + jitter(i, 3) * 60, x = w.wrapX(wx + W / 2 - pan);
    if (x < -60 - wide || x > W + 60 + wide) continue;
    const zone = Math.floor(mod(wx + ZONE / 2, LOOP) / ZONE), k = 1 + jitter(i, 5) * 0.5;
    const mark = (P: Point[], n: number, filled = false) => {
      if (filled) {
        g.globalAlpha = 0.55;
        g.fillStyle = L.colour;
        fillShape(g, w, P);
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

/** `solid`: the little friend has a body, so it is drawn with the others. */
function drawIdeas(g: Pen, w: World, solid = false) {
  if (w.mode !== "live" || w.hero?.state !== "live") return;
  if (w.offer) {
    g.save();
    g.globalAlpha = w.calm ? 0.4 : 0.38 + 0.14 * Math.sin(w.T * 3.5);
    w.offer.ghost(g, w);
    g.restore();
  }
  for (const p of w.ideas) if (w.on.has(p.id) && !(solid && p.id === "mate")) p.draw?.(g, w);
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
    g.font = fontOf(w.style, 26);
    g.textAlign = "left";
    g.fillStyle = palette(w).ink;
    g.fillText(total ? `${text}  ${found}/${total}` : text, 20, w.W < 560 ? 175 : 150);
  }
  if (w.away) return;
  if (w.name) {
    g.font = fontOf(w.style, 24);
    g.textAlign = "center";
    g.fillStyle = palette(w).ink;
    // Below the water, where one can read it.
    g.fillText(w.name, h.x, (w.riding ? w.riding.thing.y + (w.riding.thing.body?.form === "ship" ? 14 : 0) : w.wide && !h.air ? Math.max(w.G - 200, h.y + (h.alt ?? 0) * h.k) : w.G) + 34 + (h.form === "ship" ? depth(h) : 0));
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

/** An oval around (0, 0), with a tail in the direction of what it is about. */
function balloon(g: Pen, w: World, a: number, b: number, way: number, far: number, seed: number) {
  const edge = Array.from({ length: 27 }, (_, i): Point => {
    // The tail is a gap in the oval, drawn out.
    const t = way + 0.16 + (i / 26) * (6.283 - 0.32);
    return [Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.75 * a, Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.75 * b];
  });
  const reach = Math.min(far - 6, Math.hypot(Math.cos(way) * a, Math.sin(way) * b) + 34);
  const tip: Point = [Math.cos(way) * reach, Math.sin(way) * reach], all: Point[] = [...edge, tip, tip, edge[0], edge[0]];
  g.fillStyle = w.style === "scribble" ? (w.dark ? "#101a42" : "#fffaf0") : tint(w.style, w.dark ? "#101a42" : "#fffaf0", "paper", w.dark);
  g.beginPath();
  for (const p of all) g.lineTo(p[0], p[1]);
  g.fill();
  line(g, w, all, 0, 3.5, seed);
}

/** What somebody says in a talk. As long as nobody has written the words, it is a scribble. */
function drawSpeech(g: Pen, w: World) {
  const now = spoken(w), o = w.beat?.thing, h = w.hero;
  if (!now || !h) return;
  const mine = now.who === "character" || !o, x = mine ? h.x : o.x, top = mine ? h.y - h.h * h.k - h.bob : o.y - o.h * (o.k ?? 1);
  const { lines, a, b } = now.text === null ? { lines: [], a: 46, b: 27 } : shape(now.text);
  // Away from the other one, and never off the page.
  const off = o ? Math.sign(x - (mine ? o.x : h.x)) || 1 : h.face, at: Point = [Math.max(a + 8, Math.min(w.W - a - 8, x + off * a * 0.45)), Math.max(b + 96, top - b - 30)];
  const pop = w.calm ? 1 : Math.min(1, now.age * 7 + 0.2, now.left * 7 + 0.2), dx = x - at[0], dy = Math.max(top - 4, at[1] + b + 12) - at[1];
  g.save();
  g.translate(at[0], at[1]);
  g.scale(pop, pop);
  balloon(g, w, a, b, Math.atan2(dy, dx), Math.hypot(dx, dy), 650 + now.n);
  g.font = fontOf(w.style, 22);
  g.textAlign = "center";
  g.fillStyle = palette(w).ink;
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * 24 + 6));
  if (now.text === null)
    for (const n of [0, 1]) {
      const long = Math.round(Math.min(1, Math.max(0, now.age * 1.6 - n * 0.5)) * (n ? 8 : 12));
      if (long > 1) line(g, w, Array.from({ length: long }, (_, i): Point => [-28 + i * 5, (n ? 9 : -6) + jitter(i + now.n * 13, n + 3) * 11]), 0, 3, 660 + n);
    }
  g.restore();
}

/** A balloon with what the person asked for. While the agent makes it, a pencil scribbles in it. It bursts where the thing appears. */
function drawWish(g: Pen, w: World, q: Wish) {
  const { lines, a, b: low } = shape(q.text), making = q.state === "promised", b = low + (making ? 9 : 0), pop = burst(w, q), { ink } = palette(w);
  const [tx, ty] = target(w, q), way = Math.atan2(ty - q.y, tx - q.x);
  g.save();
  const bang = pop > 0 && q.state === "done";
  g.translate(bang ? tx : q.x, bang ? ty : q.y);
  if (bang) {
    for (let i = 0; i < 9; i++) {
      const t = (i / 9) * 6.283, near = 0.7 + pop * 0.5, far = near + 0.35 * (1 - pop);
      line(g, w, [[Math.cos(t) * 52 * near, Math.sin(t) * 52 * near], [Math.cos(t) * 52 * far, Math.sin(t) * 52 * far]], i % 3 ? 4 : 1, 5, 620 + i);
    }
    return g.restore();
  }
  g.globalAlpha = 1 - pop;
  const beat = making ? 1 + Math.sin(w.T * 5) * 0.015 : 1;
  g.scale(beat, beat);
  balloon(g, w, a, b, way, Math.hypot(tx - q.x, ty - q.y), 600 + q.id);
  g.font = fontOf(w.style, 22);
  g.textAlign = "center";
  g.fillStyle = ink;
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * 24 + (making ? -6 : 3)));
  if (making) {
    const u = w.calm ? 1 : mod(w.T * 0.55, 1), wide = a * 0.95, n = Math.max(2, Math.ceil(u * 16));
    const mark = Array.from({ length: n }, (_, i): Point => [-wide / 2 + (i / 15) * wide, b - 13 + (i % 2 ? 3 : -3)]);
    line(g, w, mark, 1, 2.5, 640);
    const [x, y] = mark.at(-1)!;
    line(g, w, sharp([[x, y], [x + 9, y + 2], [x + 25, y + 14], [x + 20, y + 20], [x + 5, y + 9], [x, y]]), 0, 2.5, 641);
  }
  g.restore();
}

/** The inner page is seen in a spot of the outer one, and the view dives into it. p runs from 0 (outside) to 1 (inside). */
function drawDive(g: Pen, outer: World, inner: World, { at, r, way }: Link, p: number) {
  const { W, H, G } = outer, e = p * p * (3 - 2 * p), short = Math.min(W, H) / 2, far = Math.hypot(W, H) / 2, s0 = r / short, s = s0 ** (1 - e), S = s / s0;
  const near = (S - 1) / (1 / s0 - 1), x = at[0] + (W / 2 - at[0]) * near, y = at[1] + (H / 2 - at[1]) * near;
  g.fillStyle = palette(outer).paper;
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(x, y);
  g.scale(S, S);
  g.translate(-at[0], -at[1]);
  drawPage(g, outer);
  g.restore();
  // The spot opens first, and grows until it is the whole view.
  const R = s * (short + (far * 1.06 - short) * e) * Math.min(1, p * 7), slim = way === "door" ? 0.62 + 0.38 * e : 1;
  if (R < 2) return;
  const edge = Array.from({ length: 41 }, (_, i): Point => {
    const t = (i / 40) * 6.2832, c = Math.cos(t), d = Math.sin(t);
    // A doorway is narrow, round at the top and flat at the bottom.
    const flat = way === "door" && d > 0 ? 1 - (1 - e) * 0.8 : 1;
    return [x + Math.sign(c) * Math.abs(c) ** flat * R * slim, y + Math.sign(d) * Math.abs(d) ** flat * R];
  });
  g.save();
  g.beginPath();
  for (const q of edge) g.lineTo(q[0], q[1]);
  g.closePath();
  g.clip();
  // The page is wider than high: beyond its edges its paper and ground go on.
  g.fillStyle = palette(inner).paper;
  g.fillRect(0, 0, W, H);
  g.fillStyle = palette(inner).ground;
  g.fillRect(0, y + (G - H / 2) * s, W, H);
  g.translate(x, y);
  g.scale(s, s);
  g.translate(-W / 2, -H / 2);
  drawPage(g, inner);
  g.restore();
  line(g, outer, edge, 0, 5 + 5 * e, 570);
}

/** The magnifying glass that the person holds over something. */
function drawLens(g: Pen, w: World, l: Lens) {
  const [x, y] = lensSeen(w, l), r = l.r * (1 + (w.calm ? 0 : Math.sin(w.T * 4) * 0.03)), age = Math.min(1, (w.T - l.since) * 4);
  const ring = (k: number) => Array.from({ length: 31 }, (_, i): Point => [x + Math.cos((i / 30) * 6.2832) * r * k * age, y + Math.sin((i / 30) * 6.2832) * r * k * age]);
  g.save();
  const base = g.globalAlpha;
  g.globalAlpha = base * 0.22;
  g.fillStyle = "#ffffff";
  g.beginPath();
  for (const q of ring(1)) g.lineTo(q[0], q[1]);
  g.fill();
  g.globalAlpha = base;
  g.restore();
  line(g, w, ring(1), 0, 6, 580);
  const a = 0.8, c = Math.cos(a), d = Math.sin(a);
  line(g, w, [[x + c * r, y + d * r], [x + c * (r + 20), y + d * (r + 20)], [x + c * (r + 44), y + d * (r + 44)]], 6, 11, 581);
  // A glint that wanders while the agent is looking.
  const t = w.calm ? -2.2 : w.T * 1.3;
  line(g, w, Array.from({ length: 7 }, (_, i): Point => [x + Math.cos(t + i * 0.11) * r * 0.72, y + Math.sin(t + i * 0.11) * r * 0.72]), 3, 4, 582);
}

/** The strokes of a place that are there already. A new one draws itself. */
function begun(w: World, scene: Scene): Stroke[] {
  const total = scene.backdrop.reduce((n, s) => n + s.p.length, 0);
  let n = w.calm ? total : ((w.T - scene.since) / SKETCH) * total;
  return scene.backdrop.flatMap((s): Stroke[] => {
    const left = n;
    n -= s.p.length;
    return left <= 0 ? [] : [n >= 0 ? s : { ...s, f: false, p: s.p.slice(0, Math.ceil(left)) }];
  });
}
/** The place of a composed page. */
function drawScene(g: Pen, w: World, scene: Scene) {
  const place = layout(w);
  g.save();
  g.globalAlpha = 0.88; // it stays a little behind the story
  drawStrokes(g, w, begun(w, scene), 4.5, 500, (s) => s.p.map(place));
  g.restore();
}

/** The pencil of a person, for videos. */
export function drawPencil(g: Pen, w: World, [x, y]: Point, c: number) {
  const at = (a: number, b: number): Point => [x + a, y + b];
  g.fillStyle = "#fffaf0";
  g.beginPath();
  for (const p of [at(2, -2), at(5, -18), at(38, -66), at(54, -55), at(20, -7)]) g.lineTo(...p);
  g.fill();
  drawStrokes(g, w, [{ c: 0, p: [at(1, -1), at(5, -18), at(38, -66), at(54, -55), at(20, -7), at(1, -1)] }, { c: 0, p: [at(5, -18), at(20, -7)] }], 3);
  g.fillStyle = c ? COLOURS[c] : "#1b1916";
  g.beginPath();
  g.arc(x + 2, y - 2, 3.5, 0, 7);
  g.fill();
}

export function drawWorld(g: Pen, w: World) {
  if (!w.turn) {
    drawPage(g, w);
    if (w.lens && w.mode === "live") drawLens(g, w, w.lens);
    if (!w.restyle) return;
    // The new style is painted over the old one, from left to right.
    const p = Math.min(1, (w.T - w.restyle.since) / RESTYLE), edge = p * p * (3 - 2 * p) * (w.W + 160) - 80;
    g.save();
    g.beginPath();
    g.moveTo(w.W + 5, -5);
    for (let i = 0; i <= 16; i++) g.lineTo(edge + (i % 2 ? 34 : -34) + jitter(i, 8) * 30 + (i / 16 - 0.5) * -90, (i / 16) * w.H);
    g.lineTo(w.W + 5, w.H + 5);
    g.closePath();
    g.clip();
    drawPage(g, w.inStyle(w.restyle.from));
    return g.restore();
  }
  const before = w.seen(w.turn.from), forward = w.at > w.turn.from, p = Math.min(1, (w.T - w.turn.since) / TURN);
  const way = between(w.pages, w.turn.from, w.at);
  if (way) return way.inwards ? drawDive(g, before, w, way.link, p) : drawDive(g, w, before, way.link, 1 - p);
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

/** What draws the figures of a popped-up page with real bodies. Only a browser has it; without, they stay cut out of paper. */
export interface Bodies {
  /** Not when the browser has taken the graphics away. */
  ready(): boolean;
  /** Draws all of them over the page, as strongly as `alpha` says. */
  paint(g: Pen, w: World, camera: Camera, alpha: number): void;
}
let bodies: Bodies | null = null;
export const setBodies = (b: Bodies | null) => void (bodies = b);

/** The same page, popped up: the place stands in sheets behind one another, and the figures have bodies. */
function drawDeep(g: Pen, w: World) {
  const { W, H, G } = w, c = cameraOf(w), wide = W * (w.wide ? 0.7 : 0.4), far = w.wide ? FAR - 230 : FAR;
  // How things at some depth are seen, and what belongs to the character.
  const stand = (z: number, x: number) => (w.wide ? c.stand(z, x) : c.sheet(z)), story = w.wide ? c.stand(w.hero ? depthOf(w, w.hero) : 0, w.hero?.x) : c.story;
  const on = (m: Affine, draw: () => void) => { g.save(); g.transform(...m); draw(); g.restore(); };
  const area = (colour: string, ...P: Point[]) => { g.fillStyle = colour; g.beginPath(); for (const p of P) g.lineTo(p[0], p[1]); g.fill(); };
  g.lineCap = g.lineJoin = "round";
  g.fillStyle = palette(w).paper;
  g.fillRect(0, 0, W, H);
  drawTexture(g, w);
  if (!w.scene || w.scene.sun) drawSun(g, w);

  const L = w.scene ? null : landscape(w), ground = L ? L.colour : palette(w).ground;
  if (L) on(c.sheet(far), () => drawHills(g, w, L, wide * 1.6));
  const [a, b, d, e] = [c.project([-wide * 2, G + 3], far), c.project([W + wide * 2, G + 3], far), c.project([W + wide, G + 3], NEAR), c.project([-wide, G + 3], NEAR)];
  area(ground, a, b, d, e);
  if (w.scene) {
    const place = layout(w), now = begun(w, w.scene), { backdrop } = w.scene;
    const paint = (ss: { s: Stroke; n: number }[]) => {
      g.globalAlpha = 0.88;
      drawStrokes(g, w, ss.map((e) => e.s), 4.5, 500 + (ss[0]?.n ?? 0), (s) => beyond(s.p).map(place));
    };
    // The sorting looks at the finished place, so that nothing jumps while it is drawn.
    for (const { z, ss } of sheets(backdrop, w.wide)) {
      const there = ss.flatMap(({ n }) => (now[n] ? [{ s: now[n], n }] : []));
      if (there.length) on(c.sheet(z), () => paint(there));
    }
    drawFront();
    const under = now.map((s, n) => ({ s, n })).filter((e) => isLow(backdrop[e.n]));
    if (under.length) on(c.sheet(NEAR), () => paint(under));
  } else {
    on(c.sheet(w.wide ? BACK - 60 : FAR * 0.4), () => drawPlants(g, w, L!, wide));
    on(c.story, () => drawStorm(g, w));
    drawFront();
  }
  function drawFront() {
    // The ground is cut off at the front, a little darker there.
    const P: Point[] = [d, e, c.project([-wide, H * 1.5], NEAR), c.project([W + wide, H * 1.5], NEAR)];
    area(ground, ...P);
    g.save();
    g.globalAlpha *= 0.1 * c.amount;
    area("#000000", ...P);
    g.restore();
  }

  const live = w.hero!.state === "live", hero = w.away ? null : w.hero;
  if (live) on(story, () => { for (const p of w.ideas) if (w.on.has(p.id)) p.back?.(g, w); });
  // Shadows lie on the ground.
  const shade = (x: number, y: number, half: number, z: number) => {
    const k = half / (1 + Math.max(0, G - y) / 200);
    area("#0003", ...Array.from({ length: 25 }, (_, i) => w.wide
      ? c.project([W / 2 + (x + Math.cos(i * 0.2618) * k - W / 2) * small(z), G + 4], z + Math.sin(i * 0.2618) * k * 0.55 * c.amount)
      : c.project([x + Math.cos(i * 0.2618) * k, G + 4], z + Math.sin(i * 0.2618) * k * 0.55 * c.amount)));
  };
  for (const o of w.props) if (!o.held || o === w.riding?.thing) shade(o.x, o.y - (o.body?.alt ?? 0), o.w * (o.k ?? 1) * 0.45, lane(w, o));
  if (hero && !w.riding) shade(hero.x, hero.y - (hero.alt ?? 0), hero.w * hero.k * 0.42, depthOf(w, hero));
  const mate = w.mate && w.on.has("mate") ? w.mate : null;
  if (mate) shade(mate.x, mate.y, mate.w * mate.k * 0.42, w.wide ? depthOf(w, mate) : -30);

  // The flat figures fade while they get their bodies.
  const alpha = Math.min(1, c.amount * 4), solid = !!bodies?.ready();
  if (!solid || alpha < 1) {
    const all = w.props.map((o) => ({ z: lane(w, o), m: stand(lane(w, o), o.x), draw: () => drawProp(g, w, o, false) }));
    if (hero) all.push({ z: depthOf(w, hero), m: story, draw: () => drawRider(g, w, hero, false) });
    if (w.wide) all.sort((a, b) => a.z - b.z);
    for (const { m, draw } of all) on(m, draw);
  }
  if (solid) {
    bodies!.paint(g, w, c, alpha);
    for (const o of w.props) if (o.body) on(stand(lane(w, o), o.x), () => drawTraces(g, w, { ...o.body!, x: o.x, y: o.y }));
    if (hero) on(story, () => drawTraces(g, w, hero));
  }
  on(story, () => { drawIdeas(g, w, solid); if (!w.wide) drawOverlay(g, w); });
  // Writing stays as large as ever, however far away the character is.
  if (w.wide) drawOverlay(g, onScreen(w));
  const z = drawnAt(w), seen = (s: Stroke) => s.p.map((q) => seenAt(w, q, z));
  drawStrokes(g, w, w.pending, PEN, 60, seen);
  drawStrokes(g, w, w.drawing(), PEN, 99, seen);
}

/** A spot of the page, or many, as they are seen. For what is drawn over a page from outside. */
export const seenStroke = (w: World, s: Stroke): Stroke => (popped(w) ? { ...s, p: s.p.map((q) => seenAt(w, q)) } : s);

function drawProp(g: Pen, w: World, o: World["props"][number], shadow = true) {
  g.save();
  g.translate(o.x, o.y);
  if (o.tilt) g.rotate(o.tilt);
  const k = o.k ?? 1;
  g.scale((1 + o.sq) * k * (o.kx ?? 1), (1 - o.sq) * k * (o.ky ?? 1));
  if (o.body) {
    g.translate(-o.x, -o.y);
    drawHero(g, w, { ...o.body, x: o.x, y: o.y + (o.body.alt ?? 0) }, shadow);
  } else drawStrokes(g, w, o.ss, PEN, 30);
  g.restore();
}

function drawOverlay(g: Pen, w: World) {
  drawLabels(g, w);
  if (w.mode !== "live") return;
  drawSpeech(g, w);
  for (const q of w.wishes) drawWish(g, w, q);
}

export function drawPage(g: Pen, w: World) {
  if (popped(w)) return drawDeep(g, w);
  g.lineCap = g.lineJoin = "round";
  g.fillStyle = palette(w).paper;
  g.fillRect(0, 0, w.W, w.H);
  drawTexture(g, w);
  if (!w.scene || w.scene.sun) drawSun(g, w);
  if (w.scene) {
    drawGround(g, w, palette(w).ground);
    drawScene(g, w, w.scene);
  } else {
    const L = landscape(w);
    drawHills(g, w, L);
    drawPlants(g, w, L);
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
  const r = w.riding, on = r?.thing;
  for (const o of w.props) if (o !== on || !r?.hull) drawProp(g, w, o);
  if (w.hero && w.mode === "live" && !w.away) drawRider(g, w, w.hero, !r);
  if (on && r?.hull) drawProp(g, w, on);
  drawIdeas(g, w);
  drawOverlay(g, w);
  drawStrokes(g, w, w.pending, PEN, 60);
  drawStrokes(g, w, w.drawing(), PEN, 99);
}
