import type { Point } from "../engine/geometry.ts";
import { drawPicture, pictureSize, summary, type View } from "../engine/picture.ts";
import { drawWorld } from "../engine/render.ts";
import { Session, STEP } from "../engine/session.ts";
import type { Sandbox } from "../engine/script.ts";
import type { Input } from "../engine/world.ts";
import { Link } from "./link.ts";
import { rumble } from "./sound.ts";

const media = (query: string) => matchMedia(`(prefers-${query})`);

async function toPng(size: [number, number], draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = new OffscreenCanvas(...size);
  draw(canvas.getContext("2d") as unknown as CanvasRenderingContext2D);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Runs the world on this page: clock, canvas, pen and connection. React only shows `view`. */
export class Trip {
  readonly session: Session;
  private link = new Link({ do: (input) => this.input(input, "agent"), look: (want) => ("view" in want ? this.picture(want.view) : this.paint(want.tapes, want.size)) });
  private listeners = new Set<() => void>();
  private view!: ReturnType<Trip["look"]>;
  private viewKey = "";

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

  // ---- what React needs to know

  private look() {
    const w = this.session.world;
    return {
      mode: w.mode, caption: w.caption, tip: w.tip, dark: w.dark,
      act: w.hero?.act ?? null, drawing: !!w.current, empty: !w.strokes.length,
    };
  }
  private refresh() {
    const view = this.look(), key = JSON.stringify(view);
    if (key === this.viewKey) return;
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

  attach(canvas: HTMLCanvasElement, colour: () => number) {
    const pen = canvas.getContext("2d")!, world = this.session.world, stop = new AbortController();

    const resize = new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * d;
      canvas.height = height * d;
      pen.setTransform(d, 0, 0, d, 0, 0);
      if (width !== world.W || height !== world.H) this.input({ type: "resize", W: width, H: height }, "canvas");
    });
    resize.observe(canvas);

    let pointer: number | null = null;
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
      this.input({ type: "down", c: colour(), at: at(e) });
    });
    on("pointermove", (e) => {
      if (e.pointerId !== pointer) return;
      const all = e.getCoalescedEvents?.() ?? [];
      this.input({ type: "move", p: (all.length ? all : [e]).map(at) });
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      this.input({ type: "up" });
    };
    on("pointerup", up);
    on("pointercancel", up);

    let last = performance.now(), owed = 0, request = 0;
    const frame = (now: number) => {
      let dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // On a 60 Hz screen, take exactly one step per frame instead of now and then none or two.
      if (Math.abs(dt - STEP) < 0.003) dt = STEP;
      for (owed += dt; owed >= STEP - 1e-9; owed -= STEP) {
        this.session.step();
        if (this.session.tick % 300 === 0) this.session.mark();
      }
      drawWorld(pen, world);
      this.refresh();
      this.link.send();
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(request);
      resize.disconnect();
      stop.abort();
    };
  }
}
