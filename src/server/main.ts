import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { type WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import page from "../../build/index.html";
import type { WorldEvent } from "../engine/world.ts";
import { AgentLink, describe, type Move } from "./transport.ts";

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const sessionId = new Date().toISOString().replace(/[:.]/g, "-") + "-" + process.pid;
const sessionDir = join(projectDir, ".trip", sessionId);
const token = randomBytes(24).toString("hex");
const WAIT_MS = 240_000;

const mcp = new McpServer(
  { name: "canvas", version: "0.0.1" },
  {
    capabilities: { experimental: { "claude/channel": {} } },
    instructions:
      "trippinator canvas. Human moves may arrive as <channel> events with a move id. " +
      "Answer each one by calling say once with that id and a playful line of under 15 words.",
  },
);

const link = new AgentLink(projectDir, (move) =>
  mcp.server.notification({
    method: "notifications/claude/channel",
    params: {
      content: describe(move),
      meta: { move_id: String(move.id), kind: move.kind },
    },
  } as never),
);

// ---- event log

const sentAt = new Map<number, number>();
let nextMove = 1;

function record(...entries: object[]) {
  const at = Date.now();
  mkdirSync(sessionDir, { recursive: true });
  appendFileSync(join(sessionDir, "events.jsonl"), entries.map((e) => JSON.stringify({ at, ...e }) + "\n").join(""));
  return at;
}

/** World events that are worth the agent's attention. Strokes and thunder are not. */
const MOVES: WorldEvent["type"][] = ["character_born", "object_drawn", "proposal_accepted", "proposal_refused", "proposal_undone"];

async function passOn({ type, id: proposal, ...detail }: WorldEvent) {
  if (!MOVES.includes(type)) return;
  const move: Move = { id: nextMove++, kind: type, detail: proposal ? { proposal, ...detail } : detail };
  sentAt.set(move.id, record({ kind: "move", author: "human", move, transport: link.transport }));
  await link.notifyAgent(move);
}

// ---- the browser's side

const Entry = z.looseObject({ run: z.string(), n: z.number().int(), tick: z.number().int(), kind: z.enum(["start", "input", "event", "tick"]) });
const FromPage = z.object({ type: z.literal("log"), entries: z.array(Entry) });

const live = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
/** Last entry stored per run. A page resends what was not confirmed when it reconnects. */
const stored = new Map<string, number>();

live.on("connection", (socket: WebSocket) => {
  socket.on("error", () => socket.close());
  socket.on("message", async (data) => {
    let message;
    try {
      message = FromPage.parse(JSON.parse(String(data)));
    } catch {
      return socket.close(1008, "not a log");
    }
    const fresh = message.entries.filter((e) => e.n > (stored.get(e.run) ?? -1) && stored.set(e.run, e.n));
    if (fresh.length) record(...fresh);
    const last = message.entries.at(-1);
    if (last) socket.send(JSON.stringify({ type: "ack", n: last.n }));
    for (const e of fresh) if (e.kind === "event") await passOn(e.event as WorldEvent);
  });
});

// ---- web server: loopback only, token required, Host and Origin checked

let origin = "";

function allowed(req: IncomingMessage, url: URL) {
  if (`http://${req.headers.host}` !== origin) return false;
  if (req.headers.origin && req.headers.origin !== origin) return false;
  return url.searchParams.get("token") === token;
}

const web = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (!allowed(req, url)) return res.writeHead(403).end("forbidden");
  if (req.method !== "GET" || url.pathname !== "/") return res.writeHead(404).end();
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "content-security-policy":
      `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; ` +
      `connect-src ${origin.replace("http", "ws")}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  res.end(page);
});

web.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (!allowed(req, url) || url.pathname !== "/live") return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  live.handleUpgrade(req, socket, head, (ws) => live.emit("connection", ws, req));
});

const listening = new Promise<void>((resolve, reject) => {
  web.once("error", reject);
  web.listen(0, "127.0.0.1", () => {
    origin = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
    resolve();
  });
});

// ---- tools

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

mcp.registerTool(
  "open_canvas",
  {
    description: "Start the trip and return the local address of the canvas.",
    inputSchema: { transport: z.enum(["monitor", "channel", "wait"]).default("monitor") },
  },
  async ({ transport }) => {
    await listening;
    link.start(transport);
    record({ kind: "open", author: "agent", transport });
    const address = `${origin}/?token=${token}`;
    writeFileSync(join(projectDir, ".trip", "current.json"), JSON.stringify({ address, sessionDir, transport }), {
      mode: 0o600,
    });
    return text(address);
  },
);

mcp.registerTool(
  "say",
  {
    description: "Show a line on the canvas, in answer to one move.",
    inputSchema: { move_id: z.number().int(), line: z.string().max(200) },
  },
  async ({ move_id, line }) => {
    const start = sentAt.get(move_id);
    if (start === undefined) return { ...text(`No move with id ${move_id}.`), isError: true };
    record({ kind: "say", author: "agent", id: move_id, line, delayMs: Date.now() - start });
    for (const page of live.clients) page.send(JSON.stringify({ type: "say", line }));
    return text("shown");
  },
);

mcp.registerTool(
  "wait_for_move",
  { description: "Only for the wait transport: block until the human makes a move, or a few minutes pass." },
  async ({ signal }) => {
    const moves = await link.wait(WAIT_MS, signal);
    return text(moves.length ? moves.map(describe).join("\n") : "No move yet. Call again.");
  },
);

process.stdin.on("end", () => process.exit(0));
void mcp.connect(new StdioServerTransport());
