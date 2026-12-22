// What a film is: made by an agent, checked here, shot by shoot.ts. Shared by the server and the page.
import type { Entry } from "../engine/session.ts";
import type { WorldEvent } from "../engine/world.ts";

export const FILM_LOOKS = ["nature", "crime", "silent", "sport", "science", "elegy", "myth"] as const;
export type FilmLook = (typeof FILM_LOOKS)[number];
export const LOOK_NOTES: Record<FilmLook, string> = {
  nature: "hushed nature documentary. Soft light, slow pushes, bells. Everybody is an animal, and is observed with respect",
  crime: "true crime. Cold, dark, typed captions, a clock. Everything is evidence",
  silent: "silent film of 1920. Black and white, flicker, the lines on cards between the pictures, a hurried piano",
  sport: "sports broadcast. Loud headlines, hard cuts, drums. Everything has a score and a comeback",
  science: "educational film of 1974. Pale colours, labels, a patient synthesizer. Explains what cannot be explained",
  elegy: "a farewell. Sepia, long fades, a slow waltz on a piano. Somebody remembers",
  myth: "ancient epic. Gold and shadow, a low choir, a drum. Small things are fate",
};

export const KINDS = ["title", "drawing", "clip", "interview", "deleted", "undone", "card"] as const;
export interface Scene {
  kind: (typeof KINDS)[number];
  /** The narrator, or in an interview the one who is asked. */
  lines: string[];
  /** Number of the moment in the log. */
  at?: number;
  /** Seconds before that moment. */
  before?: number;
  seconds?: number;
  shot?: "wide" | "close" | "push_in" | "pull_out";
  /** Who is in the picture, or who is asked: the character, or a thing by its number. */
  on?: number | "character";
  /** Interview: name and role. Card and title: the big words, and the small ones. */
  text?: string;
  sub?: string;
  /** Deleted scene: the idea. */
  idea?: string;
  /** Cut by the person after the premiere. */
  cut?: boolean;
}
export interface Film {
  title: string;
  tone: string;
  look: FilmLook;
  scenes: Scene[];
  credits: string[];
}

export const FPS = 30, CREDITS = 6;
/** Seconds that one needs to read a line. */
export const reading = (line: string) => 1.1 + line.split(/\s+/).length * 0.33;
export const onCards = (look: FilmLook) => look === "silent";

/** Seconds of picture, and of the whole scene. */
export function lengthOf(s: Scene, look: FilmLook) {
  const words = s.lines.reduce((n, l) => n + reading(l), 0), least = s.kind === "drawing" ? 5.5 : s.kind === "undone" ? 4.5 : 3;
  const own = Math.max(least, s.seconds ?? 0);
  if (s.kind === "title" || s.kind === "card") return { picture: Math.max(own, reading(`${s.text ?? ""} ${s.sub ?? ""}`) + 0.8), whole: Math.max(own, reading(`${s.text ?? ""} ${s.sub ?? ""}`) + 0.8) };
  if (onCards(look) && s.kind !== "interview") return { picture: own, whole: own + words };
  const all = Math.max(own, words + 0.7);
  return { picture: all, whole: all };
}
export const playing = (film: Film) => film.scenes.filter((s) => !s.cut);
export const filmLength = (film: Film) => playing(film).reduce((t, s) => t + Math.round(lengthOf(s, film.look).whole * FPS) / FPS, 0) + CREDITS;

/** Ends of the versions of the story: entry `n` belongs to the first of them that is not before it. */
export const ending = (entries: Entry[], n: number) => {
  const next = entries.find((e) => e.kind === "rewind" && e.n > n);
  return next ? next.n - 1 : Infinity;
};

const eventsOf = (entries: Entry[]): (WorldEvent & { n: number; tick: number })[] => entries.flatMap((e) => (e.kind === "event" ? [{ n: e.n, tick: e.tick, ...e.event }] : []));
const MISSED = ["proposal_refused", "proposal_ignored", "proposal_undone"];
/** Ideas that the person did not want, and that were on the page for a while. */
export function refused(entries: Entry[]) {
  const all = eventsOf(entries), seen = new Set(all.filter((e) => e.type === "proposal_offered").map((e) => String(e.id)));
  return [...new Set(all.filter((e) => MISSED.includes(e.type) && seen.has(String(e.id))).map((e) => String(e.id)))];
}
const failures = (entries: Entry[]) => eventsOf(entries).filter((e) => e.type === "problem_tried" || e.type === "answer_failed").map((e) => e.n);

/** What is wrong with a film, for its author. */
export function check(film: Film, entries: Entry[]): string[] {
  const wrong: string[] = [], { scenes } = film, long = filmLength(film), known = new Set(entries.map((e) => e.n)), ticks = new Map(entries.map((e) => [e.n, e.tick]));
  const born = eventsOf(entries).find((e) => e.type === "character_born");
  if (!born) return ["nobody was born in this session, so there is no film in it"];
  scenes.forEach((s, i) => {
    const no = `scene ${i + 1} (${s.kind})`;
    if (["clip", "interview", "undone"].includes(s.kind)) {
      if (s.at === undefined || !known.has(s.at)) wrong.push(`${no}: at must be the number of a moment`);
      else if (s.at < born.n) wrong.push(`${no}: nobody is alive at #${s.at}. The drawing scene shows that part`);
    }
    if (s.kind === "undone" && s.at !== undefined && ending(entries, s.at) === Infinity) wrong.push(`${no}: #${s.at} was not taken back`);
    if (s.kind === "deleted" && !refused(entries).includes(s.idea ?? "")) wrong.push(`${no}: idea must be one that was refused or ignored: ${refused(entries).join(", ") || "there is none, so leave the scene out"}`);
    if (s.kind === "interview" && (!s.text || !s.lines.length)) wrong.push(`${no}: needs text (the name) and lines (what they say)`);
    if ((s.kind === "title" || s.kind === "card") && !s.text) wrong.push(`${no}: needs text`);
  });
  if (scenes.filter((s) => s.kind === "drawing").length !== 1) wrong.push("there must be exactly one drawing scene");
  if (refused(entries).length && !scenes.some((s) => s.kind === "deleted")) wrong.push(`a deleted scene is missing. Ideas that were refused or ignored: ${refused(entries).join(", ")}`);
  const failed = failures(entries), near = (n: number) =>
    scenes.some((s) => s.kind === "clip" && s.at !== undefined && ticks.has(s.at) && Math.abs(ticks.get(s.at)! - ticks.get(n)!) < 360);
  if (failed.length && !failed.some(near)) wrong.push(`a clip of a failure is missing. The character failed at ${failed.map((n) => `#${n}`).join(", ")}`);
  if (long < 45 || long > 95) wrong.push(`the film is ${Math.round(long)} seconds long. It must be 45 to 90, so ${long < 45 ? "add a scene, or seconds" : "shorten the lines or cut a scene"}`);
  return wrong;
}
