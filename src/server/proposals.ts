import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Proposal } from "../engine/script.ts";
import type { WorldEvent } from "../engine/world.ts";

type Status = "waiting" | "offered" | "accepted" | "refused" | "undone" | "ignored" | "broke" | "retired" | "dropped";
export interface Kept extends Proposal {
  status: Status;
  /** Story revision it was written for. */
  basedOn: number;
  uses: string[];
}

/** Every proposal of the session, refused ones included. They are the agent's lesson in taste, and the film's deleted scenes. */
export class Proposals {
  private all: Kept[] = [];
  private dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  nextId = () => `p${this.all.length + 1}`;
  get = (id: string) => this.all.find((p) => p.id === id);
  waiting = () => this.all.filter((p) => p.status === "waiting");

  keep(p: Kept, picture?: Buffer) {
    this.all.push(p);
    this.save(p);
    if (picture) writeFileSync(join(this.dir, p.id, "preview.png"), picture);
  }
  mark(p: Kept, status: Status) {
    p.status = status;
    this.save(p);
  }

  /** The person has answered, or something happened to it. */
  heard(e: WorldEvent) {
    if (e.type === "started_over") for (const p of this.all) if (p.status === "waiting" || p.status === "offered") this.mark(p, "dropped");
    const p = this.get(String(e.id)), status = /^proposal_(accepted|refused|undone|ignored|broke|retired)$/.exec(e.type)?.[1];
    if (p && status) this.mark(p, status as Status);
  }

  /** The person has gone to another version of the story. An idea that was not on stage there can be offered again. */
  backTo(events: WorldEvent[]) {
    for (const p of this.all) {
      if (!["offered", "accepted", "undone", "retired"].includes(p.status)) continue;
      const last = events.findLast((e) => e.id === p.id && /^proposal_(offered|accepted|undone|retired)$/.test(e.type));
      const status = (last?.type.slice(9) ?? "waiting") as Status;
      if (status !== p.status) this.mark(p, status);
    }
  }

  private save(p: Kept) {
    const dir = join(this.dir, p.id), { code, ...rest } = p;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "proposal.json"), JSON.stringify(rest, null, 2));
    writeFileSync(join(dir, "code.js"), code);
  }

  toString() {
    if (!this.all.length) return "ideas so far: none";
    return `ideas so far\n${this.all.map((p) => `${p.id} ${p.status}: ${p.pitch}`).join("\n")}`;
  }
}
