// Checks the plumbing without Claude: every transport delivers a move, and the web server refuses strangers.
// Usage: npm run smoke
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const dist = join(import.meta.dirname, "..", "dist");
const until = async (check) => {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (check()) return;
  throw new Error("timed out");
};
const status = (url, options = {}) =>
  new Promise((resolve, reject) =>
    request(url, options, (res) => (res.resume(), resolve(res.statusCode))).on("error", reject).end());

async function trip(transport, check) {
  const dir = mkdtempSync(join(tmpdir(), "trip-smoke-"));
  const client = new Client({ name: "smoke", version: "0" });
  const pushed = [];
  client.fallbackNotificationHandler = async (n) => void pushed.push(n);
  let monitor;
  try {
    await client.connect(new StdioClientTransport({
      command: "node", args: [join(dist, "main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    }));
    const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
    let printed = "";
    monitor = spawn("node", [join(dist, "monitor.cjs"), dir]);
    monitor.stdout.on("data", (d) => (printed += d));
    const url = new URL(await call("open_canvas", { transport }));
    const socket = new WebSocket(`${url.origin.replace("http", "ws")}/live${url.search}`);
    await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
    const heard = [];
    socket.onmessage = ({ data }) => heard.push(JSON.parse(data));
    // Sent twice, as after a reconnect. It must count once.
    const entry = { run: "smoke", n: 0, tick: 1, kind: "event", author: "world", event: { type: "object_drawn", strokes: 2 } };
    const poke = () => [1, 2].forEach(() => socket.send(JSON.stringify({ type: "log", entries: [entry] })));
    await check({ url, call, poke, pushed, printed: () => printed });
    assert.equal(await call("say", { move_id: 1, line: "boing" }), "shown");
    await until(() => heard.some((m) => m.type === "do" && m.inputs[0].line === "boing"));
    assert.match(await call("say", { move_id: 2, line: "twice?" }), /No move/, "a resent entry must not count twice");
    socket.close();
    console.log("ok", transport);
  } finally {
    monitor?.kill();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function orphan() {
  // The trailing `:` keeps the shell alive as the parent, as in Claude Code.
  const shell = spawn("sh", ["-c", `node "${join(dist, "monitor.cjs")}" "${tmpdir()}/trip-none" & echo $!; wait; :`]);
  const pid = await new Promise((r) => shell.stdout.once("data", (d) => r(Number(d))));
  const alive = () => { try { return process.kill(pid, 0); } catch { return false; } };
  await new Promise((r) => setTimeout(r, 500));
  assert(alive());
  shell.kill("SIGKILL");
  await until(() => !alive());
  console.log("ok monitor stops with its session");
}

await Promise.all([
  orphan(),
  trip("monitor", async ({ poke, printed }) => {
    await poke();
    await until(() => printed() === "move id=1 kind=object_drawn strokes=2\n");
  }),
  trip("channel", async ({ poke, pushed }) => {
    await poke();
    await until(() => pushed.length === 1);
    assert.equal(pushed[0].method, "notifications/claude/channel");
    assert.deepEqual(pushed[0].params.meta, { move_id: "1", kind: "object_drawn" });
  }),
  trip("wait", async ({ url, call, poke }) => {
    const waiting = call("wait_for_move");
    await poke();
    assert.equal(await waiting, "move id=1 kind=object_drawn strokes=2");
    assert.equal(await status(url), 200);
    assert.equal(await status(url.origin), 403, "no token");
    assert.equal(await status(url, { headers: { host: "evil.example" } }), 403, "wrong Host");
    const upgrade = (search, origin) => status(`${url.origin}/live${search}`, {
      headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "AAAAAAAAAAAAAAAAAAAAAA==", ...(origin && { origin }) },
    });
    assert.equal(await upgrade("", url.origin), 403, "socket without token");
    assert.equal(await upgrade(url.search, "https://evil.example"), 403, "socket from another site");
  }),
]);
