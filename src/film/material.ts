// The session as a numbered list of moments, for the one who makes the film.
import { COLOUR_NAMES } from "../engine/render.ts";
import { type Entry, path } from "../engine/session.ts";
import { refused } from "./film.ts";

const clock = (tick: number) => `${Math.floor(tick / 3600)}:${String(Math.floor(tick / 60) % 60).padStart(2, "0")}`;
const plain = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && typeof v !== "object").map(([k, v]) => `${k}=${typeof v === "string" ? JSON.stringify(v) : v}`).join(" ");

/** The longest run in a log: every page load is one. */
export function longest(lines: Record<string, unknown>[]): Entry[] {
  const runs = new Map<unknown, Entry[]>();
  for (const { at, ...e } of lines) if (e.run) runs.set(e.run, [...(runs.get(e.run) ?? []), e as unknown as Entry]);
  return [...runs.values()].sort((a, b) => b.length - a.length)[0] ?? [];
}

export function material(entries: Entry[], notes: Record<string, unknown>[] = []): string {
  const told = new Set(path(entries).map((e) => e.n)), out: string[] = [];
  let strokes = 0, longestLine = 0, quiet = 0;
  const colours = new Map<string, number>();
  for (const e of entries) {
    const put = (s: string) => out.push(`#${e.n} ${clock(e.tick)}${told.has(e.n) || e.kind === "rewind" ? "" : " [other version]"} ${s}`);
    if (e.kind === "rewind") put(`${e.back ? "THE PERSON TOOK BACK" : "THE PERSON BROUGHT BACK"} ${e.what}. The story goes on after #${e.to}.`);
    if (e.kind === "event") {
      const { type, ...rest } = e.event;
      if (type === "human_went_quiet") quiet++;
      if (!["thunder", "human_spoke"].includes(type)) put(`${type} ${plain(rest)}`);
    }
    if (e.kind !== "input") continue;
    const i = e.input;
    if (i.type === "down" && e.author === "human") {
      strokes++;
      colours.set(COLOUR_NAMES[i.c], (colours.get(COLOUR_NAMES[i.c]) ?? 0) + 1);
    }
    if (i.type === "move") longestLine = Math.max(longestLine, i.p.length);
    if (i.type === "talk") put(`the person says: "${i.text}"`);
    if (i.type === "say") put(`the book says: "${i.line}"`);
    if (i.type === "page") put(`the book ${i.here ? "draws this page" : "turns to a page"}: "${i.text}" (mood ${i.scene.mood}${i.way ? `, through ${i.way}` : ""}${i.deep ? ", and it pops up out of the paper, with depth and round bodies" : ""})`);
    if (i.type === "problem") put(`the book: "${i.line}" The character will try: ${i.tries.map((t) => JSON.stringify(t)).join(", ")}`);
    if (i.type === "answer") put(`the answer${i.thing ? ` (thing ${i.thing})` : ""} is used to ${i.use}; outcome ${i.outcome}, ${i.works ? "works" : "does not work"}: "${i.line}" Then: "${i.after}"`);
    if (i.type === "interact") put(`the character does: ${i.how}${i.thing ? ` with thing ${i.thing}` : ""}${i.lines?.length ? `. ${i.lines.map((l) => `${l.who}: "${l.text}"`).join(" ")}` : ""}`);
    if (i.type === "name") put(`the character is called ${i.name}`);
    if (i.type === "deep") put(i.on ? "the page popped up out of the paper, with depth and round bodies" : "the page was flat again");
    if (i.type === "style") put(`everything is drawn in ${i.style} from now on`);
    if (i.type === "drop") put("the book drops a thing it has drawn");
  }
  const facts = notes.flatMap((n) => (n.kind === "story" ? (n.add as { kind: string; text: string }[]) : [])).map((f) => `- ${f.kind}: ${f.text}`);
  const bad = refused(entries);
  return [
    `${strokes} lines drawn by the person (${[...colours].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${n} ${c}`).join(", ")}), ${quiet} times they went quiet, ${clock(entries.at(-1)?.tick ?? 0)} long.`,
    `Ideas they did not want: ${bad.join(", ") || "none"}.`,
    "", "MOMENTS (number, time, what happened)", ...out, "", "WHAT THE BOOK REMEMBERED", ...facts,
  ].join("\n");
}
