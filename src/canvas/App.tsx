import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Act } from "../engine/hero.ts";
import { COLOURS } from "../engine/render.ts";
import type { Trip } from "./trip.ts";

const PENS = ["Ink", "Red", "Blue", "White"];
const ACTS: Act[] = ["walk", "dance", "panic"];

function Talk({ onSay }: { onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSay(text.trim());
        setText("");
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="Say something…" aria-label="Say something" />
    </form>
  );
}

export function App({ trip }: { trip: Trip }) {
  const view = useSyncExternalStore(trip.subscribe, trip.snapshot);
  const [pen, setPen] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), colour = useRef(0);
  colour.current = pen;

  useEffect(() => trip.attach(canvas.current!, () => colour.current), [trip]);
  useEffect(() => {
    document.documentElement.style.colorScheme = view.dark ? "dark" : "light";
  }, [view.dark]);

  const { mode, caption, tip } = view;
  return (
    <>
      <canvas ref={canvas} aria-label="Drawing area" />
      <header aria-live="polite">
        <h1 className={caption.agent ? "agent" : undefined}>{caption.title}</h1>
        <p>{caption.sub}</p>
      </header>
      {tip && (
        <aside
          role="status"
          className={[tip.settled && "settled", view.drawing && "busy"].filter(Boolean).join(" ")}
          style={{ left: tip.at[0], top: tip.at[1] }}
        >
          {tip.text}
          <div>
            <button className="strong" onClick={() => trip.input({ type: "yes" })}>{tip.yes}</button>
            {tip.no && <button onClick={() => trip.input({ type: "no" })}>{tip.no}</button>}
          </div>
        </aside>
      )}
      <nav>
        {mode !== "origin" && (
          <div>
            {PENS.map((name, i) => (
              <button
                key={name} className="pen" aria-label={`${name} pen`} aria-pressed={pen === i}
                style={{ background: i ? COLOURS[i] : "var(--ink)" }} onClick={() => setPen(i)}
              />
            ))}
          </div>
        )}
        {mode !== "origin" && <Talk onSay={(text) => trip.input({ type: "talk", text })} />}
        {mode === "draw" ? (
          <div>
            <button disabled={view.empty} onClick={() => trip.input({ type: "undo" })}>Undo</button>
            <button className="strong" disabled={view.empty} onClick={() => trip.input({ type: "go" })}>Bring it to life</button>
          </div>
        ) : (
          <>
            <div>
              {ACTS.map((act) => (
                <button key={act} aria-pressed={view.act === act} disabled={mode !== "live"} onClick={() => trip.input({ type: "act", act })}>
                  {act[0].toUpperCase() + act.slice(1)}
                </button>
              ))}
            </div>
            <div>
              <button disabled={mode !== "live"} onClick={() => trip.input({ type: "origin" })}>Watch its origin</button>
              <button onClick={() => trip.input({ type: "fresh" })}>Start over</button>
            </div>
          </>
        )}
      </nav>
    </>
  );
}
