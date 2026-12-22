// Pretends to draw objects in the running trip and times the agent's answers.
// Usage: node scripts/bench.mjs [projectDir] [clicks=10] [idleSeconds=5]
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir = ".", clicks = "10", idle = "5"] = process.argv.slice(2);
const { address, sessionDir, transport } = JSON.parse(readFileSync(join(dir, ".trip", "current.json"), "utf8"));
const url = new URL(address);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const events = () => readFileSync(join(sessionDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

const run = `bench-${Date.now()}`;
const socket = new WebSocket(`${url.origin.replace("http", "ws")}/live${url.search}`);
await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
const acks = [];
socket.onmessage = ({ data }) => JSON.parse(data).type === "ack" && acks.shift()?.();

const delays = [];
let missed = 0;
for (let i = 0; i < Number(clicks); i++) {
  await sleep(Number(idle)); // let the agent finish its turn, so every click meets an idle session
  const event = { type: "object_drawn", strokes: 1, width: 60 + i, height: 40 };
  const stored = new Promise((resolve) => acks.push(resolve));
  socket.send(JSON.stringify({ type: "log", entries: [{ run, n: i, tick: i, kind: "event", author: "world", event }] }));
  await stored;
  await sleep(0.05);
  const { id } = events().findLast((e) => e.kind === "move").move;
  let answer;
  for (const end = Date.now() + 30_000; !answer && Date.now() < end; await sleep(0.1))
    answer = events().find((e) => e.kind === "say" && e.id === id);
  if (answer) delays.push(answer.delayMs);
  else if (++missed === 2) break; // the transport is not working; do not wait for all ten
}
const sorted = [...delays].sort((a, b) => a - b);
const mid = sorted.length / 2;
const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
console.log(JSON.stringify({ transport, delays, missed, median, min: sorted[0], max: sorted.at(-1) }));
socket.close();
