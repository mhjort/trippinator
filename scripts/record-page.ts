// Runs in Chrome: plays a log again and paints every frame of the video. record.ts bundles it and collects the frames.
import type { Point } from "../src/engine/geometry.ts";
import { drawPencil, drawStrokes, drawWorld, palette, seenStroke, setBodies } from "../src/engine/render.ts";
import { type Entry, replay } from "../src/engine/session.ts";
import { createBodies } from "../src/stage/stage.ts";
import { fontOf } from "../src/engine/styles.ts";
import type { World } from "../src/engine/world.ts";
import { tell } from "../src/film/telling.ts";
import { createSandbox } from "../src/sandbox/index.ts";

const FPS = 30, WIDE = 1920;
interface Page { frame: (jpeg: string) => Promise<void> }

async function record(entries: Entry[], limit: number) {
  setBodies(createBodies());
  const sandbox = await createSandbox(), start = entries[0];
  if (start.kind !== "start") throw new Error("not the beginning of a log");
  const first = entries.find((e) => e.kind === "input" && e.input.type === "resize");
  const { W, H } = first?.kind === "input" && first.input.type === "resize" ? first.input : start.options, k = WIDE / W;
  const canvas = new OffscreenCanvas(WIDE, Math.round((H * k) / 2) * 2), g = canvas.getContext("2d", { alpha: false }) as unknown as CanvasRenderingContext2D;
  let made = 0, waiting: Promise<void>[] = [], batch = "";
  /** What a person has typed so far, or has just sent. */
  let typing: string | null = null, sentAt = -1e9;
  const small: { n: number; shot: OffscreenCanvas }[] = [];

  const wrap = (text: string, most: number) => {
    const lines = [""];
    for (const word of text.split(/\s+/)) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (g.measureText(next).width > most && lines.at(-1)) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    // Two even lines look better than one and a word.
    if (lines.length === 2) {
      const words = text.split(/\s+/);
      let best = lines, gap = 1e9;
      for (let i = 1; i < words.length; i++) {
        const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")], [a, b] = two.map((t) => g.measureText(t).width);
        if (a <= most && b <= most && Math.abs(a - b) < gap) [best, gap] = [two, Math.abs(a - b)];
      }
      return best;
    }
    return lines;
  };
  const rounded = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

  function captions(w: World, n: number) {
    const { ink } = palette(w), { title, agent } = w.caption;
    g.textAlign = "center";
    g.fillStyle = ink;
    const size = agent ? 42 : 48;
    g.font = fontOf(w.style, size);
    g.strokeStyle = palette(w).paper;
    g.lineWidth = 11;
    g.lineJoin = "round";
    const over = wrap(title, W * 0.8);
    // Paper around the letters, so that they can be read in front of anything.
    if (w.scene) over.forEach((line, i) => g.strokeText(line, W / 2, 58 + i * size * 1.08));
    over.forEach((line, i) => g.fillText(line, W / 2, 58 + i * size * 1.08));
    if (w.tip && !w.tip.settled) {
      const { text, yes, no, at } = w.tip;
      g.font = fontOf("scribble", 20);
      const lines = wrap(text, 210), wide = 238, high = lines.length * 23 + 58, [x, y] = [at[0] - wide / 2, at[1] - high / 2];
      g.fillStyle = w.dark ? "#101a42" : "#fffaf0";
      rounded(x, y, wide, high, 16);
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 2.5;
      g.setLineDash([7, 5]);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = w.dark ? "#fff2cf" : "#1b1916";
      lines.forEach((l, i) => g.fillText(l, at[0], y + 27 + i * 23));
      for (const [i, t] of [yes, no].entries()) {
        const bx = at[0] - 70 + i * 82;
        rounded(bx, y + high - 42, i ? 48 : 72, 32, 12);
        g.fillStyle = w.dark ? "#fff2cf" : "#1b1916";
        i ? g.stroke() : g.fill();
        g.fillStyle = i === (w.dark ? 1 : 0) ? "#fffaf0" : "#1b1916";
        g.fillText(t, bx + (i ? 24 : 36), y + high - 20);
      }
    }
    // Only while somebody writes. Otherwise nothing is in front of the picture.
    const age = n - sentAt;
    if (typing !== null || age < 8) {
      g.globalAlpha = typing !== null ? 1 : 1 - age / 8;
      g.font = fontOf("scribble", 26);
      const text = typing ?? "", wide = 640;
      g.fillStyle = w.dark ? "#101a42" : "#fffaf0";
      rounded(W / 2 - wide / 2, H - 66, wide, 48, 18);
      g.fill();
      g.strokeStyle = w.dark ? "#fff2cf" : "#1b1916";
      g.lineWidth = 2.5;
      g.stroke();
      g.fillStyle = g.strokeStyle;
      g.textAlign = "left";
      g.fillText(text + (n % 16 < 9 ? "|" : ""), W / 2 - wide / 2 + 18, H - 33);
      g.globalAlpha = 1;
    }
  }
  async function shoot(paint: () => void, fade = 0) {
    g.setTransform(k, 0, 0, k, 0, 0);
    g.globalAlpha = 1;
    paint();
    if (fade) {
      g.globalAlpha = fade;
      g.fillStyle = "#ffd02e";
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
    made++;
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.93 })).arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    batch = btoa(text);
    waiting.push((window as unknown as Page).frame(batch));
    if (waiting.length > 8) await waiting.shift();
  }
  const show = (w: World, at?: Point, c = 0, extra?: () => void) =>
    shoot(() => {
      drawWorld(g, w);
      extra?.();
      captions(w, made);
      if (at) drawPencil(g, w, seenStroke(w, { c: 0, p: [at] }).p[0], c);
    });

  let w = replay([start], () => {}, sandbox).session.world;
  // The person draws the first lines at rest; a story has a slow beginning.
  for (let i = 0; i < 24; i++) await show(w);
  for (const m of tell(entries, sandbox)) {
    if (made > limit) break;
    if ("rewind" in m) {
      // Backwards through what is taken back, or forwards through what comes again.
      const past = small.filter((s) => s.n > m.rewind), step = Math.max(1, past.length / 26);
      for (let i = past.length - 1; i >= 0; i -= step) await shoot(() => g.drawImage(past[Math.floor(i)].shot, 0, 0, W, H));
      small.splice(0, small.length, ...small.filter((s) => s.n <= m.rewind));
      continue;
    }
    if (typing !== null && m.typing === null) sentAt = made;
    [w, typing] = [m.w, m.typing];
    await show(w, m.pencil?.at, m.pencil?.c, () => m.loop && drawStrokes(g, w, [seenStroke(w, { c: 0, p: m.loop })], 4));
    if (made % 6) continue;
    const shot = new OffscreenCanvas(WIDE / 2, canvas.height / 2);
    shot.getContext("2d")!.drawImage(canvas, 0, 0, shot.width, shot.height);
    small.push({ n: m.n, shot });
    if (small.length > 500) small.shift();
  }
  // The end: the name of the book.
  const name = w.name ? `The book of ${w.name}` : "The end";
  for (let i = 0; i < 20; i++) await shoot(() => { drawWorld(g, w); captions(w, made); }, (i + 1) / 20);
  for (let i = 0; i < 62; i++)
    await shoot(() => {
      g.fillStyle = "#ffd02e";
      g.fillRect(0, 0, W, H);
      g.globalAlpha = Math.min(1, i / 10);
      g.fillStyle = "#1b1916";
      g.textAlign = "center";
      g.font = fontOf(w.style, 64);
      g.fillText(name, W / 2, H * 0.47);
      g.font = fontOf("scribble", 26);
      g.fillText("drawn by a hand, played by an agent · trippinator", W / 2, H * 0.47 + 58);
    });
  await Promise.all(waiting);
  return { frames: made, seconds: made / FPS };
}
Object.assign(window, { record });
