import type { Stage } from "../engine/pace.ts";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
import { OUTCOMES, USES } from "../engine/problem.ts";
import { STYLE_NOTES, STYLES } from "../engine/styles.ts";
import { DEEDS } from "../engine/beats.ts";
import { FORM_NOTES, FORMS } from "../engine/form.ts";
import { WAYS } from "../engine/gate.ts";
import { PLACES } from "../engine/wishes.ts";
import type { Proposal, Sandbox } from "../engine/script.ts";
import { type Entry as LogEntry, path } from "../engine/session.ts";
import { check, type Film, FILM_LOOKS, filmLength, KINDS as FILM_KINDS, LOOK_NOTES } from "../film/film.ts";
import { longest, material } from "../film/material.ts";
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

const sentAt = new Map<number, number>(), kindOf = new Map<number, string>();
/** Moves in which the person did something and looks for an answer. Everything else can wait for its moment. */
const PERSON = /^(human_(spoke|changed|looked|turned|took|brought)|object_drawn|character_born|proposal_(accepted|refused)|wish_waiting)/;
const answers = (move_id?: number, wish?: number) => wish !== undefined || PERSON.test(kindOf.get(move_id ?? -1) ?? "");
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
const MOVES: WorldEvent["type"][] = ["character_born", "object_drawn", "proposal_accepted", "proposal_refused", "proposal_undone", "human_spoke", "human_went_quiet", "started_over", "treasure_found", "goal_reached", "proposal_ignored", "proposal_broke", "human_changed_character", "human_changed_object", "human_turned_page", "problem_solved", "wish_waiting", "human_looked_closer", "characters_met"];

async function passOn({ type, id: proposal, ...detail }: WorldEvent) {
  proposals.heard({ type, id: proposal, ...detail });
  if (!MOVES.includes(type)) return;
  // The agent has turned this page itself, and must not turn another one.
  if (type === "problem_solved" && detail.how === "door") return;
  const move: Move = { id: nextMove++, kind: type, detail: proposal ? { proposal, ...detail } : detail };
  kindOf.set(move.id, type);
  sentAt.set(move.id, record({ kind: "move", author: "human", move, transport: link.transport }));
  await link.notifyAgent(move);
}

// ---- the browser's side

const Entry = z.looseObject({ run: z.string(), n: z.number().int(), tick: z.number().int(), kind: z.enum(["start", "input", "event", "tick", "rewind"]) });
const Picture = z.object({ type: z.literal("picture"), id: z.number(), png: z.string(), summary: z.unknown() });
const AboutFilm = z.object({ type: z.literal("film"), what: z.enum(["wanted", "seen", "saved"]), cut: z.number().int().optional(), line: z.string().max(200).optional() });
const FromPage = z.discriminatedUnion("type", [AboutFilm, z.object({ type: z.literal("log"), entries: z.array(Entry) }), Picture]);

const live = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
/** The log of the page in front, for rehearsals: only the version that is told now. All of it is in `versions`. */
let frontLog: LogEntry[] = [], versions: LogEntry[] = [];
/** The person has taken something back, and the agent may still be busy with it. Until it answers this move, it can change nothing. */
let takenBack: Move | null = null;

async function rewound(e: Extract<LogEntry, { kind: "rewind" }>) {
  const { back, what, things, page, problem } = e;
  story.backTo(path(versions));
  proposals.backTo(path(versions).flatMap((e) => (e.kind === "event" ? [e.event] : [])));
  const move: Move = {
    id: nextMove++, kind: back ? "human_took_back" : "human_brought_back",
    detail: { what, ...(things.length && { [back ? "things_gone" : "things_back"]: things }), page, ...(problem && { problem }) },
  };
  takenBack = move;
  kindOf.set(move.id, move.kind);
  sentAt.set(move.id, record({ kind: "move", author: "human", move, transport: link.transport }));
  await link.notifyAgent(move);
}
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
/** Work on something that has been taken back must not reach the page any more. */
function notTakenBack() {
  if (takenBack) throw new Error(`Not done, because meanwhile: ${describe(takenBack)}. Forget what you were doing. First answer that with say and move_id ${takenBack.id}, in a message of its own.`);
}
function doOnPage(...inputs: Input[]) {
  notTakenBack();
  openPage().send(JSON.stringify({ type: "do", inputs }));
}

function takePicture(want: { view: View } | { type: "stage" } | { tapes: Tape[]; size: [number, number] } | { type: "sheet"; film: Film; entries: LogEntry[] }, patience = 5000) {
  const id = nextPicture++, from = openPage();
  return new Promise<z.infer<typeof Picture>>((resolve, reject) => {
    const timer = setTimeout(() => {
      wanted.delete(id);
      reject(new Error("The page did not answer."));
    }, patience);
    wanted.set(id, (picture) => {
      clearTimeout(timer);
      wanted.delete(id);
      resolve(picture);
    });
    from.send(JSON.stringify({ type: "look", id, ...want }));
  });
}

/** What is on the page now, and how much more fits. */
const stage = async () => (await takePicture({ type: "stage" }, 2000)).summary as Stage;
/** Why this does not fit on the page, or null. What the person asked for always fits. */
async function noRoom(what: string, many = 1) {
  const s = await stage();
  if (!s.paced || s.room >= many) return null;
  record({ kind: "refused", author: "agent", what, page: s.page });
  return { ...text(`Not done: the page is full, and a reader can follow only so much. The agent's things on it: ${s.things.map((t) => `${t.id} (${t.what})`).join(", ") || "none"}. ` +
    `${s.crowded ? "" : "Room for two. "}Use one of these for what you want to tell, act with clear to let one go, or turn the page. If the human asked for this, give the wish. Silence is fine, too.`), isError: true };
}

// ---- the director

/** What has happened on the open page, and when the director looked last. */
const scene = { page: 1, since: Date.now(), events: 0, checked: false, last: 0, person: Date.now(), agent: 0 };
let note: { text: string; at: number } | null = null;
const directed = process.env.TRIP_DIRECTOR !== "off";
function watchScene(e: LogEntry) {
  if (e.kind === "input") scene[e.author === "human" ? "person" : "agent"] = Date.now();
  if (e.kind === "event" && ["page_turned", "human_turned_page"].includes(e.event.type)) Object.assign(scene, { page: e.event.page, since: Date.now(), events: 0, checked: false });
  if (e.kind === "event" && ["object_drawn", "problem_set", "characters_met", "proposal_accepted", "human_spoke"].includes(e.event.type)) scene.events++;
  if (e.kind === "input" && ["drop", "interact", "offer"].includes(e.input.type)) scene.events++;
}
setInterval(async () => {
  const now = Date.now();
  if (!directed || scene.checked || takenBack || front?.readyState !== 1 || !versions.some(isBorn)) return;
  if (now - scene.since < 25_000 || now - scene.last < 60_000 || now - scene.person < 8000 || now - scene.agent < 4000) return;
  const s = await stage().catch(() => null);
  if (!s?.paced || s.crowded || s.busy || s.page_coming || !s.things.length || (scene.events < 5 && s.room > 0)) return;
  Object.assign(scene, { checked: true, last: now });
  const move: Move = { id: nextMove++, kind: "scene_check", detail: { page: s.page } };
  kindOf.set(move.id, move.kind);
  sentAt.set(move.id, record({ kind: "move", author: "canvas", move, transport: link.transport }));
  await link.notifyAgent(move);
}, 3000).unref();
/** The result of a tool of the storyteller, with what the director wanted it to know. */
function told(value: string) {
  const fresh = note && Date.now() - note.at < 120_000 ? `\nA note from the director, for you only: ${note.text}` : "";
  note = null;
  return text(value + fresh);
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
    if (message.type === "film") {
      const { what, cut, line } = message, move: Move = { id: nextMove++, kind: `film_${what}`, detail: { ...(cut && { scenes_cut: cut }), ...(line && { line }) } };
      sentAt.set(move.id, record({ kind: "move", author: "human", move, transport: link.transport }));
      return void (await link.notifyAgent(move));
    }
    if (message.type === "picture") return wanted.get(message.id)?.(message);
    if (message.entries.some((e) => e.kind === "input" && e.author === "human")) front = socket;
    const fresh = message.entries.filter((e) => e.n > (stored.get(e.run) ?? -1) && stored.set(e.run, e.n));
    if (fresh.length) record(...fresh);
    for (const e of fresh as unknown as LogEntry[]) {
      watchScene(e);
      if (e.kind === "start") frontLog = versions = [];
      if (e.kind === "start" || e.run === versions[0]?.run) versions = [...versions, e];
      if (e.kind === "rewind") frontLog = path(versions).filter((e) => e.kind !== "tick");
      else if (e.kind !== "tick" && (e.kind === "start" || e.run === frontLog[0]?.run)) frontLog.push(e);
    }
    const last = message.entries.at(-1);
    if (last) socket.send(JSON.stringify({ type: "ack", n: last.n }));
    for (const e of fresh)
      if (e.kind === "event") await passOn(e.event as WorldEvent);
      else if (e.kind === "rewind") await rewound(e as unknown as Extract<LogEntry, { kind: "rewind" }>);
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
      "scene: everything as it is now. rig: the character with numbered strokes, coloured by the part each is taken for. closer: what the human holds the magnifying glass over.",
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

const style = z.enum(STYLES).optional().describe(`Art style and lettering of the page. ${STYLES.map((s) => `${s}: ${STYLE_NOTES[s]}`).join(". ")}.`);
const physics = z.boolean().optional().describe(
  "true: the character is a ball here. Gravity moves it, it rolls and bounces, and the lines the human draws hang in the air as solid ramps. " +
  "A round character starts like this. false: it walks.",
);
const crowded = z.boolean().optional().describe("true only when the human wants a crowd, a battle, chaos: then this page holds more, and things need not wait for each other. false: it is over.");
const deep = z.boolean().optional().describe(
  "true: this page pops up. The place gets depth, everybody gets a round body, and the camera moves. The character walks to the back and to the front, too. false: it is flat again.",
);
const wish = z.number().int().optional().describe("The number of the wish that this fulfils. Its balloon pops.");
const fulfil = (id?: number): Input[] => (id === undefined ? [] : [{ type: "wish_done", id }]);

mcp.registerTool(
  "say",
  {
    _meta,
    description: "Show your line on the canvas. Under 15 words. Give move_id when it answers a move.",
    inputSchema: z.strictObject({ line: z.string().max(160).regex(/\p{L}/u, "A line needs words. If you have nothing to say, do not call this."), move_id: z.number().int().optional(),
      promise: z
        .strictObject({
          wish: z.number().int().describe("The number that came with their words."),
          what: z.string().min(1).max(40).describe('What they get, in a few words: "a hat", "a snail that follows".'),
          where: z.enum(PLACES).describe("Where it will be: on the character (head, body, feet), in the sky, ahead of it, behind it, under the ground, or at a thing."),
          thing: z.number().int().optional().describe("With where thing: its number."),
        })
        .optional()
        .describe("When they asked for something that you will do now: a balloon with a scribbling pencil shows it at that place, until the tool that makes it is called with the same wish."),
    }),
  },
  async ({ move_id, line, promise }) => {
    const start = move_id === undefined ? undefined : sentAt.get(move_id);
    if (move_id !== undefined && start === undefined) return { ...text(`No move with id ${move_id}.`), isError: true };
    if (takenBack && move_id !== undefined && move_id >= takenBack.id) takenBack = null;
    doOnPage({ type: "say", line, ...((promise || answers(move_id)) && { asked: true }), ...(promise && { wish: { id: promise.wish, what: promise.what, where: promise.where, thing: promise.thing } }) });
    record({ kind: "say", author: "agent", id: move_id, line, ...(start && { delayMs: Date.now() - start }) });
    return told("shown");
  },
);

mcp.registerTool(
  "act",
  {
    _meta,
    description:
      "Make a small instant change. Any combination of: name the character, move it, show a feeling above its head, " +
      "set the art style, or drop something you draw into the world.",
    inputSchema: z.strictObject({
      wish,
      style,
      deep,
      moves_as: z.enum([...FORMS, "ball"]).optional().describe(`What the drawing is, and so how it moves. Correct it when the guess in character_born or look is wrong, or when it turns into something else. ${Object.entries(FORM_NOTES).map(([k, v]) => `${k}: ${v}`).join(". ")}.`),
      physics,
      thing: z
        .strictObject({ id: z.number().int(), moves_as: z.enum([...FORMS, "nothing"]) })
        .optional()
        .describe("A thing in the world that should live and move about like this, or stand still again (nothing). For a bird, a fish or a ghost that the human drew, or when the guess in object_drawn is wrong."),
      clear: z.array(z.number().int()).max(12).optional().describe("Numbers of your own things that have had their moment. They shrink and are gone. What the human drew stays."),
      crowded,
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
          depth: z.enum(["near", "far"]).optional().describe("Only on a popped-up page: right at the front, or far back where it is small and the character has to walk to it."),
          moves_as: z.enum(FORMS).optional().describe("If it is alive or drives: then it moves about near the character."),
          ride: z.boolean().default(false).describe("The character gets in or on at once, and stays there. For a boat, a horse, a sledge. Draw it facing right, 150 to 200 large."),
        })
        .optional(),
    }),
  },
  async ({ name, move, emote, drop, wish, style, deep, physics, moves_as, thing, clear, crowded }) => {
    const inputs: Input[] = style ? [{ type: "style", style }] : [];
    if (deep !== undefined) inputs.push({ type: "deep", on: deep });
    const asked = answers(undefined, wish) && { asked: true };
    if (clear) {
      const { human } = await stage(), theirs = clear.filter((id) => human.includes(id));
      if (theirs.length) return { ...text(`${theirs.join(", ")} was drawn by the human. It stays.`), isError: true };
      inputs.push({ type: "clear", things: clear });
    }
    if (crowded !== undefined) inputs.push({ type: "crowd", on: crowded });
    if (drop && !asked && !crowded && !clear) {
      const full = await noRoom("drop", drop.treasure ? 1 : drop.count);
      if (full) return full;
    }
    if (moves_as === "ball") physics = true;
    else if (moves_as) inputs.push({ type: "form", form: moves_as });
    if (thing) inputs.push({ type: "enliven", thing: thing.id, form: thing.moves_as === "nothing" ? null : thing.moves_as });
    if (physics !== undefined) inputs.push({ type: "physics", on: physics });
    if (name !== undefined) inputs.push({ type: "name", name });
    if (move) inputs.push({ type: "move_hero", move });
    if (emote) inputs.push({ type: "emote", emote, ...asked });
    if (drop) {
      const strokes = drop.strokes.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, p: pointsOf(s) }));
      inputs.push({ type: "drop", strokes, size: drop.size, where: drop.where, count: drop.count, treasure: drop.treasure, form: drop.moves_as, ...(drop.depth && { depth: drop.depth }), ...(drop.ride && { ride: true }), ...asked });
    }
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs, ...fulfil(wish));
    return told("done");
  },
);

mcp.registerTool(
  "interact",
  {
    _meta,
    description:
      "The character stops walking and does something with a thing, or talks with it. It goes there by itself first. " +
      "look: a close look. pick_up: lifts it onto its head and carries it for a while. put_down. push: shoves it along. sit: for a moment, on the thing or on the ground. " +
      "ride: it gets in or on, and stays there: into a boat or a car, onto a horse, a reindeer, a bird, a sledge, a cloud. The thing carries it from then on, also to new pages, until get_off. " +
      "hug. talk: they stand face to face and the lines appear one after another in speech balloons; without a thing it talks to itself. rest: a pause. " +
      "To answer an open problem use try_answer instead; talking with somebody is possible all the time.",
    inputSchema: z.strictObject({
      how: z.enum(DEEDS),
      thing: z.number().int().optional().describe("Its number, from the move or from look. For ride you may leave it out: then it is the newest boat, car or animal."),
      moves_as: z.enum(FORMS).optional().describe("For ride, when the thing does not live yet or was taken for something else: ship for a boat, car, animal, flyer."),
      lines: z
        .array(z.strictObject({ who: z.enum(["character", "thing"]), text: z.string().min(1).max(60) }))
        .max(6).optional()
        .describe("For talk: two to four short lines, up to 8 words each, taking turns."),
      wish,
    }),
  },
  async ({ how, thing, lines, moves_as, wish }) => {
    if (thing === undefined && !["talk", "sit", "rest", "put_down", "ride", "get_off"].includes(how)) return { ...text(`To ${how.replace("_", " ")}, it needs a thing.`), isError: true };
    if (how === "talk" && !lines?.length) return { ...text("A talk needs lines."), isError: true };
    if (how === "ride") {
      const s = await stage();
      if (!s.page_coming && !(thing === undefined ? s.carriers : s.all).some((id) => thing === undefined || id === thing))
        return { ...text(`Not done: there is ${thing === undefined ? "nothing to ride on" : `no thing ${thing}`} on this page. Here are: ${s.all.join(", ") || "no things"}. Draw one with act: drop with ride, and the wish if they asked for it. Do not say that it is aboard before it is.`), isError: true };
      if (!s.rides) return { ...text("Not done: this story began before riding was possible."), isError: true };
    }
    doOnPage({ type: "interact", how, thing, lines, ...(moves_as && { form: moves_as }), ...(wish !== undefined && { asked: true }) }, ...fulfil(wish));
    return told("done");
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
      wish,
    }),
  },
  async ({ draw, recolour, erase, size, wish }) => {
    const inputs: Input[] = [];
    if (erase) inputs.push({ type: "erase", strokes: erase });
    if (recolour) inputs.push({ type: "recolour", c: Colour.options.indexOf(recolour.colour), strokes: recolour.strokes, inside: recolour.inside });
    if (draw) inputs.push({ type: "draw_on", strokes: draw.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, part: s.part, p: pointsOf(s) })) });
    if (size) inputs.push({ type: "resize_hero", size });
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs, ...fulfil(wish));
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
      "Turn to a new page of the storybook, with a place that you draw. The character comes along, and up to three who live or have joined it, with the same numbers. Objects and ideas of the old page stay there. " +
      "With here, draw the place on the page that is open, for example after the human turned to an empty one.",
    inputSchema: z.strictObject({
      text: line.describe("The first line of the page, under 15 words. It is shown like say."),
      move_id: z.number().int().optional().describe("The move this answers."),
      mood: z.enum(Object.keys(MOODS) as [Mood, ...Mood[]]).describe("Colours of the air and the ground. night, deep, cave and space are dark, and ink is light there."),
      backdrop: z
        .array(z.strictObject({ colour: Colour.default("ink"), filled, round, width: z.number().min(0.4).max(4).default(1), points: z.array(z.tuple([across, down])).min(2).max(40) }))
        .min(1).max(40)
        .describe(
          "The place, from back to front, as lines through points. 5 to 12 of them; more than 14 only with crowded. Nothing in it looks like somebody who could act. " +
            " x runs 0 to 100 across, y 0 at the top to 56 at the ground; 57 to 66 is below ground. " +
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
      alone: z.boolean().default(false).describe("The friends stay behind. Through zoom_in and zoom_out it always goes alone."),
      here: z.boolean().default(false),
      way: z.enum(WAYS).default("turn").describe(
        "How the story gets there. turn: the page is turned. door: the character goes into a thing (a door, a hole, a mouth), and the page opens inside it. " +
        "zoom_in: the view dives into a detail, which turns out to be this place. zoom_out: the old page becomes a small detail of this one.",
      ),
      thing: z.number().int().optional().describe("With door: the number of the thing to go into. With zoom_in: the thing to dive into. Left out, zoom_in takes what the magnifying glass is held over, or else the character."),
      spot: z.strictObject({ at: z.tuple([z.number().min(5).max(95), z.number().min(8).max(54)]), size: z.number().min(6).max(30).default(12) }).optional()
        .describe("With zoom_out: where in your backdrop the old page was, and how wide it is there. Draw what it was: a snow globe, a stamp, an eye."),
      style: style.describe("Another art style from here on, when the story has changed its tone. See act for the list. Left out, it stays as it is."),
      physics,
      deep,
      crowded,
      wish,
    }),
  },
  async ({ text: words, move_id, mood, backdrop, sun, character, bring, alone, here, wish, style, deep, physics, crowded, way, thing, spot }) => {
    if (backdrop.length > 14 && !crowded && (await stage()).paced) {
      record({ kind: "refused", author: "agent", what: "backdrop", strokes: backdrop.length });
      return { ...text(`Not turned: ${backdrop.length} strokes are too many to see at once what matters. Leave out the small things: at most 14.`), isError: true };
    }
    if (way === "door" && !here && thing === undefined) return text("Not turned: a door needs the number of a thing. look shows them. Drop a door with act first if there is none.");
    const start = move_id === undefined ? undefined : sentAt.get(move_id);
    const strokes = backdrop.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, s: s.width, p: pointsOf(s) }));
    doOnPage({ type: "page", text: words, scene: { mood, sun, backdrop: strokes, hero: character }, bring, ...(alone && { alone }), here, style, physics, ...(deep !== undefined && { deep }), ...(crowded !== undefined && { crowded }), ...(answers(move_id, wish) && { asked: true }), ...(way !== "turn" && !here && { way, thing, spot }) }, ...fulfil(wish));
    record({ kind: "say", author: "agent", id: move_id, line: words, page: true, ...(start && { delayMs: Date.now() - start }) });
    return told(here ? "drawn" : way === "door" ? "it is on its way to the door" : "turned");
  },
);

/** A line that belongs to another tool. It is logged like any other. */
function said(words: string, move_id?: number) {
  const start = move_id === undefined ? undefined : sentAt.get(move_id);
  record({ kind: "say", author: "agent", id: move_id, line: words, ...(start && { delayMs: Date.now() - start }) });
}

mcp.registerTool(
  "set_problem",
  {
    _meta,
    description:
      "Put something in the character's way that belongs to this page. The character walks up to it, tries, and fails by itself, again and again, " +
      "until the human draws or says something and you call try_answer.",
    inputSchema: z.strictObject({
      problem: z.string().min(3).max(60).describe('What stands in the way, as a small fact: "The guard wants a password".'),
      line: line.describe("What you say when it appears, under 15 words. A fact, not a question or a task. It is shown like say."),
      strokes: z
        .array(z.strictObject({ colour: Colour.default("ink"), filled, round, points: z.array(z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)])).min(2).max(40) }))
        .min(1).max(14).describe("The thing or creature, as in act drop: x 0 to 100, y 0 at the top to 100 at the ground. Use the whole square. Creatures need eyes."),
      size: z.number().min(80).max(320).default(210).describe("In pixels. The character is about 250 tall on a full-size page."),
      tries: z.array(z.string().max(60)).min(2).max(4).describe('What you say when an attempt fails, one per attempt: "It knocked. The door knocked back."'),
      move_id: z.number().int().optional(),
    }),
  },
  async ({ problem, line: words, strokes, size, tries, move_id }) => {
    const asked = answers(move_id), full = asked ? null : await noRoom("problem");
    if (full) return full;
    doOnPage({ type: "problem", ...(asked && { asked }), text: problem, line: words, strokes: strokes.map((s) => ({ c: Colour.options.indexOf(s.colour), f: s.filled, p: pointsOf(s) })), size, tries });
    said(words, move_id);
    return told("it is there");
  },
);

mcp.registerTool(
  "try_answer",
  {
    _meta,
    description:
      "The human drew or said something while there is a problem. Decide what it is and what it does. The character fetches it and uses it at once. " +
      "You hear problem_solved when it is past the problem. If it is something to go into, such as a door, use turn_page with way door instead: that solves it.",
    inputSchema: z.strictObject({
      thing: z.number().int().optional().describe("The number from the move or from look. Leave out for the last thing the human drew."),
      use: z.enum(USES).describe("give: hands it over. throw. climb: a ladder, bridge or ramp, to get over it. ride: sits on it and goes. wear: a disguise, a hat. talk: words only, no thing."),
      outcome: z.enum(OUTCOMES).describe("What happens to the problem. falls over, flees, shrinks, opens (a door), sleeps, joins: it becomes a friend and follows, eats the thing, or nothing: it stays as it is."),
      works: z.boolean().default(true).describe("false: only half an answer. The problem stays, and the human tries again. At most once per problem."),
      line: line.describe("Said now, while the character fetches it. Says what the thing is."),
      after: line.describe("Said when it has happened. The surprising consequence."),
      move_id: z.number().int().optional(),
    }),
  },
  async ({ move_id, ...answer }) => {
    doOnPage({ type: "answer", ...answer });
    said(answer.line, move_id);
    return told("the character is on it");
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
      wish,
      switch_on: z.array(Switch).default([]),
      switch_off: z.array(z.string()).default([]).describe("Any of the same, or the id of a proposal that is on, such as p2."),
    }),
  },
  async ({ goal, switch_on, switch_off, wish }) => {
    const inputs: Input[] = [
      ...(goal === undefined ? [] : [{ type: "goal" as const, text: goal }]),
      ...switch_off.map((id) => ({ type: "switch" as const, id, on: false })),
      ...switch_on.map((id) => ({ type: "switch" as const, id, on: true })),
    ];
    if (!inputs.length) return { ...text("Nothing to do."), isError: true };
    doOnPage(...inputs, ...fulfil(wish));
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
    notTakenBack();
    story.update(add, remove);
    const now = versions.at(-1);
    if (now) story.keepAt(now.run, now.n);
    record({ kind: "story", author: "agent", add, remove, revision: story.revision });
    return text(String(story));
  },
);

/** Ideas that the human asked for in their own words. */
const wished = new Set<string>();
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
      wish,
    }),
  },
  async ({ id, pitch, asked, wish }) => {
    const p = proposals.get(id);
    if (p?.status !== "waiting") return { ...text(`${id} is not waiting.\n${proposals}`), isError: true };
    if (!asked) {
      const s = await stage();
      if (s.paced && !s.crowded && (s.offered || s.problem !== null)) return { ...text(`Not now: ${s.problem !== null ? "a problem is open" : "this page has had its surprise"}. Keep ${id} for later.`), isError: true };
      const full = await noRoom("offer");
      if (full) return full;
    }
    // The world may have changed since it was written.
    const { problem } = await tryOut(p);
    if (problem) {
      proposals.mark(p, "dropped");
      return { ...text(`${id} no longer works (${problem}). Dropped.`), isError: true };
    }
    if (pitch) p.pitch = pitch;
    doOnPage({ type: "offer", proposal: { id, pitch: p.pitch, anchor: p.anchor, code: p.code }, asked }, ...fulfil(wish));
    if (asked) wished.add(id);
    proposals.mark(p, asked ? "accepted" : "offered");
    return text(`${asked ? "switched on" : "offered"}; ${proposals.waiting().length} more waiting`);
  },
);

mcp.registerTool(
  "direct",
  {
    _meta,
    description:
      "For the director agent only: tune the open page. Clear away what no longer matters, call a silence, leave a note for the storyteller. All of it is optional.",
    inputSchema: z.strictObject({
      page: z.number().int().describe("The page you looked at. If it has been turned meanwhile, nothing happens."),
      clear: z.array(z.number().int()).max(12).default([]).describe("Numbers of the agent's things that have had their moment."),
      switch_off: z.array(z.string()).max(5).default([]).describe("Ids of ideas that are on, such as p2."),
      quiet: z.number().min(0).max(10).default(0).describe("Seconds in which nothing happens that nobody asked for."),
      note: z.string().max(160).optional().describe("Up to 20 words for the storyteller: what the page is about, what to let rest."),
    }),
  },
  async ({ page, clear, switch_off, quiet, note: words }) => {
    const s = await stage();
    if (s.page !== page || s.page_coming) return text("Too late: the page has been turned. Stop here.");
    const kept: string[] = [], may = (id: string) => {
      const t = s.things.find((t) => t.id.split(",").includes(id)), why = !t ? "is not the agent's" : id === String(s.problem) ? "is the open problem" : (t.asked || wished.has(id)) ? "is what the human asked for" : t.since < 8 && !id.startsWith("p") ? "has only just come" : "";
      if (why) kept.push(`${id} ${why}`);
      return !why;
    };
    const things = clear.filter((n) => may(String(n))), off = switch_off.filter(may), inputs: Input[] = off.map((id) => ({ type: "switch", id, on: false }));
    if (things.length) inputs.push({ type: "clear", things });
    if (quiet) inputs.push({ type: "hush", seconds: quiet });
    if (inputs.length) doOnPage(...inputs);
    if (words) note = { text: words, at: Date.now() };
    record({ kind: "directed", author: "agent", page, clear: things, switch_off: off, quiet, note: words ?? null, kept });
    return text(`done${kept.length ? `; left alone: ${kept.join(", ")}` : ""}`);
  },
);

// ---- the film

/** What the film is made of, as it was when its author looked at it, and the last film that was good. */
let reels: LogEntry[] = [], film: { film: Film; entries: LogEntry[]; dir: string } | null = null, reelsDir = sessionDir;
const isBorn = (e: { kind?: unknown; event?: unknown }) => e.kind === "event" && (e.event as WorldEvent).type === "character_born";

/** This session, or the newest one in this project in which somebody was born. */
function findReels() {
  if (versions.some(isBorn)) return { dir: sessionDir, lines: readLog(sessionDir), entries: [...versions] };
  const root = join(projectDir, ".trip"), folders = existsSync(root) ? readdirSync(root).filter((f) => existsSync(join(root, f, "events.jsonl"))).sort().reverse() : [];
  for (const f of folders) {
    const lines = readLog(join(root, f)), entries = longest(lines);
    if (entries.some(isBorn)) return { dir: join(root, f), lines, entries };
  }
  throw new Error("There is no story yet. Draw someone first.");
}
const readLog = (dir: string) => readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);

mcp.registerTool(
  "film_material",
  {
    _meta,
    description: "For the documentarian: everything that happened in the session, as numbered moments. If nobody was born in this session, it takes the newest stored one.",
    inputSchema: z.strictObject({}),
  },
  async () => {
    const found = findReels();
    [reels, reelsDir, film] = [found.entries, found.dir, null]; // an older film must not be shown for the new one
    return text(material(reels, found.lines));
  },
);

const spoken = z.string().min(2).max(110);
mcp.registerTool(
  "submit_film",
  {
    _meta,
    description: "For the documentarian: hand in the whole film. Returns what is wrong with it, or one picture from the middle of every scene. A later one replaces it.",
    inputSchema: z.strictObject({
      treatment: z.string().min(200).max(6000).describe("Your treatment, in markdown: three tones with real moments as evidence, which one you dropped, which one you chose and why, the narrator, the arc."),
      title: z.string().min(2).max(50),
      tone: z.string().min(3).max(120).describe("The tone in one sentence."),
      look: z.enum(FILM_LOOKS).describe(FILM_LOOKS.map((l) => `${l}: ${LOOK_NOTES[l]}`).join(". ")),
      scenes: z.array(z.strictObject({
        kind: z.enum(FILM_KINDS).describe(
          "title: the title card. drawing: how the person drew the character, line by line. clip: a moment as it was. interview: the picture stands still, and the character or a thing speaks to the camera. " +
          "deleted: an idea that the person refused, as the ghost it was. undone: a moment that was taken back, which then runs backwards. card: words only.",
        ),
        lines: z.array(spoken).max(3).default([]).describe("The narrator's words, up to about 15 per line. In an interview, what is said."),
        at: z.number().int().optional().describe("clip, interview, undone: the number of the moment, without #."),
        before: z.number().min(-10).max(10).default(1).describe("clip, undone: begin this many seconds before the moment. Negative begins later. What the person drew is drawn just before its object_drawn."),
        seconds: z.number().min(3).max(14).optional().describe("How long. Longer by itself if the lines need it."),
        shot: z.enum(["wide", "close", "push_in", "pull_out"]).default("wide"),
        on: z.union([z.literal("character"), z.number().int()]).default("character").describe("Who the camera follows, or who is asked: the character, or a thing by its number."),
        text: z.string().max(70).optional().describe("title and card: the big words. interview: the name."),
        sub: z.string().max(90).optional().describe("title and card: the small words. interview: what they are, such as: goose, former debt collector."),
        idea: z.string().optional().describe("deleted: its id, such as p2."),
      })).min(5).max(12),
      credits: z.array(z.string().max(60)).max(4).default([]).describe('Such as "The goose: herself".'),
    }),
  },
  async ({ treatment, ...draft }) => {
    if (!reels.length) return { ...text("Look at film_material first."), isError: true };
    const wrong = check(draft, reels);
    if (wrong.length) return { ...text(`Not yet:\n${wrong.map((w) => `- ${w}`).join("\n")}`), isError: true };
    const { png } = await takePicture({ type: "sheet", film: draft, entries: reels }, 45_000);
    if (!png) return { ...text("The page could not shoot this film. Try other moments."), isError: true };
    film = { film: draft, entries: reels, dir: reelsDir };
    writeFileSync(join(reelsDir, "treatment.md"), treatment);
    writeFileSync(join(reelsDir, "film.json"), JSON.stringify(draft, null, 2));
    writeFileSync(join(reelsDir, "film.png"), Buffer.from(png, "base64"));
    return {
      content: [
        { type: "image" as const, data: png, mimeType: "image/png" },
        { type: "text" as const, text: `It works, and is ${Math.round(filmLength(draft))} seconds long. The picture shows the middle of every scene. If one does not show what its words are about, move it and submit once more. Otherwise you are done.` },
      ],
    };
  },
);

mcp.registerTool(
  "show_film",
  {
    _meta,
    description: "Open the cinema on the canvas with the finished film. The human presses play. Never tell them its tone or title before that.",
    inputSchema: z.strictObject({}),
  },
  async () => {
    if (!film) return { ...text("There is no film yet. The documentarian has to submit one."), isError: true };
    openPage().send(JSON.stringify({ type: "film", film: film.film, entries: film.entries }));
    record({ kind: "film", author: "agent", length: Math.round(filmLength(film.film)) });
    return text("the cinema is open");
  },
);

mcp.registerTool(
  "film_failed",
  {
    _meta,
    description: "When the documentarian came back without a film, for whatever reason: tell the human on the canvas. They decide whether to ask again.",
    inputSchema: z.strictObject({}),
  },
  async () => {
    openPage().send(JSON.stringify({ type: "no_film" }));
    record({ kind: "film_failed", author: "agent" });
    return text("the human knows");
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
