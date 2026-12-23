// Still pictures and a few facts, so that an agent can see what the person drew.
import { mod, type Stroke } from "./geometry.ts";
import { lensSeen } from "./gate.ts";
import { stage } from "./pace.ts";
import { drawPage, drawStrokes, drawWorld, palette, type Pen } from "./render.ts";
import type { Part } from "./rig.ts";
import { frame, LOOP, PEN, type World, ZONE } from "./world.ts";

export const VIEWS = ["character", "object", "scene", "rig", "closer"] as const;
export type View = (typeof VIEWS)[number];

const PART_COLOURS: Record<Part, string> = { body: "#1b1916", leg: "#1769e0", arm: "#d6213a", hair: "#1c7a3a" };
const LANDS = ["flower fields", "forest", "purple mountains", "pink village"];

/** What each stroke is taken for. */
const parts = (w: World) =>
  w.figure().map(({ s, n }) => ({ s, n, part: (w.hero?.ss.find((h) => h.n === n)?.seg[0]?.kind ?? "body") as Part }));

export function summary(w: World) {
  const h = w.hero, land = LANDS[Math.floor(mod(w.pan + ZONE / 2, LOOP) / ZONE) % 4];
  return {
    mode: w.mode,
    character: h && {
      name: w.name || null,
      doing: w.beat ? `${w.beat.how}${w.beat.thing ? ` with thing ${w.beat.thing.id}` : ""}` : h.act,
      ...(w.riding && { rides: `on thing ${w.riding.thing.id}` }),
      ...(w.carried && { carries: `thing ${w.carried.thing.id}` }),
      moves_as: w.physics ? "ball" : (w.form ?? (h.legs ? "biped" : "hopper")),
      strokes: parts(w).map(({ s, n, part }) => `${n}:${s.u ? "colour" : part}`).join(" "),
    },
    goal: w.goal,
    problem: w.problem && !w.problem.solved ? w.problem.text : null,
    things: w.props.slice(-8).map((o) => `${o.id}: ${o === w.problem?.prop && !w.problem.solved ? "the problem" : `by ${o.by ?? "an idea"}`}, ${Math.round(o.w)}x${Math.round(o.h)}${o.body ? `, moves as ${o.body.form}` : ""}${w.roams ? `, ${(o.z ?? 0) < -280 ? "far back" : (o.z ?? 0) > -110 ? "near" : "further back"}` : ""}`),
    switched_on: [...w.on],
    on_offer: w.offer?.pitch(w) ?? null,
    page: `${w.at + 1} of ${w.pages.length}`,
    place: w.scene ? (w.scene.backdrop.length ? `a drawn page, ${w.scene.mood}` : "an empty page") : land,
    dark: w.dark,
    style: w.style,
    physics: w.physics,
    popped_up: w.deep,
    ...(w.paced && { room: stage(w).room, crowded: w.crowded }),
  };
}

export const pictureSize = (w: World, view: View): [number, number] =>
  view === "scene" ? [800, Math.round((800 * w.H) / w.W)] : [560, 560];

export function drawPicture(g: Pen, world: World, view: View) {
  // The person's lines are shown as they were drawn, whatever the style.
  const w = view === "scene" || view === "closer" ? world : world.inStyle("scribble"), [W, H] = pictureSize(w, view);
  if (view === "scene") {
    g.scale(W / w.W, W / w.W);
    return drawWorld(g, w);
  }
  if (view === "closer") {
    // What is under the magnifying glass, with a little around it.
    const [x, y] = w.lens ? lensSeen(w, w.lens) : [w.W / 2, w.H / 2], k = W / ((w.lens?.r ?? w.H / 3) * 3);
    g.scale(k, k);
    g.translate(W / 2 / k - x, W / 2 / k - y);
    return drawPage(g, w);
  }
  g.lineCap = g.lineJoin = "round";
  g.fillStyle = view === "rig" ? "#ffffff" : palette(w).paper;
  g.fillRect(0, 0, W, H);
  const strokes: Stroke[] = view === "object" ? (w.drawn.at(-1)?.ss ?? []) : w.strokes;
  if (!strokes.length) return;
  const { k, toPicture } = frame(strokes, W);
  const all = view === "object" ? strokes : w.figure().map((f) => f.s);
  if (view !== "rig") return drawStrokes(g, w, all, PEN * Math.min(k, 1.5), 0, (s) => s.p.map(toPicture));

  // Every stroke in the colour of its part, with its number.
  const figure = parts(w);
  for (const { s, part } of figure) {
    g.strokeStyle = PART_COLOURS[part];
    g.lineWidth = s.u ? 1.5 : 5;
    g.beginPath();
    s.p.map(toPicture).forEach((q) => g.lineTo(q[0], q[1]));
    g.stroke();
  }
  g.font = "bold 20px sans-serif";
  g.textAlign = "center";
  for (const { s, n, part } of figure) {
    const [x, y] = toPicture(s.p[Math.floor(s.p.length * 0.6)]);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(x, y, 14, 0, 7);
    g.fill();
    g.fillStyle = PART_COLOURS[part];
    g.fillText(String(n), x, y + 7);
  }
}
