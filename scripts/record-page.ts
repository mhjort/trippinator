// Runs in Chrome: plays a log again and paints every frame of the video. record.ts bundles it and collects the frames.
import type { Point } from "../src/engine/geometry.ts";
import { COLOURS, drawStrokes, drawWorld, palette } from "../src/engine/render.ts";
import { type Entry, path, replay, type Session } from "../src/engine/session.ts";
import { fontOf } from "../src/engine/styles.ts";
import type { World } from "../src/engine/world.ts";
import { createSandbox } from "../src/sandbox/index.ts";

const FPS = 30, WIDE = 1920;
interface Page { frame: (jpeg: string) => Promise<void> }

async function record(entries: Entry[], limit: number) {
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
    wrap(title, W * 0.8).forEach((line, i) => g.fillText(line, W / 2, 58 + i * size * 1.08));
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
  /** The pencil that the person draws with. */
  function pencil(w: World, [x, y]: Point, c: number) {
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
      if (at) pencil(w, at, c);
    });

  let session: Session = replay([start], () => {}, sandbox).session, owed = 0, last: Point = [W * 0.6, H * 0.8], down = 0, drew = -1e9;
  const known = new Set(["down", "move", "up"]);
  const glide = async (to: Point, frames: number, c: number) => {
    const from = last;
    for (let i = 1; i <= frames; i++) {
      const u = i / frames, v = u * u * (3 - 2 * u);
      await show(session.world, [from[0] + (to[0] - from[0]) * v, from[1] + (to[1] - from[1]) * v], c);
    }
    last = to;
  };
  // The person draws the first lines at rest; a story has a slow beginning.
  for (let i = 0; i < 24; i++) await show(session.world);
  for (const e of entries.slice(1)) {
    if (made > limit) break;
    if (e.kind === "rewind") {
      // Backwards through what is taken back, or forwards through what comes again.
      const past = small.filter((s) => s.n > e.to), step = Math.max(1, past.length / 26);
      for (let i = past.length - 1; i >= 0; i -= step) await shoot(() => g.drawImage(past[Math.floor(i)].shot, 0, 0, W, H));
      small.splice(0, small.length, ...small.filter((s) => s.n <= e.to));
      session = replay(path(entries, e.to), () => {}, sandbox).session;
      continue;
    }
    for (; session.tick < e.tick; ) {
      session.step();
      owed += FPS / 60;
      if (owed < 1) continue;
      owed--;
      // Between two lines the pencil stays where it is.
      await (session.tick - drew < 40 ? show(session.world, last, down) : show(session.world));
      if (made % 6 === 0) {
        const shot = new OffscreenCanvas(WIDE / 2, canvas.height / 2);
        shot.getContext("2d")!.drawImage(canvas, 0, 0, shot.width, shot.height);
        small.push({ n: e.n, shot });
        if (small.length > 500) small.shift();
      }
    }
    if (e.kind !== "input") continue;
    const { input } = e, w = session.world;
    if (e.author !== "human") session.input(input, e.author);
    else if (input.type === "down") {
      down = input.c;
      await glide(input.at, Math.max(3, Math.min(12, Math.round(Math.hypot(input.at[0] - last[0], input.at[1] - last[1]) / 45))), down);
      session.input(input, "human");
    } else if (input.type === "move") {
      // In the log a whole line may be one step. Here it takes as long as a quick hand.
      let far = 0, some: Point[] = [];
      for (const p of input.p) {
        far += Math.hypot(p[0] - last[0], p[1] - last[1]);
        some.push(p);
        last = p;
        if (far < 34) continue;
        session.input({ type: "move", p: some }, "human");
        await show(w, last, down);
        [far, some] = [0, []];
      }
      if (some.length) session.input({ type: "move", p: some }, "human");
      await show(w, last, down);
    } else if (input.type === "fill") {
      await glide(input.at, 8, input.c);
      session.input(input, "human");
      for (let i = 0; i < 5; i++) await show(w, last, input.c);
    } else if (input.type === "peek") {
      const loop = input.p;
      for (let i = 2; i <= loop.length; i += 2) await show(w, undefined, 0, () => drawStrokes(g, w, [{ c: 0, p: loop.slice(0, i) }], 4));
      session.input(input, "human");
    } else if (input.type === "talk") {
      for (let i = 0; i <= input.text.length; i++) {
        typing = input.text.slice(0, i);
        await show(w);
      }
      for (let i = 0; i < 9; i++) await show(w);
      typing = null;
      sentAt = made;
      session.input(input, "human");
    } else session.input(input, "human");
    if (known.has(input.type) && e.author === "human") drew = session.tick;
    else if (e.author === "human" && input.type !== "fill") drew = -1e9;
    if (!known.has(input.type) && input.type !== "fill" && input.type !== "done") last = [W * 0.6, H * 0.8];
  }
  // The end: the name of the book.
  const w = session.world, name = w.name ? `The book of ${w.name}` : "The end";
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
