// The camera. A film is a row of pictures, 30 a second, each a function that paints itself on a canvas of 1920 x 1080.
import { type Point, seeded } from "../engine/geometry.ts";
import { drawPencil, drawStrokes, drawWorld, seenStroke } from "../engine/render.ts";
import type { Sandbox } from "../engine/script.ts";
import { type Entry, path } from "../engine/session.ts";
import type { World } from "../engine/world.ts";
import { CREDITS, ending, type Film, type FilmLook, FPS, lengthOf, onCards, playing, reading, type Scene } from "./film.ts";
import { type Moment, tell } from "./telling.ts";

export const WIDE = 1920, HIGH = 1080;
export type Pen = CanvasRenderingContext2D;
export type Paint = (g: Pen) => void;
/** For the sound: what happens when, in seconds. */
export interface Cue { at: number; what: "scene" | "stamp" | "draw" | "rewind" | "line"; long: number }

interface Style {
  font: string;
  /** Letters compared to the usual size. */
  size: number;
  paper: string;
  ink: string;
  accent: string;
  /** How the narrator's words look. */
  words: "subtitle" | "typed" | "cards" | "headline" | "label";
  /** Colours laid over the picture: composite operation, colour, strength. */
  grade: [GlobalCompositeOperation, string, number][];
  vignette: number;
  grain: number;
  bars: number;
  between: "fade" | "cut" | "iris" | "wipe";
  /** How much the camera moves by itself. */
  drift: number;
}
const STYLES: Record<FilmLook, Style> = {
  nature: { font: "Caveat", size: 1.18, paper: "#203a2c", ink: "#f4f0dc", accent: "#c9dd8b", words: "subtitle", grade: [["soft-light", "#ffe7a8", 0.35]], vignette: 0.35, grain: 0, bars: 0, between: "fade", drift: 0.1 },
  crime: { font: "Special Elite", size: 0.84, paper: "#14171c", ink: "#e9e4d6", accent: "#c8322b", words: "typed", grade: [["saturation", "#777777", 0.62], ["multiply", "#7f93ad", 0.72]], vignette: 0.75, grain: 0.1, bars: 110, between: "cut", drift: 0.13 },
  silent: { font: "Londrina Solid", size: 1.05, paper: "#0d0c0b", ink: "#f3ecd8", accent: "#f3ecd8", words: "cards", grade: [["saturation", "#777777", 1], ["multiply", "#e9dcc0", 0.8]], vignette: 0.7, grain: 0.17, bars: 0, between: "iris", drift: 0 },
  sport: { font: "Bangers", size: 1.12, paper: "#0b2a8c", ink: "#ffffff", accent: "#ffd400", words: "headline", grade: [["saturation", "#ff2200", 0.18]], vignette: 0, grain: 0, bars: 0, between: "wipe", drift: 0.05 },
  science: { font: "Architects Daughter", size: 0.96, paper: "#e2d9b8", ink: "#27434a", accent: "#d9682c", words: "label", grade: [["saturation", "#777777", 0.35], ["multiply", "#dfe6c4", 0.85]], vignette: 0.25, grain: 0.09, bars: 0, between: "cut", drift: 0.04 },
  elegy: { font: "Cabin Sketch", size: 0.95, paper: "#2b211b", ink: "#f0dfc0", accent: "#d7a76a", words: "subtitle", grade: [["color", "#a8763f", 0.62], ["soft-light", "#f7ddb0", 0.5]], vignette: 0.6, grain: 0.09, bars: 70, between: "fade", drift: 0.08 },
  myth: { font: "Caesar Dressing", size: 0.98, paper: "#1c0f0a", ink: "#ffdf9a", accent: "#e8792b", words: "subtitle", grade: [["multiply", "#d98d4a", 0.55], ["soft-light", "#ffb52e", 0.45]], vignette: 0.8, grain: 0.04, bars: 120, between: "fade", drift: 0.14 },
};
const fontOf = (s: Style, size: number) => `${Math.round(size * s.size)}px "${s.font}", "Patrick Hand", cursive`;
const ease = (u: number) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

function wrap(g: Pen, text: string, most: number) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (g.measureText(next).width > most && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  if (lines.length !== 2) return lines;
  // Two even lines look better than one and a word.
  const words = text.split(/\s+/), wide = (t: string) => g.measureText(t).width;
  return words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]).filter((two) => two.every((t) => wide(t) <= most))
    .reduce((a, b) => (Math.abs(wide(b[0]) - wide(b[1])) < Math.abs(wide(a[0]) - wide(a[1])) ? b : a), lines);
}

// ---- where the camera looks

/** A part of the world with the shape of the picture: middle and width. */
interface View { x: number; y: number; w: number }
const whole = (w: World): View => ({ x: w.W / 2, y: w.H / 2, w: Math.min(w.W, (w.H * WIDE) / HIGH) });
/** Never beyond the edge of the world. */
function inside(w: World, v: View): View {
  const wide = Math.min(v.w, whole(w).w), high = (wide * HIGH) / WIDE;
  return { w: wide, x: Math.max(wide / 2, Math.min(w.W - wide / 2, v.x)), y: Math.max(high / 2, Math.min(w.H - high / 2, v.y)) };
}
/** Middle and height of whoever the picture is about. */
function subject(w: World, on: Scene["on"]) {
  const thing = typeof on === "number" ? w.props.find((o) => o.id === on) : undefined;
  if (thing) return { x: thing.x, y: thing.y - thing.h / 2, high: thing.h, wide: thing.w };
  const h = w.hero;
  if (h && w.mode === "live" && !w.away) return { x: h.x, y: h.y - (h.h * h.k) / 2, high: h.h * h.k, wide: h.w * h.k };
  return null;
}
function look(w: World, s: Scene, u: number): View {
  const all = whole(w), who = subject(w, s.on);
  if (!who) return all;
  const near = Math.max(all.w * 0.42, (who.high * 1.75 * WIDE) / HIGH, who.wide * 1.7);
  const e = ease(u), shot = s.shot ?? "wide", wide = shot === "close" ? near : shot === "push_in" ? all.w + (near - all.w) * e : shot === "pull_out" ? near + (all.w - near) * e : all.w;
  return { x: who.x, y: who.y, w: wide };
}

// ---- one picture

function grain(g: Pen, strength: number, n: number) {
  const random = seeded(n * 31 + 5);
  g.fillStyle = "#ffffff";
  for (let i = 0; i < 260 * strength * 10; i++) {
    g.globalAlpha = random() * 0.35;
    g.fillStyle = random() < 0.5 ? "#ffffff" : "#000000";
    g.fillRect(random() * WIDE, random() * HIGH, 1.5 + random() * 3, 1.5 + random() * 3);
  }
  // Now and then a scratch.
  if (strength > 0.08 && random() < 0.3) {
    g.globalAlpha = 0.25;
    g.fillStyle = "#ffffff";
    g.fillRect(random() * WIDE, 0, 1.5, HIGH);
  }
  g.globalAlpha = 1;
}

/** Everything between the world and the words. */
function finish(g: Pen, s: Style, n: number) {
  for (const [how, colour, strength] of s.grade) {
    g.globalCompositeOperation = how;
    g.globalAlpha = strength;
    g.fillStyle = colour;
    g.fillRect(0, 0, WIDE, HIGH);
  }
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
  if (s.vignette) {
    const dark = g.createRadialGradient(WIDE / 2, HIGH / 2, HIGH * 0.45, WIDE / 2, HIGH / 2, WIDE * 0.62);
    dark.addColorStop(0, "rgba(0,0,0,0)");
    dark.addColorStop(1, `rgba(0,0,0,${s.vignette})`);
    g.fillStyle = dark;
    g.fillRect(0, 0, WIDE, HIGH);
  }
  if (s.grain) grain(g, s.grain, n);
  if (s.words === "cards") {
    // The lamp of an old projector.
    g.fillStyle = `rgba(0,0,0,${seeded(n * 7 + 1)() * 0.12})`;
    g.fillRect(0, 0, WIDE, HIGH);
  }
  if (s.bars) {
    g.fillStyle = "#000";
    g.fillRect(0, 0, WIDE, s.bars);
    g.fillRect(0, HIGH - s.bars, WIDE, s.bars);
  }
}

function paintWorld(g: Pen, m: Moment, v: View) {
  const k = WIDE / v.w, { w } = m;
  g.save();
  g.scale(k, k);
  g.translate(-(v.x - v.w / 2), -(v.y - (v.w * HIGH) / WIDE / 2));
  drawWorld(g, w);
  if (m.loop && m.loop.length > 1) drawStrokes(g, w, [seenStroke(w, { c: 0, p: m.loop })], 4);
  if (m.pencil) drawPencil(g, w, seenStroke(w, { c: 0, p: [m.pencil.at] }).p[0], m.pencil.c);
  g.restore();
  g.globalAlpha = 1;
}

/** Words on the picture, so that they can be read on anything. */
function outlined(g: Pen, text: string, x: number, y: number, ink: string, edge = "rgba(0,0,0,.82)", wide = 12) {
  g.lineJoin = "round";
  g.strokeStyle = edge;
  g.lineWidth = wide;
  g.strokeText(text, x, y);
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

/** The narrator's line, t seconds after it began. */
function narrate(g: Pen, s: Style, line: string, t: number, long: number, quoted = false) {
  const text = quoted ? `“${line}”` : line, alpha = Math.min(1, t * 5, (long - t) * 5), low = HIGH - Math.max(s.bars + 34, 84);
  g.save();
  g.globalAlpha = Math.max(0, alpha);
  g.textAlign = "center";
  if (s.words === "typed") {
    g.globalAlpha = 1;
    g.font = fontOf(s, 52);
    const full = wrap(g, text, 1400), wide = Math.max(...full.map((l) => g.measureText(l).width)), left = 130;
    let letters = Math.floor(t * 34);
    const top = low - (full.length - 1) * 62;
    g.fillStyle = "rgba(8,9,12,.78)";
    g.fillRect(left - 34, top - 62, wide + 68, full.length * 62 + 34);
    g.fillStyle = s.accent;
    g.fillRect(left - 34, top - 62, 8, full.length * 62 + 34);
    g.fillStyle = s.ink;
    g.textAlign = "left";
    full.forEach((l, i) => { g.fillText(l.slice(0, Math.max(0, letters)), left, top + i * 62); letters -= l.length; });
  } else if (s.words === "headline") {
    g.font = fontOf(s, 66);
    const lines = wrap(g, text.toUpperCase(), 1500), slide = (1 - ease(t * 4)) * -WIDE, high = lines.length * 74 + 36, top = HIGH - 96 - high;
    g.globalAlpha = 1;
    g.translate(slide, 0);
    g.fillStyle = s.accent;
    g.fillRect(0, top - 14, WIDE * 0.94, high + 28);
    g.fillStyle = s.paper;
    g.fillRect(0, top, WIDE * 0.92, high);
    g.textAlign = "left";
    g.fillStyle = s.ink;
    lines.forEach((l, i) => g.fillText(l, 110, top + 76 + i * 74));
  } else if (s.words === "label") {
    g.font = fontOf(s, 50);
    const lines = wrap(g, text, 1280), wide = Math.max(...lines.map((l) => g.measureText(l).width)) + 90, high = lines.length * 60 + 44, top = HIGH - 74 - high;
    g.fillStyle = s.paper;
    g.fillRect(WIDE / 2 - wide / 2, top, wide, high);
    g.strokeStyle = s.ink;
    g.lineWidth = 4;
    g.strokeRect(WIDE / 2 - wide / 2 + 9, top + 9, wide - 18, high - 18);
    g.fillStyle = s.ink;
    lines.forEach((l, i) => g.fillText(l, WIDE / 2, top + 68 + i * 60));
  } else {
    g.font = fontOf(s, 60);
    const lines = wrap(g, text, 1460);
    lines.forEach((l, i) => outlined(g, l, WIDE / 2, low - (lines.length - 1 - i) * 68, s.ink));
  }
  g.restore();
}

/** Words that are the whole picture. */
function card(g: Pen, s: Style, big: string, small: string, t: number, n: number, size = 104) {
  g.fillStyle = s.paper;
  g.fillRect(0, 0, WIDE, HIGH);
  g.textAlign = "center";
  g.globalAlpha = Math.min(1, t * 2.5);
  g.font = fontOf(s, size);
  const lines = wrap(g, s.words === "headline" ? big.toUpperCase() : big, 1500), step = size * s.size * 1.12;
  const high = lines.length * step + (small ? 90 : 0), top = HIGH / 2 - high / 2 + step * 0.78;
  g.fillStyle = s.ink;
  lines.forEach((l, i) => g.fillText(l, WIDE / 2, top + i * step));
  if (small) {
    g.globalAlpha = Math.max(0, Math.min(1, (t - 0.7) * 2.5));
    g.fillStyle = s.accent;
    g.font = fontOf(s, 48);
    wrap(g, small, 1400).forEach((l, i) => g.fillText(l, WIDE / 2, top + lines.length * step + 12 + i * 56));
  }
  g.globalAlpha = 1;
  if (s.words === "cards" || s.words === "label") {
    g.strokeStyle = s.ink;
    for (const [d, w] of [[44, 6], [62, 2]]) {
      g.lineWidth = w;
      g.strokeRect(d, d, WIDE - 2 * d, HIGH - 2 * d);
    }
  }
  if (s.grain) grain(g, s.grain, n);
}

/** "Deleted scene", hit onto the picture. */
function stamp(g: Pen, s: Style, words: string, t: number) {
  if (t < 0.5) return;
  const k = 1 + Math.max(0, 1 - (t - 0.5) * 9) * 1.5;
  g.save();
  g.translate(WIDE - 390, s.bars + 170);
  g.rotate(0.1);
  g.scale(k, k);
  g.font = fontOf(s, 66);
  g.textAlign = "center";
  const half = g.measureText(words).width / 2 + 34;
  g.fillStyle = "rgba(255,250,240,.9)";
  g.fillRect(-half, -62, half * 2, 92);
  g.strokeStyle = g.fillStyle = "#c02418";
  g.lineWidth = 8;
  g.strokeRect(-half, -62, half * 2, 92);
  g.fillText(words, 0, 8);
  g.restore();
}

function edges(g: Pen, s: Style, n: number, of: number) {
  const long = s.between === "fade" ? 14 : 9, u = Math.min(1, (n + 1) / long, (of - n) / long);
  if (u >= 1 || s.between === "cut") return;
  g.fillStyle = "#000";
  if (s.between === "fade") {
    g.globalAlpha = 1 - u;
    g.fillRect(0, 0, WIDE, HIGH);
    g.globalAlpha = 1;
  } else if (s.between === "iris") {
    g.beginPath();
    g.rect(0, 0, WIDE, HIGH);
    g.arc(WIDE / 2, HIGH / 2, ease(u) * WIDE * 0.58, 0, 6.2832, true);
    g.fill("evenodd");
  } else {
    const p = n < of / 2 ? u : 2 - u; // slides in from the left and leaves to the right
    g.fillStyle = s.accent;
    g.beginPath();
    for (const [x, y] of [[p - 1, 0], [p, 0], [p - 0.12, 1], [p - 1.12, 1]]) g.lineTo(x * WIDE * 1.12 + (p > 1 ? WIDE * 0.12 : 0), y * HIGH);
    if (u < 1 && n < of / 2) { g.rect(p * WIDE * 1.12, 0, WIDE * 2, HIGH); }
    g.fill();
  }
}

// ---- scenes

/** The part of the log that a scene shows, and from which step on. */
function footage(s: Scene, entries: Entry[], sandbox: Sandbox | null, seconds: number): Generator<Moment, void> {
  const find = (type: string, id?: string) => entries.find((e) => e.kind === "event" && e.event.type === type && (id === undefined || (e.event as { id?: string }).id === id));
  if (s.kind === "deleted") {
    const e = find("proposal_offered", s.idea)!;
    // It stays a ghost: nobody answers.
    return tell(path(entries, ending(entries, e.n)), sandbox, { from: e.tick + 12, until: e.n, endless: true }) as Generator<Moment, void>;
  }
  const n = s.at!, e = entries.find((e) => e.n === n)!, way = path(entries, ending(entries, n)), before = s.before ?? 1;
  const born = way.find((e) => e.kind === "event" && e.event.type === "character_born")?.tick ?? 0;
  return tell(way, sandbox, { from: Math.max(born + 60, e.tick - before * 60), most: Math.max(30, Math.round(seconds * FPS * 0.4)), endless: true, ...(s.kind === "interview" && { until: n }) }) as Generator<Moment, void>;
}

function* drawing(s: Scene, entries: Entry[], sandbox: Sandbox | null, frames: number): Generator<Moment, void> {
  const born = entries.find((e) => e.kind === "event" && e.event.type === "character_born")!;
  const go = entries.findLast((e) => e.n < born.n && e.kind === "input" && e.input.type === "go")!;
  const fresh = entries.findLast((e) => e.n < born.n && e.kind === "input" && e.input.type === "fresh")?.tick ?? 0;
  const reel = () => tell(path(entries, ending(entries, born.n)), sandbox, { from: fresh, endless: true }) as Generator<Moment, void>;
  let long = 0;
  for (const m of reel()) if (m.n > go.n) break; else long++;
  // The drawing fills the scene, but for the moment in which it gets up.
  const step = Math.max(1, long / Math.max(30, frames - 75));
  let owed = 0;
  for (const m of reel()) {
    if (m.n > go.n) { yield m; continue; }
    if (++owed < step) continue;
    owed -= step;
    yield m;
  }
}

/** Pictures of one scene. Taking one from the row is cheap; only painting costs. */
export function* shootScene(film: Film, scene: Scene, entries: Entry[], sandbox: Sandbox | null, number = 0): Generator<Paint, void> {
  const s = STYLES[film.look], { picture, whole: all } = lengthOf(scene, film.look), total = Math.round(all * FPS), frames = Math.round(picture * FPS), base = number * 5000;
  let n = 0;
  const cut = (paint: Paint): Paint => { const at = n++; return (g) => { paint(g); edges(g, s, at, total); }; };
  if (scene.kind === "title" || scene.kind === "card") {
    for (let i = 0; i < total; i++) yield cut((g) => card(g, s, scene.text!, scene.sub ?? "", i / FPS, base + i, scene.kind === "title" ? 150 : 92));
    return;
  }
  const between = onCards(film.look) && scene.kind !== "interview";
  // When each line is on the picture.
  const spare = between ? 0 : Math.max(0, picture - 0.4 - scene.lines.reduce((t, l) => t + reading(l), 0)) / Math.max(1, scene.lines.length);
  let t0 = 0.3;
  const spoken = scene.lines.map((line) => { const long = reading(line) + Math.min(1.6, spare), one = { line, from: t0, long }; t0 += reading(line) + spare; return one; });
  const reel = scene.kind === "drawing" ? drawing(scene, entries, sandbox, frames) : footage(scene, entries, sandbox, picture);
  const back = scene.kind === "undone" ? 34 : 0, kept: { m: HTMLCanvasElement | OffscreenCanvas }[] = [];
  let view: View | null = null, held: Moment | null = null, box: View | null = null;
  try {
    const parts = between && scene.lines.length ? scene.lines.length : 1;
    for (let i = 0; i < frames - back; i++) {
      if (between && i % Math.ceil((frames - back) / parts) === 0) {
        const line = scene.lines[Math.floor(i / Math.ceil((frames - back) / parts))];
        if (line) for (let k = 0; k < Math.round(reading(line) * FPS); k++) yield cut((g) => card(g, s, line, "", k / FPS, base + 2000 + k, 84));
      }
      const u = i / Math.max(1, frames - back), t = i / FPS;
      let m: Moment | void = scene.kind === "interview" && held ? held : reel.next().value;
      if (!m) break;
      const { w } = m;
      if (scene.kind === "interview") {
        if (!held) {
          // Nobody walks about or stands in front of them, and nobody else talks.
          const alone = typeof scene.on === "number" ? w.props.filter((o) => o.id === scene.on) : [];
          const room: World = Object.assign(Object.create(w), { wishes: [], beat: null, offer: null, ...(alone.length && { props: alone, hero: null }) });
          held = m = { ...m, w: room };
        }
        m.w.T += 1 / FPS; // the lines go on trembling
        const now = spoken.find((l) => t >= l.from && t < l.from + l.long * 0.8), who = typeof scene.on === "number" ? w.props.find((o) => o.id === scene.on) : w.hero;
        if (who) who.sq = now ? Math.sin(t * 19) * 0.035 + Math.sin(t * 7.3) * 0.02 : 0;
      }
      let want: View;
      if (scene.kind === "drawing" && w.mode === "draw") {
        if (!box) {
          // Around the whole drawing, before any of it is there.
          const P: Point[] = entries.flatMap((e) => (e.kind === "input" && e.author === "human" && e.tick <= (entries.find((e) => e.kind === "event" && e.event.type === "character_born")!).tick ? (e.input.type === "down" ? [e.input.at] : e.input.type === "move" ? e.input.p : []) : []));
          const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          box = { x: (a + b) / 2, y: (c + d) / 2 + 20, w: Math.max((b - a) * 1.7, (((d - c) * 1.7 + 40) * WIDE) / HIGH) };
        }
        want = box;
      } else if (scene.kind === "interview") {
        const who = subject(w, scene.on), near = who ? Math.max(whole(w).w * 0.36, (who.high * 1.7 * WIDE) / HIGH, who.wide * 2) : whole(w).w;
        want = who ? { x: who.x - near * 0.1, y: who.y + near * 0.06, w: near * (1 - s.drift * 0.5 * u) } : whole(w);
      } else {
        want = look(w, scene, u);
        want = { ...want, w: want.w * (1 - s.drift * u) };
      }
      want = inside(w, want);
      // The camera follows a little late. After a page has turned it must not be late at all.
      const soft = 0.12;
      view = !view ? want : { x: view.x + (want.x - view.x) * soft, y: view.y + (want.y - view.y) * soft, w: view.w + (want.w - view.w) * soft };
      const v = inside(w, view), at = base + i;
      const paint = (g: Pen) => {
        paintWorld(g, m, v);
        finish(g, s, at);
      };
      if (scene.kind === "undone" && i % 3 === 0) {
        // Small pictures, to run them backwards when it is taken back.
        const shot = new OffscreenCanvas(WIDE / 4, HIGH / 4), g = shot.getContext("2d") as unknown as Pen;
        g.scale(0.25, 0.25);
        paint(g);
        kept.push({ m: shot });
      }
      yield cut((g) => {
        paint(g);
        if (scene.kind === "deleted") stamp(g, s, "DELETED SCENE", t);
        if (scene.kind === "undone") stamp(g, s, "NEVER HAPPENED", t);
        if (scene.kind === "interview") {
          const edge = s.words === "label" ? s.paper : undefined, a = ease((t - 0.2) * 3), y = s.bars + 96;
          g.save();
          g.globalAlpha = a;
          g.textAlign = "left";
          g.font = fontOf(s, 62);
          outlined(g, scene.text!, 120, y + 20, s.ink, edge);
          g.font = fontOf(s, 42);
          if (scene.sub) outlined(g, scene.sub, 120, y + 74, s.accent, edge, 10);
          g.restore();
        }
        if (between) return;
        const now = spoken.find((l) => t >= l.from && t < l.from + l.long);
        if (now) narrate(g, s, now.line, t - now.from, now.long, scene.kind === "interview");
      });
    }
    for (let i = 0; i < back; i++) {
      const shot = kept[Math.max(0, Math.floor((1 - (i + 1) / back) * (kept.length - 1)))];
      yield cut((g) => {
        if (shot) g.drawImage(shot.m, 0, 0, WIDE, HIGH);
        // Tape that runs backwards.
        for (let k = 0; k < 5; k++) {
          const random = seeded(base + i * 11 + k);
          g.fillStyle = `rgba(255,255,255,${0.1 + random() * 0.25})`;
          g.fillRect(0, random() * HIGH, WIDE, 3 + random() * 16);
        }
        stamp(g, s, "NEVER HAPPENED", 9);
      });
    }
  } finally {
    reel.return();
  }
}

/** The names, and the drawing with which it began. */
function* credits(film: Film, entries: Entry[], sandbox: Sandbox | null): Generator<Paint, void> {
  const s = STYLES[film.look], total = CREDITS * FPS, born = entries.find((e) => e.kind === "event" && e.event.type === "character_born")!;
  const go = entries.findLast((e) => e.n < born.n && e.kind === "input" && e.input.type === "go")!;
  const reel = tell(entries.filter((e) => e.n < go.n && e.kind !== "rewind"), sandbox, { from: go.tick, endless: true }), one = reel.next().value;
  const w = one && "w" in one ? one.w : null, strokes = w?.strokes ?? [];
  const P = strokes.flatMap((q) => q.p), [a, b, c, d] = [Math.min(...P.map((p) => p[0])), Math.max(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[1]))];
  const k = Math.min(560 / (b - a), 560 / (d - c)), lines = [...film.credits.slice(0, 4), "Drawn by a person. Told by an agent.", "trippinator"];
  for (let i = 0; i < total; i++)
    yield (g) => {
      g.fillStyle = s.paper;
      g.fillRect(0, 0, WIDE, HIGH);
      if (w && P.length) {
        g.fillStyle = "#fffaf0";
        g.fillRect(180, 190, 700, 700);
        g.save();
        g.translate(530, 540);
        g.scale(k, k);
        g.translate(-(a + b) / 2, -(c + d) / 2);
        drawStrokes(g, w, strokes, 6);
        g.restore();
      }
      g.textAlign = "left";
      lines.forEach((l, j) => {
        g.globalAlpha = Math.max(0, Math.min(1, (i / FPS - 0.3 - j * 0.35) * 3));
        g.font = fontOf(s, j < lines.length - 2 ? 50 : 44);
        g.fillStyle = j < lines.length - 2 ? s.ink : s.accent;
        const rows = wrap(g, l, 860);
        rows.forEach((r, q) => g.fillText(r, 980, 270 + j * 118 + q * 50));
      });
      g.globalAlpha = 1;
      if (s.grain) grain(g, s.grain, 90000 + i);
      edges(g, s, i, total);
    };
  reel.return();
}

export function* shootFilm(film: Film, entries: Entry[], sandbox: Sandbox | null): Generator<Paint, void> {
  for (const [i, scene] of playing(film).entries()) yield* shootScene(film, scene, entries, sandbox, i);
  yield* credits(film, entries, sandbox);
}

/** What the sound has to know. */
export function cues(film: Film): Cue[] {
  let t = 0;
  const out = playing(film).flatMap((s): Cue[] => {
    const { whole } = lengthOf(s, film.look), at = t;
    t += Math.round(whole * FPS) / FPS;
    return [
      { at, what: "scene", long: whole },
      ...(s.kind === "drawing" ? [{ at: at + (onCards(film.look) ? whole - lengthOf(s, film.look).picture : 0.2), what: "draw" as const, long: lengthOf(s, film.look).picture - 2.6 }] : []),
      ...(s.kind === "deleted" || s.kind === "undone" ? [{ at: at + 0.5 + (onCards(film.look) ? reading(s.lines[0] ?? "") * (s.lines.length ? 1 : 0) : 0), what: "stamp" as const, long: 0.3 }] : []),
      ...(s.kind === "undone" ? [{ at: at + whole - 34 / FPS, what: "rewind" as const, long: 34 / FPS }] : []),
    ];
  });
  return [...out, { at: t, what: "scene", long: CREDITS }];
}

/** One picture from the middle of every scene, for the author. */
export function sheet(g: Pen, film: Film, entries: Entry[], sandbox: Sandbox | null, across: number, wide: number) {
  const high = (wide * HIGH) / WIDE;
  playing(film).forEach((scene, i) => {
    const row = shootScene(film, scene, entries, sandbox, i), n = Math.round(lengthOf(scene, film.look).whole * FPS * (scene.kind === "drawing" ? 0.62 : 0.55));
    let paint: Paint | void = undefined;
    for (let k = 0; k <= n; k++) paint = row.next().value ?? paint;
    g.save();
    g.translate((i % across) * wide, Math.floor(i / across) * high);
    g.scale(wide / WIDE, wide / WIDE);
    g.beginPath();
    g.rect(0, 0, WIDE, HIGH);
    g.clip();
    paint?.(g);
    g.restore();
    row.return();
    g.font = "bold 22px sans-serif";
    g.textAlign = "left";
    outlined(g, String(i + 1), (i % across) * wide + 10, Math.floor(i / across) * high + 26, "#fff", "#000", 5);
  });
}
