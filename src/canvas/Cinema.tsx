import { useEffect, useRef, useState } from "react";
import type { Sandbox } from "../engine/script.ts";
import type { Entry } from "../engine/session.ts";
import { type Film, filmLength, FPS, playing, type Scene } from "../film/film.ts";
import { compose } from "../film/music.ts";
import { save } from "../film/save.ts";
import { cues, HIGH, type Paint, type Pen, shootFilm, WIDE } from "../film/shoot.ts";

export interface Premiere { film: Film; entries: Entry[] }
/** What the agent hears about it. */
export type Verdict = { what: "seen" | "saved"; cut: number; line?: string };

const nameOf = (s: Scene) => (s.kind === "drawing" ? "The first drawing" : s.kind === "deleted" ? "A deleted scene" : s.kind === "undone" ? "What never happened" : s.kind === "interview" ? `An interview: ${s.text}` : (s.text ?? "A scene"));

/** Shows the film, lets the person cut it, and saves it. The tone is a surprise, so nothing tells it before it starts. */
export function Cinema({ premiere, sandbox, onVerdict, onClose }: { premiere: Premiere; sandbox: Sandbox; onVerdict: (v: Verdict) => void; onClose: () => void }) {
  const { entries } = premiere, box = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null), stop = useRef<(() => void) | null>(null), audio = useRef<AudioContext | null>(null);
  const [film, setFilm] = useState(premiere.film), [stage, setStage] = useState<"ready" | "tuning" | "playing" | "after">("ready");
  const [writing, setWriting] = useState<number | null>(null), [mine, setMine] = useState<{ scene: number; line: string } | null>(null), [part, setPart] = useState<number | null>(null), [wrong, setWrong] = useState("");
  const verdict = (what: Verdict["what"]) => onVerdict({ what, cut: film.scenes.filter((s) => s.cut).length, ...(mine && { line: mine.line }) });

  useEffect(() => {
    box.current!.showModal();
    return () => {
      stop.current?.();
      void audio.current?.close();
    };
  }, []);

  const sound = () => compose(film.look, filmLength(film), cues(film), film.title.length * 97 + entries.length);
  const play = async () => {
    setStage("tuning");
    const ctx = (audio.current ??= new AudioContext());
    void ctx.resume();
    const source = ctx.createBufferSource(), row = shootFilm(film, entries, sandbox), g = canvas.current!.getContext("2d", { alpha: false }) as Pen;
    source.buffer = await sound();
    source.connect(ctx.destination);
    let request = 0, n = 0;
    const end = () => {
      cancelAnimationFrame(request);
      source.onended = null;
      source.stop();
      row.return();
      stop.current = null;
    };
    stop.current = end;
    const start = ctx.currentTime + 0.1, began = performance.now() + 100;
    source.start(start);
    setStage("playing");
    const frame = () => {
      // The sound is the clock. Where there is none, the time of day is.
      const t = ctx.state === "running" ? ctx.currentTime - start : (performance.now() - began) / 1000;
      let paint: Paint | null = null;
      for (; n <= t * FPS; n++) {
        const next = row.next();
        if (next.done) {
          end();
          verdict("seen");
          return setStage("after");
        }
        paint = next.value;
      }
      paint?.(g);
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
  };
  const keep = async () => {
    const stopped = new AbortController();
    stop.current = () => stopped.abort();
    setPart(0);
    setWrong("");
    try {
      const url = URL.createObjectURL(await save(film, entries, sandbox, await sound(), setPart, stopped.signal));
      Object.assign(document.createElement("a"), { href: url, download: `${film.title.replace(/[^\p{L}\p{N} ]/gu, "").trim() || "film"}.mp4` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      verdict("saved");
    } catch (e) {
      if (!stopped.signal.aborted) setWrong(e instanceof Error ? e.message : String(e));
    }
    stop.current = null;
    setPart(null);
  };
  const change = (i: number, c: Partial<Scene>) => setFilm((f) => ({ ...f, scenes: f.scenes.map((s, j) => (j === i ? { ...s, ...c } : s)) }));
  const add = (i: number, line: string) => {
    setWriting(null);
    if (!line.trim()) return;
    change(i, { lines: [...film.scenes[i].lines, line.trim()] });
    setMine({ scene: i, line: line.trim() });
  };

  return (
    <dialog ref={box} className="cinema" onClose={onClose} aria-label="The film">
      <canvas ref={canvas} width={WIDE} height={HIGH} hidden={stage !== "playing"} aria-label="The film is playing" />
      {stage === "ready" && (
        <section>
          <h1>Your film is ready</h1>
          <button className="strong" autoFocus onClick={play}>Play it</button>
          <button onClick={() => box.current!.close()}>Later</button>
        </section>
      )}
      {stage === "tuning" && <section><h1>Sshh…</h1></section>}
      {stage === "playing" && <button className="skip" onClick={() => { stop.current?.(); verdict("seen"); setStage("after"); }}>Skip</button>}
      {stage === "after" && (
        <section className="rough">
          <h1>{film.title}</h1>
          <p>This is the rough cut. Take out what you don't like, and add one line of your own.</p>
          <ol>
            {film.scenes.map((s, i) => (
              <li key={i} className={s.cut ? "out" : undefined}>
                <div>
                  <strong>{nameOf(s)}</strong>
                  {s.lines.map((l, j) => <span key={j}>{l}</span>)}
                  {writing === i && (
                    <form onSubmit={(e) => { e.preventDefault(); add(i, new FormData(e.currentTarget).get("line") as string); }}>
                      <input name="line" autoFocus maxLength={90} aria-label="Your line" placeholder="Your line" />
                      <button className="strong">Add</button>
                    </form>
                  )}
                </div>
                {!mine && writing !== i && !s.cut && !["title", "card"].includes(s.kind) && <button disabled={part !== null} onClick={() => setWriting(i)}>Add a line</button>}
                {(s.cut || playing(film).length > 1) && <button disabled={part !== null} onClick={() => change(i, { cut: !s.cut })}>{s.cut ? "Put back" : "Cut"}</button>}
              </li>
            ))}
          </ol>
          {wrong && <p role="alert">It could not be saved: {wrong}</p>}
          <menu>
            <button disabled={part !== null} onClick={play}>Play again</button>
            <button className="strong" disabled={part !== null} onClick={keep}>{part === null ? "Save the film" : `Saving, ${Math.round(part * 100)}%`}</button>
            <button onClick={() => box.current!.close()}>Back to the story</button>
          </menu>
        </section>
      )}
    </dialog>
  );
}
