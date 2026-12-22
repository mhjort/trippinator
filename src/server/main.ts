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
import { type View, VIEWS } from "../engine/picture.ts";
import { COLOUR_NAMES } from "../engine/render.ts";
import { EMOTES, type Input, type WorldEvent } from "../engine/world.ts";
import { curve } from "../engine/geometry.ts";
import { type Mood, MOODS } from "../engine/pages.ts";
import type { Proposal, Sandbox } from "../engine/script.ts";
import type { Entry as LogEntry } from "../engine/session.ts";
import { createSandbox } from "../sandbox/index.ts";
import { Proposals } from "./proposals.ts";
import { rehearse, type Tape } from "./rehearse.ts";
import { KINDS, Story } from "./story.ts";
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
      "Follow the trip:start skill when you answer.",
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

const story = new Story(join(sessionDir, "world.json"));
const proposals = new Proposals(join(sessionDir, "proposals"));
let sandbox: Promise<Sandbox> | null = null;

/** World events that are worth the agent's attention. Strokes and thunder are not. */
const MOVES: WorldEvent["type"][] = ["character_born", "object_drawn", "proposal_accepted", "proposal_refused", "proposal_undone", "human_spoke", "human_went_quiet", "started_over", "treasure_found", "goal_reached", "proposal_ignored", "proposal_broke", "human_changed_character", "human_changed_object", "human_turned_page"];

async function passOn({ type, id: proposal, ...detail }: WorldEvent) {
  proposals.heard({ type, id: proposal, ...detail });
  if (!MOVES.includes(type)) return;
  const move: Move = { id: nextMove++, kind: type, detail: proposal ? { proposal, ...detail } : detail };
  sentAt.set(move.id, record({ kind: "move", author: "human", move, transport: link.transport }));
  await link.notifyAgent(move);
}

// ---- the browser's side

const Entry = z.looseObject({ run: z.string(), n: z.number().int(), tick: z.number().int(), kind: z.enum(["start", "input", "event", "tick"]) });
const Picture = z.object({ type: z.literal("picture"), id: z.number(), png: z.string(), summary: z.unknown() });
const FromPage = z.discriminatedUnion("type", [z.object({ type: z.literal("log"), entries: z.array(Entry) }), Picture]);

const live = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
/** The log of the page in front, for rehearsals. */
let frontLog: LogEntry[] = [];
/** Last entry stored per run. A page resends what was not confirmed when it reconnects. */
const stored = new Map<string, number>();

/** The page the person used last. */
let front: WebSocket | null = null;
const wanted = new Map<number, (picture: z.infer<typeof Picture>) => void>();
let nextPicture = 1;

function openPage() {
  if (front?.readyState !== 1) throw new Error("The canvas is not open in a browser. Give the human the address again.");
  return front;
}
const doOnPage = (...inputs: Input[]) => openPage().send(JSON.stringify({ type: "do", inputs }));

function takePicture(want: { view: View } | { tapes: Tape[]; size: [number, number] }) {
  const id = nextPicture++, from = openPage();
  return new Promise<z.infer<typeof Picture>>((resolve, reject) => {
    const timer = setTimeout(() => {
      wanted.delete(id);
      reject(new Error("The page did not answer."));
    }, 5000);
    wanted.set(id, (picture) => {
      clearTimeout(timer);
      wanted.delete(id);
      resolve(picture);
    });
    from.send(JSON.stringify({ type: "look", id, ...want }));
  });
}

live.on("connection", (socket: WebSocket) => {
  front = socket;
  socket.on("error", () => socket.close());
  socket.on("message", async (data) => {
    let message;
    try {
      message = FromPage.parse(JSON.parse(String(data)));
    } catch {
      return socket.close(1008, "not a log");
    }
    if (message.type === "picture") return wanted.get(message.id)?.(message);
    if (message.entries.some((e) => e.kind === "input" && e.author === "human")) front = socket;
    const fresh = message.entries.filter((e) => e.n > (stored.get(e.run) ?? -1) && stored.set(e.run, e.n));
    if (fresh.length) record(...fresh);
    for (const e of fresh as unknown as LogEntry[]) {
      if (e.kind === "start") frontLog = [];
      if (e.kind !== "tick" && (e.kind === "start" || e.run === frontLog[0]?.run)) frontLog.push(e);
    }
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
      `default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data:; ` +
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

/** Loaded from the start. Otherwise the agent has to guess the parameters, or spend seconds looking them up. */
const _meta = { "anthropic/alwaysLoad": true };

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

mcp.registerTool(
  "open_canvas",
  {
    _meta,
    description: "Start the trip and return the local address of the canvas.",
    inputSchema: z.strictObject({ transport: z.enum(["monitor", "channel", "wait"]).default("monitor") }),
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

const Colour = z.enum(COLOUR_NAMES).describe("ink is dark by day and light at night. black stays black: use it on white, gold and other fills, such as pupils.");
const filled = z.boolean().default(false).describe("Fill the closed shape with its colour. Draw an ink outline after it if it needs one.");
const round = z.boolean().default(false).describe("Bend smoothly through the points. For everything soft or round: balls, bubbles, clouds, moons, leaves, waves, animals. 6 to 8 points make a circle. Without it, corners are sharp.");
const pointsOf = (s: { round: boolean; points: [number, number][] }) => (s.round ? curve(s.points) : s.points);

mcp.registerTool(
  "look",
  {
    _meta,
    description:
      "See the canvas. character: the person's own drawing, large. object: the newest object. " +
      "scene: everything as it is now. rig: the character with numbered strokes, coloured by the part each is taken for.",
    inputSchema: z.strictObject({ view: z.enum(VIEWS) }),
  },
  async ({ view }) => {
    const { png, summary } = await takePicture({ view });
    const dir = join(sessionDir, "snapshots");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `${String(nextPicture - 1).padStart(3, "0")}-${view}.png`);
    writeFileSync(path, Buffer.from(png, "base64"));
    record({ kind: "look", author: "agent", view, path });
    return {
      content: [
        { type: "image" as const, data: png, mimeType: "image/png" },
        { type: "text" as const, text: `${JSON.stringify(summary)}\n${story}\n${proposals}\nsaved as ${path}` },
      ],
    };
  },
);

mcp.registerTool(
  "say",
  {
    _meta,
    description: "Show your line on the canvas. Under 15 words. Give move_id when it answers a move.",
    inputSchema: z.strictObject({ line: z.string().max(160).regex(/\p{L}/u, "A line needs words. If you have nothing to say, do not call this."), move_id: z.number().int().optional() }),
  },
  async ({ move_id, line }) => {
    const start = move_id === undefined ? undefined : sentAt.get(move_id);
    if (move_id !== undefined && start === undefined) return { ...text(`No move with id ${move_id}.`), isError: true };
    doOnPage({ type: "say", line });
    record({ kind: "say", author: "agent", id: move_id, line, ...(start && { delayMs: Date.now() - start }) });
    return text("shown");
  },
);

mcp.registerTool(
  "act",
  {
    _meta,
    description:
      "Make a small instant change. Any combination of: name the character, move it, show a feeling above its head, " +
      "or drop something you draw into the world.",
    inputSchema: z.strictObject({
      name: z.string().max(24).optional(),
      move: z.enum(["walk", "stand", "dance", "panic", "jump", "turn"]).optional(),
      emote: z.enum(EMOTES).optional(),
      drop: z
        .strictObject({
          strokes: z
            .array(z.strictObject({ colour: Colour.default("ink"), filled, round, points: z.array(z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)])).min(2).max(40) }))
            .min(1).max(10)
            .describe("Your drawing as lines through points. x runs 0 to 100 left to right, y 0 at the top to 100 at the ground."),
          size: z.number().min(20).max(200).default(80).describe("Width and height of the drawing area in pixels. The character is about 250 tall."),
          where: z.enum(["ahead", "behind"]).default("ahead"),
          count: z.number().int().min(1).max(8).default(1).describe("How many of it, spread along the way."),
          treasure: z.boolean().default(false).describe("The character picks it up when it gets there, and it counts towards the goal."),
        })
        .optional(),
    }),
  },
  async ({ name, move, emote, drop }) => {
    const inputs: Input[] = [];
    if (name !== undefined) inputs.push({ type: "name", name });
    if (move) inputs.push({ type: "move_hero", move });
    if (emote) inputs.push({ type: "emote", emote });
    if (drop) {
      const strokes = drop.strokes.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, p: pointsOf(s) }));
      inputs.push({ type: "drop", strokes, size: drop.size, where: drop.where, count: drop.count, treasure: drop.treasure });
    }
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs);
    return text("done");
  },
);

const Part = z.enum(["body", "leg", "arm", "hair"]);
const percent = z.number().min(-15).max(115);

mcp.registerTool(
  "change_character",
  {
    _meta,
    description:
      "Change the character's body when the human asks for it: draw on it, recolour it, erase parts, or make it bigger or smaller. Any combination.",
    inputSchema: z.strictObject({
      draw: z
        .array(
          z.strictObject({
            colour: Colour.default("ink"),
            filled,
            round,
            part: Part.default("body").describe("body stays still (eyes, mouth, clothes), leg steps, arm swings, hair sways (tail, ears, hair)."),
            points: z.array(z.tuple([percent, percent])).min(1).max(40),
          }),
        )
        .max(16).optional()
        .describe("Lines through points, placed on the picture from look character: x 0 left to 100 right, y 0 top to 100 bottom. Repeat the first point to close a shape."),
      recolour: z.strictObject({ colour: Colour, inside: z.boolean().default(false).describe("Colour the area inside closed lines instead of the lines. Give the stroke numbers."), strokes: z.array(z.number().int()).optional().describe("Numbers from look rig. Leave out for everything.") }).optional(),
      erase: z.array(z.number().int()).optional().describe("Numbers from look rig."),
      size: z.number().min(0.3).max(2).optional().describe("1 is as drawn."),
    }),
  },
  async ({ draw, recolour, erase, size }) => {
    const inputs: Input[] = [];
    if (erase) inputs.push({ type: "erase", strokes: erase });
    if (recolour) inputs.push({ type: "recolour", c: Colour.options.indexOf(recolour.colour), strokes: recolour.strokes, inside: recolour.inside });
    if (draw) inputs.push({ type: "draw_on", strokes: draw.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, part: s.part, p: pointsOf(s) })) });
    if (size) inputs.push({ type: "resize_hero", size });
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs);
    return text("done");
  },
);

const Switch = z.enum(["night", "rain", "float", "hat", "mate", "egg"]);

const line = z.string().max(160).regex(/\p{L}/u, "It needs words.");
const across = z.number().min(-5).max(105), down = z.number().min(-5).max(72);

mcp.registerTool(
  "turn_page",
  {
    _meta,
    description:
      "Turn to a new page of the storybook, with a place that you draw. The character comes along; the objects and ideas of the old page stay there. " +
      "With here, draw the place on the page that is open, for example after the human turned to an empty one.",
    inputSchema: z.strictObject({
      text: line.describe("The first line of the page, under 15 words. It is shown like say."),
      move_id: z.number().int().optional().describe("The move this answers."),
      mood: z.enum(Object.keys(MOODS) as [Mood, ...Mood[]]).describe("Colours of the air and the ground. night, deep, cave and space are dark, and ink is light there."),
      backdrop: z
        .array(z.strictObject({ colour: Colour.default("ink"), filled, round, width: z.number().min(0.4).max(4).default(1), points: z.array(z.tuple([across, down])).min(2).max(40) }))
        .min(1).max(40)
        .describe(
          "The place, from back to front, as lines through points. x runs 0 to 100 across, y 0 at the top to 56 at the ground; 57 to 66 is below ground. " +
            "Both units are equally long, so a circle stays round. Large shapes, filled first and then outlined. Leave the middle and y under 14 calm.",
        ),
      sun: z.boolean().default(false).describe("Is the sun in the sky? Not indoors or under water."),
      character: z
        .strictObject({
          at: z.number().min(8).max(92).default(35).describe("Where it stands, 0 to 100 across."),
          size: z.number().min(0.25).max(1.4).default(1).describe("Small makes the place feel huge."),
          doing: z.enum(["walk", "stand", "dance", "panic", "away"]).default("walk").describe("away: it is not on this page."),
        })
        .prefault({}),
      bring: z.array(z.string()).default([]).describe("What is switched on and comes along, such as p6 or hat."),
      here: z.boolean().default(false),
    }),
  },
  async ({ text: words, move_id, mood, backdrop, sun, character, bring, here }) => {
    const start = move_id === undefined ? undefined : sentAt.get(move_id);
    const strokes = backdrop.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, s: s.width, p: pointsOf(s) }));
    doOnPage({ type: "page", text: words, scene: { mood, sun, backdrop: strokes, hero: character }, bring, here });
    record({ kind: "say", author: "agent", id: move_id, line: words, page: true, ...(start && { delayMs: Date.now() - start }) });
    return text(here ? "drawn" : "turned");
  },
);

mcp.registerTool(
  "change_world",
  {
    _meta,
    description:
      "Set a goal that stays on screen, or switch things on and off when the human asks: night (or day, if it is dark), rain (a small cloud that follows), " +
      "float (low gravity), hat, mate (a small friend), egg (the sun lays one, a bird hatches).",
    inputSchema: z.strictObject({
      goal: z.string().max(40).optional().describe('A few words, such as "Find the gold". Empty removes it. Then drop treasure, or there is nothing to find.'),
      switch_on: z.array(Switch).default([]),
      switch_off: z.array(z.string()).default([]).describe("Any of the same, or the id of a proposal that is on, such as p2."),
    }),
  },
  async ({ goal, switch_on, switch_off }) => {
    const inputs: Input[] = [
      ...(goal === undefined ? [] : [{ type: "goal" as const, text: goal }]),
      ...switch_off.map((id) => ({ type: "switch" as const, id, on: false })),
      ...switch_on.map((id) => ({ type: "switch" as const, id, on: true })),
    ];
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs);
    return text("done");
  },
);

mcp.registerTool(
  "fix_rig",
  {
    _meta,
    description: "Correct which strokes are body, legs, arms, or hair (anything that sways, such as tails and ears). Look at the rig view first for the numbers.",
    inputSchema: z.strictObject({
      changes: z.array(z.strictObject({ stroke: z.number().int().min(1), part: Part })).min(1),
    }),
  },
  async ({ changes }) => {
    doOnPage({ type: "fix_rig", changes });
    return text("fixed");
  },
);

mcp.registerTool(
  "update_world",
  {
    _meta,
    description: "Remember what is now true in the story, one short sentence per fact. thread: something left open that can come back later.",
    inputSchema: z.strictObject({
      add: z.array(z.strictObject({ kind: z.enum(KINDS), text: z.string().max(200) })).default([]),
      remove: z.array(z.number().int()).default([]).describe("Numbers of facts that are no longer true."),
    }),
  },
  async ({ add, remove }) => {
    if (!add.length && !remove.length) return { ...text("Nothing to change."), isError: true };
    story.update(add, remove);
    record({ kind: "story", author: "agent", add, remove, revision: story.revision });
    return text(String(story));
  },
);

const tryOut = async (p: Proposal) => rehearse(frontLog, p, await (sandbox ??= createSandbox()));

mcp.registerTool(
  "submit_proposal",
  {
    _meta,
    description: "For proposer agents: hand in a finished idea with its code. It is rehearsed in a hidden copy of the world. Returns what went wrong, or a picture of it.",
    inputSchema: z.strictObject({
      pitch: z.string().min(5).max(60).describe("One line the human reads before saying yes. Under 60 characters."),
      anchor: z.enum(["hero", "sky", "ahead", "behind"]).describe("Where the pitch appears, close to where the ghost is."),
      uses: z.array(z.string()).default([]).describe("Characters, objects and facts of the story it builds on."),
      code: z.string().max(12_000),
      replaces: z.string().optional().describe("The id of your own earlier version."),
    }),
  },
  async ({ pitch, anchor, uses, code, replaces }) => {
    const old = replaces ? proposals.get(replaces) : undefined;
    if (old && old.status !== "waiting") return { ...text(`${old.id} is already ${old.status}; leave it.`), isError: true };
    if (!old && proposals.waiting().length >= 4) return { ...text("Enough ideas are waiting. Stop here."), isError: true };
    const proposal = { id: proposals.nextId(), pitch, anchor, code };
    const { problem, pictures, size } = await tryOut(proposal);
    record({ kind: "rehearsal", author: "agent", id: proposal.id, pitch, problem: problem ?? null });
    if (problem) return { ...text(`Rejected: ${problem}`), isError: true };
    const { png } = await takePicture({ tapes: pictures, size });
    if (old) proposals.mark(old, "dropped");
    proposals.keep({ ...proposal, uses, basedOn: story.revision, status: "waiting" }, Buffer.from(png, "base64"));
    return {
      content: [
        { type: "image" as const, data: png, mimeType: "image/png" },
        { type: "text" as const, text: `${proposal.id} works and is waiting. Left: the ghost before the yes. Right: two seconds after it.` },
      ],
    };
  },
);

mcp.registerTool(
  "offer_proposal",
  {
    _meta,
    description: "Show one waiting proposal to the human as a ghost with a yes and a no. The canvas picks a quiet moment. With asked, it is switched on at once.",
    inputSchema: z.strictObject({
      id: z.string(),
      pitch: z.string().min(5).max(60).optional().describe("Better words for it, if you have them."),
      asked: z.boolean().default(false).describe("Only when the human asked for exactly this."),
    }),
  },
  async ({ id, pitch, asked }) => {
    const p = proposals.get(id);
    if (p?.status !== "waiting") return { ...text(`${id} is not waiting.\n${proposals}`), isError: true };
    // The world may have changed since it was written.
    const { problem } = await tryOut(p);
    if (problem) {
      proposals.mark(p, "dropped");
      return { ...text(`${id} no longer works (${problem}). Dropped.`), isError: true };
    }
    if (pitch) p.pitch = pitch;
    doOnPage({ type: "offer", proposal: { id, pitch: p.pitch, anchor: p.anchor, code: p.code }, asked });
    proposals.mark(p, asked ? "accepted" : "offered");
    return text(`${asked ? "switched on" : "offered"}; ${proposals.waiting().length} more waiting`);
  },
);

mcp.registerTool(
  "wait_for_move",
  { _meta, description: "Only for the wait transport: block until the human makes a move, or a few minutes pass." },
  async ({ signal }) => {
    const moves = await link.wait(WAIT_MS, signal);
    return text(moves.length ? moves.map(describe).join("\n") : "No move yet. Call again.");
  },
);

process.stdin.on("end", () => process.exit(0));
void mcp.connect(new StdioServerTransport());
