import type { Point } from "../engine/geometry.ts";
import { drawPicture, pictureSize, summary, type View } from "../engine/picture.ts";
import { drawPage, drawStrokes, drawWorld } from "../engine/render.ts";
import { between } from "../engine/gate.ts";
import { LOOKS } from "../engine/styles.ts";
import { Session, STEP } from "../engine/session.ts";
import type { Sandbox } from "../engine/script.ts";
import type { Input, World } from "../engine/world.ts";
import { Link } from "./link.ts";
import { rumble, rustle } from "./sound.ts";

const media = (query: string) => matchMedia(`(prefers-${query})`);

async function toPng(size: [number, number], draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = new OffscreenCanvas(...size);
  draw(canvas.getContext("2d") as unknown as CanvasRenderingContext2D);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** What the person holds. */
export interface Tool {
  kind: "pen" | "brush" | "fill" | "eraser" | "lens";
  colour: number;
  size: number;
  smooth: boolean;
  mirror: boolean;
}

/** How long the world waits for one more stroke, and for one after a new colour or tool was picked, in ms. */
const REST = 1100, REST_AFTER_TOOL = 2500;

/** Runs the world on this page: clock, canvas, pen and connection. React only shows `view`. */
export class Trip {
  readonly session: Session;
  private link = new Link({ do: (input) => this.input(input, "agent"), look: (want) => ("view" in want ? this.picture(want.view) : this.paint(want.tapes, want.size)) });
  private listeners = new Set<() => void>();
  private view!: ReturnType<Trip["look"]>;
  private viewKey = "";
  private drawingNow = false;
  private restUntil = 0;

  constructor(sandbox: Sandbox) {
    const dark = media("color-scheme: dark");
    this.session = new Session(
      crypto.randomUUID(),
      {
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
        W: innerWidth, H: innerHeight, dark: dark.matches, calm: media("reduced-motion: reduce").matches,
        agent: Link.hasServer(),
      },
      (entry) => this.link.add(entry),
      sandbox,
    );
    this.session.world.onRumble = rumble;
    dark.addEventListener("change", () => this.input({ type: "theme", dark: dark.matches }, "canvas"));
    addEventListener("pagehide", () => {
      this.session.mark();
      this.link.send();
    });
    // The canvas cannot wait for a font when it needs one.
    for (const { font } of Object.values(LOOKS)) void document.fonts.load(`20px "${font[0]}"`);
    this.refresh();
  }

  input = (input: Input, author: "human" | "agent" | "canvas" = "human") => {
    this.session.input(input, author);
    this.refresh();
  };

  private async picture(view: View) {
    const w = this.session.world;
    const png = await toPng(pictureSize(w, view), (g) => drawPicture(g, w, view));
    return { png, summary: summary(w) };
  }

  /** Paints what the server rehearsed, side by side. */
  private async paint(tapes: [string, ...unknown[]][][], [W, H]: [number, number]) {
    const k = 480 / W;
    const png = await toPng([480 * tapes.length, Math.round(H * k)], (g) =>
      tapes.forEach((tape, i) => {
        g.save();
        g.translate(480 * i, 0);
        g.scale(k, k);
        g.beginPath();
        g.rect(0, 0, W, H);
        g.clip();
        for (const [name, ...args] of tape)
          if (name === "=") Object.assign(g, { [args[0] as string]: args[1] });
          else (g as unknown as Record<string, (...a: unknown[]) => void>)[name](...args);
        g.restore();
      }),
    );
    return { png, summary: null };
  }

  /** Every page as a picture with its story. */
  async book() {
    const w = this.session.world, width = 1200, height = Math.round((width * w.H) / w.W);
    return Promise.all(
      w.pages.map(async ({ lines }, n) => {
        const page: World = Object.assign(Object.create(w.seen(n)), { wishes: [], offer: null });
        const png = await toPng([width, height], (g) => {
          g.scale(width / w.W, width / w.W);
          drawPage(g, page);
        });
        return { picture: `data:image/png;base64,${png}`, lines: [...lines], font: LOOKS[page.style].font[0] };
      }),
    );
  }

  // ---- what React needs to know

  private look() {
    const w = this.session.world;
    return {
      mode: w.mode, caption: w.caption, tip: w.tip, dark: w.dark,
      drawing: !!w.current, empty: !w.strokes.length, canUndo: w.canUndo, canRedo: w.canRedo,
      page: w.at, pages: w.pages.length, turning: w.turn ? (between(w.pages, w.turn.from, w.at)?.link.way ?? "turn") : null, name: w.name, font: LOOKS[w.style].font,
    };
  }
  private refresh() {
    const view = this.look(), key = JSON.stringify(view);
    if (key === this.viewKey) return;
    if (view.turning && !this.view?.turning) rustle(view.turning !== "turn");
    this.view = view;
    this.viewKey = key;
    for (const f of this.listeners) f();
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  snapshot = () => this.view;

  // ---- the canvas

  /** They are choosing a colour or a tool for the next stroke. */
  picking() {
    if (this.session.world.unfinished) this.restUntil = Math.max(this.restUntil, performance.now() + REST_AFTER_TOOL);
  }

  /** The world stands still while somebody draws in it. The log counts steps, not time, so a replay just has no pause. */
  private paused(now: number) {
    const w = this.session.world;
    if (w.mode !== "live" || w.hero?.state !== "live" || w.turn) return false;
    if (this.drawingNow) return true;
    if (!w.unfinished || !this.restUntil) return false;
    if (now < this.restUntil) return true;
    this.restUntil = 0;
    this.input({ type: "done" }, "canvas");
    return false;
  }

  attach(canvas: HTMLCanvasElement, holding: () => Tool) {
    const pen = canvas.getContext("2d")!, world = this.session.world, stop = new AbortController();

    const resize = new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * d;
      canvas.height = height * d;
      pen.setTransform(d, 0, 0, d, 0, 0);
      if (width !== world.W || height !== world.H) this.input({ type: "resize", W: width, H: height }, "canvas");
    });
    resize.observe(canvas);

    /** The loop that is being drawn with the magnifying glass. */
    let loop: Point[] = [];
    let pointer: number | null = null, tool = holding(), from: Point = [0, 0];

    // Brush width: pressure when there is a pen that knows it, or else speed. Slow is thick, fast is thin.
    let width = 0, before: { at: Point; time: number } | null = null;
    const widthAt = (e: PointerEvent) => {
      const here = at(e);
      if (e.pointerType === "pen") width = 0.25 + e.pressure * 1.5;
      else if (!before) width = 0.35;
      else {
        const speed = Math.hypot(here[0] - before.at[0], here[1] - before.at[1]) / Math.max(1, e.timeStamp - before.time);
        width += (Math.max(0.35, 1.5 - speed * 0.55) - width) * 0.18;
      }
      before = { at: here, time: e.timeStamp };
      return Math.round(width * 100) / 100;
    };
    const at = (e: PointerEvent): Point => {
      const r = canvas.getBoundingClientRect(), round = (n: number) => Math.round(n * 10) / 10;
      return [round(e.clientX - r.left), round(e.clientY - r.top)];
    };
    const on = (type: string, f: (e: PointerEvent) => void) =>
      canvas.addEventListener(type, f as EventListener, { signal: stop.signal });
    on("pointerdown", (e) => {
      if (pointer !== null || e.button || world.mode === "origin") return;
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      this.drawingNow = true;
      tool = holding();
      from = at(e);
      if (tool.kind === "lens") return void (loop = [from]);
      if (tool.kind === "fill") return this.input({ type: "fill", c: tool.colour, at: from });
      if (tool.kind === "eraser") return this.input({ type: "rub", p: [from], phase: "start" });
      before = null;
      this.input({
        type: "down", c: tool.colour, at: from,
        ...(tool.size !== 1 && { s: tool.size }),
        ...(tool.kind === "brush" && { w: widthAt(e) }),
        ...(tool.smooth && { smooth: true }),
        ...(tool.mirror && world.mode === "draw" && { mirror: Math.round(world.W / 2) }),
      });
    });
    on("pointermove", (e) => {
      if (e.pointerId !== pointer) return;
      if (tool.kind === "fill") return;
      if (tool.kind === "lens") return void loop.push(at(e));
      const some = e.getCoalescedEvents?.() ?? [], all = some.length ? some : [e];
      if (tool.kind === "eraser") return this.input({ type: "rub", p: all.map(at), phase: "move" });
      this.input({ type: "move", p: all.map(at), ...(tool.kind === "brush" && { w: all.map(widthAt) }) });
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      this.drawingNow = false;
      this.restUntil = performance.now() + REST;
      if (tool.kind === "fill") return;
      if (tool.kind === "lens") {
        this.input({ type: "peek", p: loop });
        loop = [];
        return;
      }
      if (tool.kind === "eraser") {
        const to = at(e);
        if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 8) this.input({ type: "rub", p: [to], phase: "tap" });
        return;
      }
      this.input({ type: "up", ...(tool.kind === "brush" && e.pointerType !== "pen" && { taper: true }) });
    };
    on("pointerup", up);
    on("pointercancel", up);
    on("lostpointercapture", up);

    let last = performance.now(), owed = 0, request = 0;
    const frame = (now: number) => {
      let dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // On a 60 Hz screen, take exactly one step per frame instead of now and then none or two.
      if (Math.abs(dt - STEP) < 0.003) dt = STEP;
      if (this.paused(now)) dt = owed = 0;
      for (owed += dt; owed >= STEP - 1e-9; owed -= STEP) {
        this.session.step();
        if (this.session.tick % 300 === 0) this.session.mark();
      }
      drawWorld(pen, world);
      if (loop.length > 1) drawStrokes(pen, world, [{ c: 0, p: loop }], 4);
      this.refresh();
      this.link.send();
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(request);
      resize.disconnect();
      stop.abort();
      this.drawingNow = false;
    };
  }
}
