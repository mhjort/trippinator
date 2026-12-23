// How busy is a story? Per page: how often the agent speaks, how much is going on, and how much stands about.
// Usage: node scripts/pace.ts <events.jsonl> [...]
import { readFileSync } from "node:fs";
import { longest } from "../src/film/material.ts";
import { type Entry, replay } from "../src/engine/session.ts";
import { ScriptIdea } from "../src/engine/script.ts";
import type { World } from "../src/engine/world.ts";
import { createSandbox } from "../src/sandbox/index.ts";

/** Lines that answer the person come at once. The others can wait. */
const PERSON = /^(human_(spoke|changed|looked|turned|took|brought)|object_drawn|character_born|proposal_(accepted|refused))/;
/** What the agent has put on the page. Several treasures are one thing to look for. */
const things = (w: World) => {
  const own = w.props.filter((o) => o.by === "agent" && !o.owner);
  return own.filter((o) => !o.treasure).length + Number(own.some((o) => o.treasure)) + w.ideas.filter((p) => p instanceof ScriptIdea && w.on.has(p.id)).length;
};
const middle = (v: number[]) => v.toSorted((a, b) => a - b)[v.length >> 1] ?? NaN;
const sandbox = await createSandbox(), unasked: number[] = [], waits: number[] = [];

for (const file of process.argv.slice(2)) {
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)), entries = longest(lines) as Entry[];
  const kinds = new Map(lines.filter((l) => l.kind === "move").map((l) => [l.move.id, l.move.kind as string]));
  const answers = new Set(lines.filter((l) => l.kind === "say" && PERSON.test(kinds.get(l.id) ?? "")).map((l) => l.line as string));
  waits.push(...lines.flatMap((l) => (l.kind === "say" && l.delayMs && PERSON.test(kinds.get(l.id) ?? "") ? [l.delayMs / 1000] : [])));
  type Row = { page: number; from: number; to: number; gaps: number[]; most: number; sum: number; steps: number; backdrop: number; events: number };
  const rows: Row[] = [];
  let row: Row | null = null, said = "", at = -99;
  const { session } = replay(entries, (w) => {
    if (w.mode !== "live") return;
    if (!row || row.page !== w.at + 1) rows.push((row = { page: w.at + 1, from: w.T, to: w.T, gaps: [], most: 0, sum: 0, steps: 0, backdrop: w.scene?.backdrop.length ?? 0, events: 0 }));
    const n = things(w);
    Object.assign(row, { to: w.T, most: Math.max(row.most, n), sum: row.sum + n, steps: row.steps + 1 });
    if (!w.caption.agent || w.caption.title === said) return;
    said = w.caption.title;
    row.gaps.push(w.T - at);
    if (!answers.has(said) && at > 0) unasked.push(w.T - at);
    at = w.T;
  }, sandbox);
  for (const e of entries) if (e.kind === "event" && /^(thunder|proposal_offered|characters_met|problem_set|object_drawn|treasure_found)$/.test(e.event.type)) {
    const r = rows.findLast((r) => r.from <= e.tick / 60 + 0.05);
    if (r) r.events++;
  }
  console.log(`\n${file.split("/").slice(-4, -1).join("/")}`);
  for (const r of rows) {
    const long = r.to - r.from;
    console.log(`page ${r.page}: ${long.toFixed(0)} s, ${r.gaps.length} lines (closest ${Math.min(...r.gaps).toFixed(1)} s), ${((r.events / long) * 60).toFixed(1)} events a minute, agent's things ${(r.sum / r.steps).toFixed(1)} on average, ${r.most} at most, backdrop ${r.backdrop}`);
  }
  session.world.close();
}
console.log(`\nunasked lines ${unasked.length}: before them ${middle(unasked).toFixed(1)} s in the middle, shortest ${Math.min(...unasked).toFixed(1)} s, under 4 s: ${unasked.filter((t) => t < 4).length}`);
console.log(`answers to the person ${waits.length}: ${middle(waits).toFixed(1)} s in the middle, longest ${Math.max(...waits).toFixed(1)} s`);
