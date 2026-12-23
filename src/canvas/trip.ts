import type { Point } from "../engine/geometry.ts";
import { drawPicture, pictureSize, summary, type View } from "../engine/picture.ts";
import { drawPage, drawStrokes, drawWorld, palette, seenStroke } from "../engine/render.ts";
import { pageAt } from "../engine/depth.ts";
import { stage } from "../engine/pace.ts";
import { between } from "../engine/gate.ts";
import { LOOKS } from "../engine/styles.ts";
import { path, replay, Session, STEP } from "../engine/session.ts";
import type { Sandbox } from "../engine/script.ts";
import type { Input, World } from "../engine/world.ts";
import { sheet } from "../film/shoot.ts";
import type { Premiere, Verdict } from "./Cinema.tsx";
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

/** How long a film may take before the page stops waiting for it, in ms. */
const FILM_PATIENCE = 6 * 60_000;

/** How long the world waits for one more stroke, and for one after a new colour or tool was picked, in ms. */
const REST = 1100, REST_AFTER_TOOL = 2500;

/** A move of the person that can be taken back: the place in the log just before it. */
interface Mark { at: number; what: string; kind: Input["type"] }

/** Runs the world on this page: clock, canvas, pen and connection. React only shows `view`. */
export class Trip {
  readonly session: Session;
  private link = new Link({ do: (input) => this.input(input, "agent"), look: (want) => ("view" in want ? this.picture(want.view) : this.paint(want.tapes, want.size)),
    film: (premiere) => { this.premiere = this.lastFilm = premiere; this.setFilming(null); },
    noFilm: () => this.setFilming("failed"),
    stage: () => stage(this.session.world),
    sheet: async ({ film, entries }) => {
      const across = 3, wide = 512, rows = Math.ceil(film.scenes.length / across);
      await document.fonts.ready;
      return toPng([across * wide, Math.round((rows * wide * 9) / 16)], (g) => sheet(g, film, entries, this.sandbox, across, wide));
    },
  });
  /** The film that is shown. The story waits meanwhile. */
  premiere: Premiere | null = null;
  /** To watch it later, or once more. */
  lastFilm: Premiere | null = null;
  private filming: "making" | "failed" | null = null;
  private patience = 0;
  private setFilming(now: Trip["filming"]) {
    clearTimeout(this.patience);
    this.filming = now;
    // If nobody ever answers, the person can still ask again.
    if (now === "making") this.patience = window.setTimeout(() => this.setFilming("failed"), FILM_PATIENCE);
    this.refresh();
  }
  askForFilm = () => {
    this.link.tell({ what: "wanted" });
    this.setFilming("making");
  };
  forgetFilm = () => this.setFilming(null);
  watchFilm = () => { this.premiere = this.lastFilm; this.refresh(); };
  leaveCinema = () => { this.premiere = null; this.refresh(); };
  tellAboutFilm = (verdict: Verdict) => this.link.tell(verdict);
  readonly hasAgent = Link.hasServer();
  private listeners = new Set<() => void>();
  private view!: ReturnType<Trip["look"]>;
  private viewKey = "";
  private drawingNow = false;
  private restUntil = 0;

  /** Places in the log just before each move of the person, and the versions that were left. */
  private marks: Mark[] = [];
  private left: { tip: number; mark: Mark }[] = [];
  /** Every move ever made, also in other versions, and where those versions end. */
  private allMarks: Mark[] = [];
  private tips: number[] = [];
  /** What happened since, on its way back. */
  private film: { frames: OffscreenCanvas[]; since: number; long: number } | null = null;
  readonly sandbox: Sandbox;

  constructor(sandbox: Sandbox) {
    this.sandbox = sandbox;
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
    if (author === "human") this.remember(input);
    this.session.input(input, author);
    // A tap, or an eraser or a fill that missed, is no move to take back.
    if (author === "human" && this.marks.at(-1)?.kind === input.type.replace("up", "down")) {
      const w = this.session.world, missed = input.type === "up" || input.type === "fill" || (input.type === "rub" && input.phase === "tap");
      if (missed && w.mode === "live" && !w.touchedUp) this.forget();
    }
    this.refresh();
  };

  // ---- taking a move back

  private remember(i: Input) {
    const w = this.session.world;
    if (w.mode === "origin" || (w.mode === "draw" && i.type !== "go") || w.unfinished || w.current) return;
    const what =
      i.type === "down" ? "a drawing" : i.type === "fill" ? "a colour" : i.type === "rub" && i.phase === "start" ? "the eraser" : i.type === "talk" ? `the words "${i.text}"`
      : i.type === "yes" ? "a yes" : i.type === "go" ? "the birth of the character" : i.type === "fresh" ? "a new start" : i.type === "deep" ? (i.on ? "the pop-up" : "the flat page") : i.type === "peek" ? "a look through the glass"
      : i.type === "leaf" && i.to >= w.pages.length ? "a new page" : null;
    if (!what) return;
    // An eraser that hit nothing the last time.
    if (this.marks.at(-1)?.kind === "rub" && !this.rubbed) this.forget();
    this.rubbed = false;
    this.marks.push({ at: this.session.mark(), what, kind: i.type });
    this.allMarks.push(this.marks.at(-1)!);
    this.left = [];
  }
  private rubbed = false;
  /** The last move was none. */
  private forget() {
    const mark = this.marks.pop();
    this.allMarks = this.allMarks.filter((m) => m !== mark);
  }

  /** Undo: line by line while the character is drawn, and move by move afterwards. */
  undo = () => {
    const w = this.session.world;
    if (w.mode === "origin" || w.current || this.drawingNow) return;
    if (w.mode === "draw" && w.canUndo) return this.input({ type: "undo" });
    if (this.marks.at(-1)?.kind === "rub" && !this.rubbed) this.forget();
    const mark = this.marks.pop();
    this.rubbed = true;
    if (!mark) return;
    const tip = this.session.mark();
    this.left.push({ tip, mark });
    this.jump(mark.at, mark.what, true, mark.at, tip);
  };
  redo = () => {
    const w = this.session.world;
    if (w.mode === "origin" || w.current || this.drawingNow) return;
    if (w.mode === "draw" && w.canRedo) return this.input({ type: "redo" });
    const back = this.left.pop();
    if (!back) return;
    this.marks.push(back.mark);
    this.jump(back.tip, back.mark.what, false, back.mark.at, back.tip);
  };

  private jump(to: number, what: string, back: boolean, first: number | null, last: number) {
    const { session } = this, { W, H, calm } = session.world, dark = media("color-scheme: dark").matches;
    if (!calm && first !== null) this.shoot(first, last, back);
    session.goTo(to, (now, then) => {
      const [a, b] = [now, then].map((w) => w.pages.flatMap((_, n) => w.seen(n).props.map((o) => o.id)));
      return { back, what, things: back ? a.filter((id) => !b.includes(id)) : b.filter((id) => !a.includes(id)), page: then.at + 1, problem: then.problem && !then.problem.solved ? then.problem.text : null };
    });
    this.restUntil = 0;
    // Another version is one in which the person did something that they did in no other. The newest of equal ones counts.
    const { entries } = session, ends = [...new Set(entries.flatMap((e, i) => (e.kind === "rewind" ? [entries[i - 1].n] : [])))];
    const all = [...ends, session.n - 1].map((n) => ({ n, did: new Set(path(entries, n).flatMap((e) => (e.kind === "input" && e.author === "human" ? [e.n] : []))) }));
    this.tips = ends.filter((_, i) => !all.some((v, j) => j !== i && [...all[i].did].every((n) => v.did.has(n)) && (j > i || v.did.size > all[i].did.size)));
    // The window and the light are as they are now.
    if (session.world.W !== W || session.world.H !== H) this.input({ type: "resize", W, H }, "canvas");
    this.input({ type: "theme", dark }, "canvas");
  }

  /** The versions of the story that were left, each with its last picture and line. */
  async versions() {
    return Promise.all(this.tips.map(async (tip) => {
      const w = replay(path(this.session.entries, tip), () => {}, this.sandbox).session.world, wide = 480, high = Math.round((wide * w.H) / w.W);
      const png = await toPng([wide, high], (g) => { g.scale(wide / w.W, wide / w.W); drawWorld(g, w); });
      const line = w.pages.flatMap((p) => p.lines).findLast((l) => l.who === "agent")?.text ?? w.caption.title;
      w.close();
      return { tip, picture: `data:image/png;base64,${png}`, line, page: w.at + 1 };
    }));
  }
  /** Goes on in another version. The one that is open now is kept as well. */
  openVersion = (tip: number) => {
    const w = this.session.world;
    if (w.mode === "origin" || w.current || this.drawingNow) return;
    this.session.mark();
    this.left = [];
    const way = new Set(path(this.session.entries, tip).map((e) => e.n));
    // The move itself comes right after its mark.
    this.marks = this.allMarks.filter((m) => way.has(m.at + 1));
    this.jump(tip, "another version of the story", false, null, tip);
    rustle(true);
  };

  /** Pictures of what happened between two places in the log, to run them backwards or forwards. */
  private shoot(first: number, last: number, back: boolean) {
    const { entries, world } = this.session, way = path(entries, last), from = entries.find((e) => e.n === first)!.tick, to = way.at(-1)!.tick;
    const count = Math.max(2, Math.min(18, Math.ceil((to - from) / 12))), frames: OffscreenCanvas[] = [];
    replay(way, (w, tick) => {
      if (tick < from || frames.length > ((tick - from) / Math.max(1, to - from)) * (count - 1)) return;
      const shot = new OffscreenCanvas(Math.round(world.W / 2), Math.round(world.H / 2)), g = shot.getContext("2d") as unknown as CanvasRenderingContext2D;
      g.scale(0.5, 0.5);
      drawWorld(g, w);
      frames.push(shot);
    }, this.sandbox).session.world.close();
    this.film = { frames: back ? frames.reverse() : frames, since: performance.now(), long: 250 + frames.length * 30 };
  }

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
      premiere: this.premiere?.film.title ?? null, filming: this.filming, hasFilm: !!this.lastFilm, mode: w.mode, caption: w.caption, tip: w.tip, dark: w.dark, halo: w.scene ? palette(w).paper : null,
      drawing: !!w.current, empty: !w.strokes.length,
      canUndo: (w.mode === "draw" && w.canUndo) || this.marks.length > 0, canRedo: (w.mode === "draw" && w.canRedo) || this.left.length > 0,
      last: w.mode === "draw" && w.canUndo ? null : (this.marks.at(-1)?.what ?? null),
      versions: this.tips.length, deep: w.deep, page: w.at, pages: w.pages.length, turning: w.turn ? (between(w.pages, w.turn.from, w.at)?.link.way ?? "turn") : null, name: w.name, font: LOOKS[w.style].font,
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
    const pen = canvas.getContext("2d")!, stop = new AbortController();

    const resize = new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * d;
      canvas.height = height * d;
      pen.setTransform(d, 0, 0, d, 0, 0);
      if (width !== this.session.world.W || height !== this.session.world.H) this.input({ type: "resize", W: width, H: height }, "canvas");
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
      // On a popped-up page, the spot of the story that is under the pointer.
      const q = pageAt(this.session.world, [e.clientX - r.left, e.clientY - r.top]);
      return [round(q[0]), round(q[1])];
    };
    const on = (type: string, f: (e: PointerEvent) => void) =>
      canvas.addEventListener(type, f as EventListener, { signal: stop.signal });
    on("pointerdown", (e) => {
      const world = this.session.world;
      if (pointer !== null || e.button || world.mode === "origin" || this.film) return;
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
      if (tool.kind === "eraser") return this.input({ type: "rub", p: all.map(at), phase: "move" }), void (this.rubbed ||= this.session.world.touchedUp);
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
      if (this.film) {
        const { frames, since, long } = this.film, u = (now - since) / long;
        last = now;
        if (u >= 1) this.film = null;
        else {
          pen.drawImage(frames[Math.max(0, Math.min(frames.length - 1, Math.floor(u * frames.length)))], 0, 0, this.session.world.W, this.session.world.H);
          this.refresh();
          this.link.send();
          return void (request = requestAnimationFrame(frame));
        }
      }
      const world = this.session.world;
      let dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // On a 60 Hz screen, take exactly one step per frame instead of now and then none or two.
      if (Math.abs(dt - STEP) < 0.003) dt = STEP;
      if (this.premiere || this.paused(now)) dt = owed = 0;
      for (owed += dt; owed >= STEP - 1e-9; owed -= STEP) {
        this.session.step();
        if (this.session.tick % 300 === 0) this.session.mark();
      }
      if (!this.premiere) drawWorld(pen, world);
      if (loop.length > 1) drawStrokes(pen, world, [seenStroke(world, { c: 0, p: loop })], 4);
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
