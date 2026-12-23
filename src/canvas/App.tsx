import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COLOURS } from "../engine/render.ts";
import { Cinema } from "./Cinema.tsx";
import type { Tool, Trip } from "./trip.ts";

const PENS = ["Ink", "Red", "Blue", "White", "Gold", "Green", "Brown", "Pink"];
const SIZES: [name: string, size: number][] = [["Fine", 0.5], ["Normal", 1], ["Thick", 2], ["Fat", 4]];
/** Name, key and icon, on a 24 x 24 grid. */
const KINDS: Record<Tool["kind"], [name: string, key: string, icon: ReactNode]> = {
  pen: ["Pen", "p", <path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4" />],
  brush: ["Brush", "b", <path d="M20 4c-5 2-9 6-11 10l2 2c4-3 7-7 9-12zM8 15c-3 0-2 4-5 5 4 1 8 0 7-3z" />],
  fill: ["Fill", "f", <path d="M10 4l8 8-7 7-7-7zM10 4L8 2M4 12h14M20 15c-2 3-2 5 0 5s2-2 0-5z" />],
  eraser: ["Eraser", "e", <path d="M4 15L14 5l6 6-9 9H8zM9 10l6 6M12 20h8" />],
  lens: ["Look closer", "l", <path d="M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM15.5 15.5L21 21" />],
};
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const colourOf = (c: number) => (c ? COLOURS[c] : "var(--ink)");
/** Tools without a colour. */
const inkless = (t: Tool) => t.kind === "eraser" || t.kind === "lens";
const roomy = () => innerWidth >= 700;

/** Grows with the text. Enter sends, Shift and Enter starts a new line. */
function Talk({ onSay }: { onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <textarea
      rows={1} value={text} maxLength={500} placeholder="Say something…" aria-label="Say something"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (text.trim()) onSay(text.trim());
        setText("");
      }}
    />
  );
}

interface StripProps {
  tool: Tool;
  change: (c: Partial<Tool>) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  trip: Trip;
}

/** The drawing tools: a strip at the edge, or one button that shows what you hold. */
function Strip({ tool, change, open, setOpen, trip }: StripProps) {
  const view = trip.snapshot(), drawing = view.mode === "draw", [kind, , icon] = KINDS[tool.kind];
  return (
    <section aria-label="Drawing tools" className={open ? "strip open" : "strip"}>
      <button className="held" aria-expanded={open} aria-label="Tools" title={open ? "Fold the tools away (T)" : `${kind}. Open the tools (T)`} onClick={() => setOpen(!open)}>
        <Icon>{open ? <path d="M15 5l-7 7 7 7" /> : icon}</Icon>
        {!open && !inkless(tool) && <i style={{ background: colourOf(tool.colour) }} />}
      </button>
      {open && (
        <>
          <div>
            {Object.entries(KINDS).filter(([k]) => !drawing || k !== "lens").map(([k, [name, key, icon]]) => (
              <button key={k} aria-label={name} title={`${k === "lens" ? "Look closer: circle something" : name} (${key.toUpperCase()})`} aria-pressed={tool.kind === k} onClick={() => change({ kind: k as Tool["kind"] })}>
                <Icon>{icon}</Icon>
              </button>
            ))}
          </div>
          <div>
            {PENS.map((name, i) => (
              <button
                key={name} className="pen" aria-label={`${name} pen`} title={`${name} (${i + 1})`} aria-pressed={tool.colour === i && !inkless(tool)}
                style={{ background: colourOf(i) }} onClick={() => change({ colour: i })}
              />
            ))}
          </div>
          <div>
            {SIZES.map(([name, size]) => (
              <button key={name} aria-label={`${name} line`} title={`${name} line ([ and ])`} aria-pressed={tool.size === size} onClick={() => change({ size })}>
                <i style={{ width: 4 + size * 4, height: 4 + size * 4 }} />
              </button>
            ))}
          </div>
          <div>
            <button aria-label="Smooth" title="Smooth: takes the tremble out (S)" aria-pressed={tool.smooth} onClick={() => change({ smooth: !tool.smooth })}>
              <Icon><path d="M3 15c4-12 7-12 9-3s5 9 9-3" /></Icon>
            </button>
            {drawing && (
              <button aria-label="Mirror" title="Mirror: draw one half, get both (M)" aria-pressed={tool.mirror} onClick={() => change({ mirror: !tool.mirror })}>
                <Icon><path d="M12 3v3M12 9v3M12 15v3M12 21v1M9 6L3 18h6zM15 6l6 12h-6z" /></Icon>
              </button>
            )}
          </div>
        </>
      )}
      {(drawing || view.canUndo || view.canRedo) && (
        <div className="steps">
          <button aria-label="Undo" title={view.last ? `Undo ${view.last}, and what came of it. Then try something else` : "Undo"} disabled={!view.canUndo} onClick={trip.undo}>
            <Icon><path d="M8 5L4 9l4 4M4 9h10c8 0 8 10 0 10h-3" /></Icon>
          </button>
          {(open || view.canRedo) && (
            <button aria-label="Redo" title={drawing ? "Redo" : "Redo: back to the version you left"} disabled={!view.canRedo} onClick={trip.redo}>
              <Icon><path d="M16 5l4 4-4 4M20 9H10c-8 0-8 10 0 10h3" /></Icon>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

type Others = Awaited<ReturnType<Trip["versions"]>>;

/** The versions of the story that were left with undo. */
function Versions({ all, onPick, onClose }: { all: Others; onPick: (tip: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => box.current!.showModal(), []);
  return (
    <dialog ref={box} className="book" onClose={onClose} aria-label="Other versions">
      <menu>
        <button className="strong" onClick={() => box.current!.close()}>Close</button>
      </menu>
      <section className="story">
        <h1>What else happened</h1>
        <div className="versions">
          {all.map(({ tip, picture, line, page }) => (
            <button key={tip} onClick={() => (box.current!.close(), onPick(tip))}>
              <img src={picture} alt={`Page ${page}`} />
              {line}
            </button>
          ))}
        </div>
      </section>
    </dialog>
  );
}

type Leaves = Awaited<ReturnType<Trip["book"]>>;

/** The whole story to read, print or keep. */
function Book({ name, pages, onClose }: { name: string; pages: Leaves; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), story = useRef<HTMLElement>(null);
  const title = name ? `The book of ${name}` : "The book";
  useEffect(() => box.current!.showModal(), []);
  const save = () => {
    const page = document.implementation.createHTMLDocument(title), style = page.createElement("style"), charset = page.createElement("meta");
    charset.setAttribute("charset", "utf-8");
    const used = new Set(["Patrick Hand", ...pages.map((p) => p.font)]), fonts = [...document.styleSheets].flatMap((s) => [...s.cssRules])
      .filter((r) => r instanceof CSSFontFaceRule && used.has(r.style.getPropertyValue("font-family").replace(/"/g, ""))).map((r) => r.cssText).join("\n");
    style.textContent = `${fonts}
body{margin:0 auto;max-width:900px;padding:24px;background:#fffaf0;color:#1b1916;font:20px/1.4 "Patrick Hand","Comic Sans MS",cursive}
h1{text-align:center;font-weight:400}article{margin:0 0 56px;break-inside:avoid}img{width:100%;border:3px solid;border-radius:14px 18px 13px 20px;box-sizing:border-box}
p{margin:8px 0}.first{font-size:30px;line-height:1.15}.human{opacity:.65;font-style:italic}`;
    page.head.append(charset, style);
    page.body.append(page.importNode(story.current!, true));
    const url = URL.createObjectURL(new Blob(["<!doctype html>\n", page.documentElement.outerHTML], { type: "text/html" }));
    Object.assign(document.createElement("a"), { href: url, download: `${title}.html` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <dialog ref={box} className="book" onClose={onClose} aria-label={title}>
      <menu>
        <button onClick={save}>Save</button>
        <button onClick={() => print()}>Print</button>
        <button className="strong" onClick={() => box.current!.close()}>Close</button>
      </menu>
      <section ref={story} className="story">
        <h1>{title}</h1>
        {pages.map(({ picture, lines, font }, i) => {
          const first = lines.findIndex((l) => l.who === "agent");
          return (
            <article key={i} style={{ fontFamily: `"${font}", "Patrick Hand", cursive` }}>
              <img src={picture} alt={`Page ${i + 1}`} />
              {lines.map((l, j) => <p key={j} className={j === first ? "first" : l.who}>{l.who === "human" ? `“${l.text}”` : l.text}</p>)}
            </article>
          );
        })}
      </section>
    </dialog>
  );
}

export function App({ trip }: { trip: Trip }) {
  const view = useSyncExternalStore(trip.subscribe, trip.snapshot);
  const { mode, caption, tip } = view;
  const [tool, setTool] = useState<Tool>({ kind: "pen", colour: 0, size: 1, smooth: false, mirror: false });
  const [open, setOpen] = useState(roomy), [more, setMore] = useState(false), [book, setBook] = useState<Leaves | null>(null), [others, setOthers] = useState<Others | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), held = useRef(tool);
  held.current = tool;
  /** Picking a colour while erasing means that you want to draw again. */
  // The world stays still while they choose what to draw with next.
  useEffect(() => trip.picking(), [trip, tool, open]);
  const change = (c: Partial<Tool>) => setTool((t) => ({ ...t, ...(c.colour !== undefined && inkless(t) && { kind: "pen" }), ...c }));

  useEffect(() => trip.attach(canvas.current!, () => held.current), [trip]);
  // The tools are out while someone is being drawn, and make room when they come alive.
  useEffect(() => {
    if (mode !== "live") setTool((t) => (t.kind === "lens" ? { ...t, kind: "pen" } : t));
    setOpen(mode === "draw" && roomy());
    setMore(false);
  }, [mode]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setMore(false);
      if (e.altKey || document.querySelector("dialog[open]")) return;
      const typing = e.target instanceof HTMLTextAreaElement;
      // With nothing written yet, the arrows still turn pages.
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !(typing && e.target.value) && !e.metaKey && !e.ctrlKey)
        return trip.input({ type: "leaf", to: trip.snapshot().page + (e.key === "ArrowRight" ? 1 : -1) });
      if (typing) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z") return;
        e.preventDefault();
        return e.shiftKey ? trip.redo() : trip.undo();
      }
      const kind = Object.entries(KINDS).find(([, [, k]]) => k === key)?.[0] as Tool["kind"] | undefined;
      if (kind && (kind !== "lens" || trip.snapshot().mode === "live")) change({ kind });
      else if (PENS[Number(key) - 1]) change({ colour: Number(key) - 1 });
      else if (key === "s") setTool((t) => ({ ...t, smooth: !t.smooth }));
      else if (key === "m") setTool((t) => ({ ...t, mirror: !t.mirror }));
      else if (key === "t") setOpen((o) => !o);
      else if (key === "[" || key === "]")
        setTool((t) => ({ ...t, size: (SIZES[SIZES.findIndex(([, s]) => s === t.size) + (key === "[" ? -1 : 1)] ?? [, t.size])[1] }));
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [trip]);
  useEffect(() => {
    document.documentElement.style.colorScheme = view.dark ? "dark" : "light";
  }, [view.dark]);

  const pick = (run: () => void) => () => {
    setMore(false);
    run();
  };
  return (
    <main className={view.drawing ? "busy" : undefined}>
      <canvas ref={canvas} aria-label="Drawing area" data-tool={tool.kind} onPointerDown={() => setMore(false)} />
      {tool.mirror && mode === "draw" && <div className="axis" />}
      <header aria-live="polite" style={{ fontFamily: `"${view.font[0]}", "Patrick Hand", cursive`, zoom: view.font[1], ...(view.halo && { WebkitTextStroke: `11px ${view.halo}` }) }}>
        <h1 className={caption.agent ? "agent" : undefined}>{caption.title}</h1>
        <p>{caption.sub}</p>
      </header>
      {tip && (
        <aside role="status" className={tip.settled ? "settled" : undefined} style={{ left: tip.at[0], top: tip.at[1] }}>
          {tip.text}
          <div>
            <button className="strong" onClick={() => trip.input({ type: "yes" })}>{tip.yes}</button>
            {tip.no && <button onClick={() => trip.input({ type: "no" })}>{tip.no}</button>}
          </div>
        </aside>
      )}
      {mode !== "origin" && <Strip {...{ tool, change, open, setOpen, trip }} />}
      {mode === "live" && (
        <>
          {view.page > 0 && (
            <button className="corner back" aria-label="Previous page" title="Previous page (left arrow)" onClick={() => trip.input({ type: "leaf", to: view.page - 1 })}>
              <Icon><path d="M15 5l-7 7 7 7" /></Icon>
            </button>
          )}
          <button
            className="corner" aria-label={view.page + 1 < view.pages ? "Next page" : "New page"} title={`${view.page + 1 < view.pages ? "Next page" : "Turn to a new page"} (right arrow)`}
            onClick={() => trip.input({ type: "leaf", to: view.page + 1 })}
          >
            <Icon><path d={view.page + 1 < view.pages ? "M9 5l7 7-7 7" : "M12 5v14M5 12h14"} /></Icon>
            <small>{view.page + 1}</small>
          </button>
        </>
      )}
      {view.filming === "failed" && !trip.premiere && (
        <aside role="status" className="settled news">
          The film didn't work out this time. Your story is safe.
          <div>
            <button className="strong" onClick={trip.askForFilm}>Try again</button>
            <button onClick={trip.forgetFilm}>Never mind</button>
          </div>
        </aside>
      )}
      {trip.premiere && <Cinema premiere={trip.premiere} sandbox={trip.sandbox} onVerdict={trip.tellAboutFilm} onClose={trip.leaveCinema} />}
      {others && <Versions all={others} onPick={trip.openVersion} onClose={() => setOthers(null)} />}
      {book && <Book name={view.name} pages={book} onClose={() => setBook(null)} />}
      <nav>
        {mode !== "origin" && <Talk onSay={(text) => trip.input({ type: "talk", text })} />}
        {mode === "draw" && (
          <button className="strong" disabled={view.empty} onClick={() => trip.input({ type: "go", roll: true, forms: true, lively: true, acts: true, company: true, roams: true, paced: true, rides: true })}>Bring it to life</button>
        )}
        {mode !== "draw" && (
          <div className="more">
            {more && (
              <div role="group" aria-label="More">
                {mode === "live" && <button onClick={pick(async () => setBook(await trip.book()))}>Read the book</button>}
                {view.versions > 0 && mode === "live" && <button onClick={pick(async () => setOthers(await trip.versions()))}>What else happened ({view.versions})</button>}
                {mode === "live" && trip.hasAgent && <button disabled={view.filming === "making"} onClick={pick(trip.askForFilm)}>{view.filming === "making" ? "The film is being made…" : view.hasFilm ? "Make another film" : "Make a film of it"}</button>}
                {view.hasFilm && <button onClick={pick(trip.watchFilm)}>Watch the film</button>}
                {mode === "live" && <button onClick={pick(() => trip.input({ type: "deep", on: !view.deep }))}>{view.deep ? "Make this page flat" : "Pop this page up"}</button>}
                {mode === "live" && <button onClick={pick(() => trip.input({ type: "origin" }))}>Watch its origin</button>}
                <hr />
                <button onClick={pick(() => trip.input({ type: "fresh" }))}>Start over</button>
              </div>
            )}
            <button aria-expanded={more} onClick={() => setMore(!more)}>More</button>
          </div>
        )}
      </nav>
    </main>
  );
}
