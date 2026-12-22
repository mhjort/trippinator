import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Act } from "../engine/hero.ts";
import { COLOURS } from "../engine/render.ts";
import type { Tool, Trip } from "./trip.ts";

const PENS = ["Ink", "Red", "Blue", "White", "Gold", "Green", "Brown", "Pink"];
const SIZES: [name: string, size: number][] = [["Fine", 0.5], ["Normal", 1], ["Thick", 2], ["Fat", 4]];
const ACTS: Act[] = ["walk", "dance", "panic"];
/** Name, key and icon, on a 24 x 24 grid. */
const KINDS: Record<Tool["kind"], [name: string, key: string, icon: ReactNode]> = {
  pen: ["Pen", "p", <path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4" />],
  brush: ["Brush", "b", <path d="M20 4c-5 2-9 6-11 10l2 2c4-3 7-7 9-12zM8 15c-3 0-2 4-5 5 4 1 8 0 7-3z" />],
  fill: ["Fill", "f", <path d="M10 4l8 8-7 7-7-7zM10 4L8 2M4 12h14M20 15c-2 3-2 5 0 5s2-2 0-5z" />],
  eraser: ["Eraser", "e", <path d="M4 15L14 5l6 6-9 9H8zM9 10l6 6M12 20h8" />],
};
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const colourOf = (c: number) => (c ? COLOURS[c] : "var(--ink)");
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
    <section aria-label="Drawing tools" className={open ? "open" : undefined}>
      <button className="held" aria-expanded={open} aria-label="Tools" title={open ? "Fold the tools away (T)" : `${kind}. Open the tools (T)`} onClick={() => setOpen(!open)}>
        <Icon>{open ? <path d="M15 5l-7 7 7 7" /> : icon}</Icon>
        {!open && tool.kind !== "eraser" && <i style={{ background: colourOf(tool.colour) }} />}
      </button>
      {open && (
        <>
          <div>
            {Object.entries(KINDS).map(([k, [name, key, icon]]) => (
              <button key={k} aria-label={name} title={`${name} (${key.toUpperCase()})`} aria-pressed={tool.kind === k} onClick={() => change({ kind: k as Tool["kind"] })}>
                <Icon>{icon}</Icon>
              </button>
            ))}
          </div>
          <div>
            {PENS.map((name, i) => (
              <button
                key={name} className="pen" aria-label={`${name} pen`} title={`${name} (${i + 1})`} aria-pressed={tool.colour === i && tool.kind !== "eraser"}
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
      {drawing && (
        <div className="steps">
          <button aria-label="Undo" title="Undo" disabled={!view.canUndo} onClick={() => trip.input({ type: "undo" })}>
            <Icon><path d="M8 5L4 9l4 4M4 9h10c8 0 8 10 0 10h-3" /></Icon>
          </button>
          {(open || view.canRedo) && (
            <button aria-label="Redo" title="Redo" disabled={!view.canRedo} onClick={() => trip.input({ type: "redo" })}>
              <Icon><path d="M16 5l4 4-4 4M20 9H10c-8 0-8 10 0 10h3" /></Icon>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function App({ trip }: { trip: Trip }) {
  const view = useSyncExternalStore(trip.subscribe, trip.snapshot);
  const { mode, caption, tip } = view;
  const [tool, setTool] = useState<Tool>({ kind: "pen", colour: 0, size: 1, smooth: false, mirror: false });
  const [open, setOpen] = useState(roomy), [more, setMore] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), held = useRef(tool);
  held.current = tool;
  /** Picking a colour while erasing means that you want to draw again. */
  const change = (c: Partial<Tool>) => setTool((t) => ({ ...t, ...(c.colour !== undefined && t.kind === "eraser" && { kind: "pen" }), ...c }));

  useEffect(() => trip.attach(canvas.current!, () => held.current), [trip]);
  // The tools are out while someone is being drawn, and make room when they come alive.
  useEffect(() => {
    setOpen(mode === "draw" && roomy());
    setMore(false);
  }, [mode]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setMore(false);
      if (e.target instanceof HTMLTextAreaElement || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z") return;
        e.preventDefault();
        return trip.input({ type: e.shiftKey ? "redo" : "undo" });
      }
      const kind = Object.entries(KINDS).find(([, [, k]]) => k === key)?.[0] as Tool["kind"] | undefined;
      if (kind) change({ kind });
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
      <header aria-live="polite">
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
      <nav>
        {mode !== "origin" && <Talk onSay={(text) => trip.input({ type: "talk", text })} />}
        {mode === "draw" && (
          <button className="strong" disabled={view.empty} onClick={() => trip.input({ type: "go" })}>Bring it to life</button>
        )}
        {mode !== "draw" && (
          <div className="more">
            {more && (
              <div role="group" aria-label="More">
                {mode === "live" && ACTS.map((act) => (
                  <button key={act} aria-pressed={view.act === act} onClick={pick(() => trip.input({ type: "act", act }))}>
                    {act[0].toUpperCase() + act.slice(1)}
                  </button>
                ))}
                <hr />
                {mode === "live" && <button onClick={pick(() => trip.input({ type: "origin" }))}>Watch its origin</button>}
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
