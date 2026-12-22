// Replays a stored session twice and checks that both give the same frames.
// Usage: npm run replay -- .trip/<session-id>/events.jsonl
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { drawWorld } from "../src/engine/render.ts";
import { type Entry, replay } from "../src/engine/session.ts";
import { createSandbox } from "../src/sandbox/index.ts";
import { recorder } from "../test/recorder.ts";

/** The runs in a log file. Every page load is a run. Lines from the server itself have no run. */
export function readRuns(file: string) {
  const runs = new Map<string, Entry[]>();
  for (const line of readFileSync(file, "utf8").trim().split("\n")) {
    const { at, ...e } = JSON.parse(line);
    if (e.run) runs.set(e.run, [...(runs.get(e.run) ?? []), e]);
  }
  return [...runs.values()];
}

const sandbox = await createSandbox();

export function fingerprint(entries: Entry[]) {
  const { pen, take } = recorder(), hash = createHash("sha256");
  const { session } = replay(entries, (w) => {
    drawWorld(pen, w);
    hash.update(take().join("\n"));
  }, sandbox);
  return { hash: hash.digest("hex"), session };
}

if (import.meta.main) {
  for (const run of readRuns(process.argv[2])) {
    const a = fingerprint(run), b = fingerprint(run);
    console.log(`${run[0].run}: ${a.session.tick} frames, ${(a.session.world.T).toFixed(1)} s, ${a.hash === b.hash ? "identical" : "DIFFERENT"} ${a.hash.slice(0, 12)}`);
    if (a.hash !== b.hash) process.exitCode = 1;
  }
}
