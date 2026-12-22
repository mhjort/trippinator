import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import page from "../canvas/index.html";
import { AgentLink, type Move } from "./transport";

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
      content: `move id=${move.id} kind=${move.kind}`,
      meta: { move_id: String(move.id), kind: move.kind },
    },
  } as never),
);

// ---- event log and browser stream

const browsers = new Set<ServerResponse>();
const sentAt = new Map<number, number>();
let nextMove = 1;

function record(event: { type: string; author: string; [key: string]: unknown }) {
  const entry = { at: Date.now(), ...event };
  mkdirSync(sessionDir, { recursive: true });
  appendFileSync(join(sessionDir, "events.jsonl"), JSON.stringify(entry) + "\n");
  for (const res of browsers) res.write(`data: ${JSON.stringify(entry)}\n\n`);
  return entry;
}

// ---- web server: loopback only, token required, Host and Origin checked

let origin = "";

function allowed(req: IncomingMessage, url: URL) {
  if (`http://${req.headers.host}` !== origin) return false;
  if (req.headers.origin && req.headers.origin !== origin) return false;
  return url.searchParams.get("token") === token;
}

const web = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (!allowed(req, url)) {
    res.writeHead(403).end("forbidden");
  } else if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" }).end(page);
  } else if (req.method === "GET" && url.pathname === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(`data: ${JSON.stringify({ type: "hello", transport: link.transport })}\n\n`);
    browsers.add(res);
    req.on("close", () => browsers.delete(res));
  } else if (req.method === "POST" && url.pathname === "/move") {
    req.resume();
    const move: Move = { id: nextMove++, kind: "poked_the_button" };
    sentAt.set(move.id, record({ type: "move", author: "human", ...move, transport: link.transport }).at);
    await link.notifyAgent(move);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(move));
  } else {
    res.writeHead(404).end();
  }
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
    record({ type: "open", author: "agent", transport });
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
    record({ type: "say", author: "agent", id: move_id, line, delayMs: Date.now() - start });
    return text("shown");
  },
);

mcp.registerTool(
  "wait_for_move",
  { description: "Fallback transport: block until the human makes a move, or a few minutes pass." },
  async ({ signal }) => {
    const moves = await link.wait(WAIT_MS, signal);
    return text(moves.length ? moves.map((m) => `move id=${m.id} kind=${m.kind}`).join("\n") : "No move yet. Call again.");
  },
);

process.stdin.on("end", () => process.exit(0));
void mcp.connect(new StdioServerTransport());
