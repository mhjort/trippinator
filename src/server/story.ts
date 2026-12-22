import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const KINDS = ["character", "place", "rule", "joke", "thread"] as const;
export type Kind = (typeof KINDS)[number];

/** What is true in this world. Only the main agent changes it. Kept as world.json. */
export class Story {
  revision = 0;
  private facts: { id: number; kind: Kind; text: string; since: number }[] = [];
  private nextId = 1;
  private file: string;

  constructor(file: string) {
    this.file = file;
  }

  update(add: { kind: Kind; text: string }[], remove: number[]) {
    this.facts = this.facts.filter((f) => !remove.includes(f.id));
    this.revision++;
    for (const f of add) this.facts.push({ id: this.nextId++, ...f, since: this.revision });
    this.save();
  }
  private save() {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ revision: this.revision, facts: this.facts }, null, 2));
  }

  /** What was true at a place in the log. Numbers of facts are never used twice. */
  private kept: { run: string; n: number; facts: Story["facts"] }[] = [];
  keepAt(run: string, n: number) {
    this.kept.push({ run, n, facts: this.facts });
  }
  /** After the person has taken something back: the facts as the entries of this version knew them. */
  backTo(way: { run: string; n: number }[]) {
    const there = new Set(way.map((e) => `${e.run} ${e.n}`)), last = this.kept.findLast((k) => there.has(`${k.run} ${k.n}`));
    // What was known before this page was opened stays.
    this.facts = last?.facts ?? this.kept.findLast((k) => k.run !== way[0]?.run)?.facts ?? [];
    this.revision++;
    this.save();
  }

  toString() {
    const facts = this.facts.map((f) => `${f.id}. ${f.kind}: ${f.text}`);
    return `story, revision ${this.revision}\n${facts.join("\n") || "(nothing yet)"}`;
  }
}
