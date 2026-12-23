// Plays one story in Chrome against a running trip, for recording. scripts/record.ts makes a video of its log.
// Usage: node evals/story.ts <folder of a running trip> <story>; or TRIP_PLAYER=story.ts evals/run.sh <folder> <story ...>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { oval, type Point, sharp, through } from "../src/engine/geometry.ts";

type Line = [colour: number, points: Point[], size?: number];
interface Sketch { lines: Line[]; fills?: [colour: number, at: Point][] }
type Step =
  | { draw: Sketch } | { say: string } | { undo: true } | { look: Point | "thing" }
  /** Nobody does anything. */
  | { pause: number }
  /** Waits until something is in the way, and draws or says an answer. */
  | { solve: Sketch | string };
const [INK, RED, BLUE, WHITE, YELLOW, GREEN, BROWN, PINK] = [0, 1, 2, 3, 4, 5, 6, 7];

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
/** A hand is never quite steady. */
const hand = (p: Point[], shake = 1.6) => {
  let dx = 0, dy = 0;
  return p.map(([x, y]): Point => {
    dx = dx * 0.8 + random() * shake * 0.6;
    dy = dy * 0.8 + random() * shake * 0.6;
    return [Math.round((x + dx) * 10) / 10, Math.round((y + dy) * 10) / 10];
  });
};
const o = (x: number, y: number, a: number, b = a) => hand(oval(x, y, a, b, 34), a > 20 ? 1.6 : 0.4);
const c = (...p: Point[]) => hand(through(...p));
const l = (...p: Point[]) => hand(through(...sharp(p)), 1.2);
const put = (dx: number, dy: number, lines: Line[]): Line[] => lines.map(([k, p, s]) => [k, p.map(([x, y]): Point => [x + dx, y + dy]), s]);

const door: Sketch = { lines: put(0, 0, [[BROWN, l([905, 574], [905, 420], [1000, 420], [1000, 574], [905, 574]), 1.6], [YELLOW, o(984, 505, 5)], [BROWN, l([922, 440], [983, 440], [983, 480], [922, 480], [922, 440])]]) };
const stories: Record<string, { figure: Sketch; steps: Step[] }> = {
  cat: {
    figure: {
      lines: [
        [INK, o(560, 350, 105, 55), 1.3], [INK, o(690, 280, 52, 45), 1.3],
        [INK, l([652, 250], [650, 198], [684, 236])], [INK, l([700, 236], [728, 196], [734, 252])],
        [INK, o(676, 274, 6, 8)], [INK, o(710, 274, 6, 8)], [RED, l([688, 292], [700, 292], [694, 299], [688, 292])],
        [INK, l([722, 290], [776, 280])], [INK, l([722, 296], [778, 300])],
        [INK, l([492, 388], [484, 480]), 1.3], [INK, l([526, 400], [526, 482]), 1.3], [INK, l([600, 400], [604, 482]), 1.3], [INK, l([636, 386], [648, 480]), 1.3],
        [INK, c([458, 340], [396, 300], [372, 210], [410, 160], [452, 186], [440, 226]), 1.3],
      ],
      fills: [[YELLOW, [560, 372]], [YELLOW, [690, 310]]],
    },
    steps: [
      { draw: { lines: [[RED, l([860, 520], [860, 468], [905, 462], [930, 425], [1010, 425], [1036, 462], [1075, 472], [1075, 520], [860, 520]), 1.4], [INK, o(905, 524, 22), 1.3], [INK, o(1030, 524, 22), 1.3], [BLUE, l([940, 460], [948, 436], [1000, 436], [1012, 460], [940, 460])]] } },
      { say: "she has never paid for anything in her life" },
      { solve: { lines: [[PINK, c([300, 430], [330, 380], [400, 370], [450, 400], [460, 440]), 1.4], [PINK, c([300, 430], [320, 420], [340, 434], [360, 420], [382, 434], [402, 420], [424, 434], [444, 424], [460, 440]), 1.4], [INK, c([382, 376], [382, 530], [366, 548], [350, 532]), 1.3]] } },
      { draw: door },
      { say: "it smells like fish and old secrets" },
    ],
  },
  boat: {
    figure: {
      lines: [
        [INK, l([430, 380], [860, 380], [790, 476], [505, 476], [430, 380]), 1.4], [INK, l([640, 380], [640, 168]), 1.4],
        [INK, l([652, 180], [790, 350], [652, 350], [652, 180])], [INK, l([628, 210], [520, 350], [628, 350], [628, 210])],
        [RED, l([640, 168], [586, 184], [640, 202]), 1.2],
        [INK, o(700, 420, 8, 11)], [INK, o(752, 420, 8, 11)], [INK, c([706, 446], [728, 458], [750, 446])],
      ],
      fills: [[RED, [560, 440]], [WHITE, [690, 320]], [WHITE, [600, 320]]],
    },
    steps: [
      { draw: { lines: [[BLUE, o(960, 380, 62, 34), 1.3], [BLUE, l([900, 380], [862, 350], [862, 412], [900, 380]), 1.3], [INK, o(992, 370, 4)], [BLUE, c([950, 348], [968, 320], [984, 350])]] } },
      { say: "the boat is afraid of water" },
      { solve: "tell them we are actually a restaurant" },
      { draw: { lines: [[GREEN, c([930, 574], [936, 500], [926, 420], [940, 370]), 1.6], [GREEN, c([940, 370], [980, 340], [1020, 366])], [GREEN, c([940, 370], [900, 336], [862, 362])], [GREEN, c([940, 370], [944, 326], [976, 306])], [BROWN, o(930, 388, 9)], [BROWN, o(952, 390, 9)]] } },
      { look: "thing" },
    ],
  },
  monster: {
    figure: {
      lines: [
        [INK, c([500, 440], [480, 330], [520, 230], [620, 200], [720, 232], [758, 330], [738, 440], [690, 424], [650, 446], [610, 424], [560, 446], [500, 440]), 1.4],
        [INK, o(575, 300, 30)], [INK, o(660, 300, 36)], [INK, o(582, 306, 9)], [INK, o(652, 308, 11)],
        [INK, l([590, 376], [604, 392], [618, 376], [632, 392], [646, 376], [660, 390])],
        [RED, l([548, 226], [528, 172], [578, 208])], [RED, l([670, 210], [714, 166], [710, 228])],
        [INK, l([570, 444], [566, 500], [548, 502]), 1.3], [INK, l([676, 440], [682, 500], [702, 502]), 1.3],
        [INK, c([484, 350], [436, 380], [424, 420]), 1.3], [INK, c([756, 350], [806, 330], [824, 290]), 1.3],
      ],
      fills: [[GREEN, [620, 420]], [WHITE, [560, 288]], [WHITE, [640, 284]]],
    },
    steps: [
      { draw: { lines: [[GREEN, c([930, 574], [926, 530], [934, 490]), 1.3], [PINK, o(934, 470, 13)], [PINK, o(912, 458, 13)], [PINK, o(922, 436, 13)], [PINK, o(946, 436, 13)], [PINK, o(956, 458, 13)], [GREEN, c([928, 540], [952, 528], [960, 510])]] } },
      { say: "he only wants to be invited to a birthday" },
      { solve: { lines: [[BROWN, l([300, 540], [300, 480], [420, 480], [420, 540], [300, 540]), 1.4], [PINK, c([300, 484], [318, 500], [338, 484], [360, 502], [382, 484], [402, 500], [420, 484])], [RED, l([360, 480], [360, 440])], [YELLOW, c([360, 438], [350, 424], [360, 408], [370, 424], [360, 438])]] } },
      { undo: true },
      { solve: "he ate the birthday card, he is very sorry" },
      { draw: door },
    ],
  },
  // A quiet beginning, then a crowd because somebody asks for one.
  tank: {
    figure: {
      lines: [
        [INK, l([440, 400], [800, 400], [836, 446], [790, 484], [452, 484], [404, 446], [440, 400]), 1.4],
        [INK, l([530, 400], [548, 322], [690, 322], [712, 400], [530, 400]), 1.4],
        [INK, l([702, 344], [880, 300], [884, 318], [706, 366], [702, 344]), 1.3],
        [INK, o(486, 484, 26), 1.3], [INK, o(574, 484, 26), 1.3], [INK, o(662, 484, 26), 1.3], [INK, o(750, 484, 26), 1.3],
        [INK, o(604, 356, 8, 11)], [INK, o(652, 356, 8, 11)], [RED, c([612, 380], [630, 388], [648, 380])],
        [INK, l([570, 322], [570, 256]), 1.2], [PINK, o(570, 244, 12)], [PINK, o(552, 256, 11)], [PINK, o(588, 256, 11)],
      ],
      fills: [[GREEN, [620, 430]], [GREEN, [576, 384]], [YELLOW, [800, 330]]],
    },
    steps: [
      { say: "she is a tank who would rather grow flowers" },
      { draw: { lines: [[GREEN, c([960, 574], [954, 520], [964, 470]), 1.4], [YELLOW, o(964, 446, 20), 1.3], [RED, o(964, 408, 15)], [RED, o(1000, 434, 15)], [RED, o(986, 474, 15)], [RED, o(942, 474, 15)], [RED, o(928, 434, 15)]] } },
      { say: "now a desert with lots of tanks that all shoot at each other" },
      { pause: 9000 },
      { say: "she wins by giving every one of them a flower" },
      { pause: 12_000 },
    ],
  },
  // Pops up into 3D halfway.
  whale: {
    figure: {
      lines: [
        [INK, c([430, 372], [470, 290], [580, 252], [700, 268], [780, 330], [842, 352], [880, 330]), 1.4],
        [INK, c([880, 330], [930, 270], [956, 262], [948, 306], [984, 322], [950, 352], [884, 376]), 1.4],
        [INK, c([884, 376], [820, 436], [700, 474], [560, 468], [466, 432], [430, 372]), 1.4],
        [INK, o(520, 344, 9, 12)], [INK, c([446, 398], [500, 410], [548, 392])], [INK, c([620, 430], [650, 500], [700, 512], [694, 440]), 1.3],
        [BLUE, c([590, 246], [586, 200], [552, 178]), 1.3], [BLUE, c([594, 246], [600, 196], [640, 180]), 1.3],
      ],
      fills: [[BLUE, [660, 360]], [BLUE, [936, 320]]],
    },
    steps: [
      { say: "he is looking for the sea and has a bus ticket" },
      { draw: { lines: [[INK, l([300, 574], [300, 420]), 1.5], [YELLOW, l([262, 420], [338, 420], [338, 360], [262, 360], [262, 420]), 1.5], [INK, l([282, 402], [282, 380], [318, 380], [318, 402], [282, 402])], [INK, o(290, 406, 4)], [INK, o(310, 406, 4)]] } },
      { say: "make it 3D, the sea should come out of the paper" },
      { draw: { lines: [[RED, l([960, 540], [1090, 540], [1064, 574], [986, 574], [960, 540]), 1.4], [BROWN, l([1024, 540], [1024, 440]), 1.3], [YELLOW, l([1030, 446], [1082, 526], [1030, 526], [1030, 446])]] } },
      { say: "is anybody waiting for him there?" },
    ],
  },
  // Does it get into the boat, and onto the reindeer? The boat is an outline with an open corner, as people draw them.
  santa: {
    figure: {
      lines: [
        [INK, o(620, 262, 46, 42), 1.3], [RED, l([572, 236], [610, 156], [676, 190], [668, 236], [572, 236]), 1.3], [INK, o(684, 196, 9)],
        [INK, o(606, 254, 4, 6)], [INK, o(636, 254, 4, 6)], [INK, c([580, 276], [596, 330], [622, 348], [646, 328], [662, 276])],
        [RED, o(620, 378, 60, 58), 1.3], [INK, l([566, 360], [520, 392])], [INK, l([674, 360], [720, 392])],
        [INK, l([600, 434], [598, 496], [580, 498]), 1.3], [INK, l([642, 434], [644, 496], [662, 498]), 1.3],
      ],
      fills: [[RED, [630, 212]], [RED, [620, 400]]],
    },
    steps: [
      { say: "this is a bored Santa who has to bring the gifts to the children" },
      { draw: { lines: [[RED, l([850, 480], [884, 566], [1080, 566], [1130, 470]), 1.5], [RED, c([866, 486], [980, 492], [1130, 470]), 1.5]] } },
      { say: "Santa should go to the boat" },
      { pause: 5000 },
      { say: "they sail to the first house" },
      { pause: 5000 },
      { say: "now he rides on a reindeer" },
      { pause: 9000 },
    ],
  },
  // Hardly anything happens, on purpose.
  ghost: {
    figure: {
      lines: [
        [INK, c([520, 480], [512, 340], [550, 236], [640, 206], [730, 236], [768, 340], [760, 480], [722, 452], [682, 484], [640, 454], [598, 484], [558, 452], [520, 480]), 1.4],
        [INK, o(604, 312, 13, 19)], [INK, o(680, 312, 13, 19)], [INK, o(642, 366, 11, 8)],
        [INK, c([516, 366], [470, 350], [446, 316]), 1.3], [INK, c([764, 366], [808, 384], [836, 420]), 1.3],
      ],
      fills: [[WHITE, [640, 420]]],
    },
    steps: [
      { say: "she is afraid of the dark" },
      { draw: { lines: [[YELLOW, l([930, 574], [930, 500], [1000, 500], [1000, 574], [930, 574]), 1.4], [RED, l([916, 500], [965, 452], [1014, 500], [916, 500]), 1.4], [YELLOW, c([965, 556], [948, 534], [965, 514], [982, 534], [965, 556])], [INK, c([950, 452], [965, 430], [980, 452])]] } },
      { pause: 7000 },
      { say: "can we turn the page and see who lives in the night?" },
      { say: "she asks if he is afraid too" },
      { say: "then they can be afraid together" },
    ],
  },
};

/** With `film`, the first idea is refused, and at the end the film is made, played and saved. */
const [dir, who, mode] = process.argv.slice(2), filming = mode === "film";
let refused = false;
const { address, sessionDir } = JSON.parse(readFileSync(join(dir, ".trip/current.json"), "utf8")), story = stories[who];
const log = () => readFileSync(join(sessionDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const browser = await chromium.launch({ channel: "chrome" }), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.log("page error", e.message));
await page.goto(address);
await page.waitForTimeout(600);

const world = () => page.evaluate(() => {
  const w = (window as any).trip.session.world;
  return { problem: !!w.problem && !w.problem.solved, tried: w.problem?.tried ?? 0, busy: !!(w.answer || w.turn || w.leaving || w.beat?.lines.length || w.mood || w.unfinished || w.pace.waiting.length), tip: w.tip?.settled === false, thing: w.props.at(-1) && [w.props.at(-1).x, w.props.at(-1).y - w.props.at(-1).h / 2, Math.max(w.props.at(-1).w, w.props.at(-1).h) / 2] };
});
/** All at once. The world stands still while somebody draws, so the video can take its time over it. */
const draw = (s: Sketch, alive: boolean) => page.evaluate(({ s, alive }) => {
  const { input } = (window as any).trip;
  for (const [c, p, size] of s.lines) (input({ type: "down", c, at: p[0], ...(size && { s: size }) }), input({ type: "move", p: p.slice(1) }), input({ type: "up" }));
  if (alive) input({ type: "done" });
  for (const [c, at] of s.fills ?? []) input({ type: "fill", c, at });
}, { s, alive });
const say = async (text: string) => { await page.getByRole("textbox").fill(text); await page.keyboard.press("Enter"); };
async function answerIdea() {
  const no = filming && !refused;
  await page.getByRole("button", { name: no ? "No" : "Do it", exact: true }).click({ timeout: 800 }).then(() => (refused ||= no)).catch(() => {});
}
/** Until the agent has answered, everything has come to rest, and there was time to read it. */
async function settle(since: number, least = 5000, most = 38_000) {
  const start = Date.now();
  let quiet = Date.now(), yes = false;
  while (Date.now() < start + most) {
    await page.waitForTimeout(200);
    const all = log(), last = all.findLast((e) => e.kind === "say" || (e.kind === "input" && e.author === "agent")), w = await world();
    if (w.tip && !yes) { yes = true; await page.waitForTimeout(2200); await answerIdea(); }
    if (w.busy || !last || last.at < since || Date.now() - last.at < 4200) quiet = Date.now();
    if (Date.now() - quiet > 800 && Date.now() - start > least) return;
  }
}

await draw(story.figure, false);
await page.waitForTimeout(700);
let since = Date.now();
await page.getByRole("button", { name: "Bring it to life" }).click();
await settle(since);
for (const step of story.steps) {
  if ("pause" in step) { await page.waitForTimeout(step.pause); continue; }
  if ("solve" in step) {
    const end = Date.now() + 25_000;
    let w = await world();
    while (!(w.problem && w.tried) && Date.now() < end) (await page.waitForTimeout(250), (w = await world()));
    if (!w.problem) {
      since = Date.now();
      await say("suddenly something is in the way");
      for (const end = Date.now() + 30_000; Date.now() < end && !((w = await world()).problem && w.tried); ) await page.waitForTimeout(250);
    }
    await page.waitForTimeout(2600);
  }
  since = Date.now();
  if ("draw" in step) await draw(step.draw, true);
  else if ("say" in step) await say(step.say);
  else if ("undo" in step) await page.getByRole("button", { name: "Undo" }).click();
  else if ("look" in step) {
    const { thing } = await world(), [x, y, r] = step.look === "thing" ? thing : [...step.look, 60];
    await page.evaluate((p) => (window as any).trip.input({ type: "peek", p }), oval(x, y, Math.min(r, 80), Math.min(r, 80), 30));
  } else if (typeof step.solve === "string") await say(step.solve);
  else await draw(step.solve, true);
  await settle(since);
}
// No story ends on an open question.
for (let calm = 0, end = Date.now() + 60_000; calm < 5000 && Date.now() < end; calm += 200) {
  await page.waitForTimeout(200);
  if (!(await world()).tip) continue;
  await page.waitForTimeout(2200);
  await answerIdea();
  await settle(Date.now(), 6000, 14_000);
  calm = 0;
}
await page.evaluate(() => { const { session, link } = (window as any).trip; session.mark(); link.send(); });
await page.waitForTimeout(500);
if (filming) {
  for (const end = Date.now() + 45_000; !refused && Date.now() < end; await page.waitForTimeout(400)) if ((await world()).tip) (await page.waitForTimeout(1500), await answerIdea());
  const start = Date.now(), since = () => `${Math.round((Date.now() - start) / 1000)} s`;
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Make a film of it" }).click();
  await page.getByRole("button", { name: "Play it" }).click({ timeout: 420_000 });
  console.log(`${who}: idea refused: ${refused}; the film was ready after ${since()}`);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(dir, "cinema.png") });
  await page.getByRole("button", { name: "Skip" }).click({ force: true });
  await page.screenshot({ path: join(dir, "rough-cut.png") });
  const file = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save the film" }).click();
  await (await file).saveAs(join(dir, "film.mp4"));
  await page.waitForTimeout(8000);
  await page.getByRole("button", { name: "Back to the story" }).click();
}
await browser.close();
const start = log().find((e) => e.kind === "move")?.at;
console.log(`# ${who}  ${join(sessionDir, "events.jsonl")}`);
for (const e of log()) {
  const t = `${((e.at - start) / 1000).toFixed(1).padStart(6)} s`;
  if (e.kind === "move") console.log(`${t}  HUMAN ${e.move.kind} ${JSON.stringify(e.move.detail)}`);
  if (e.kind === "say") console.log(`${t}  AGENT "${e.line}"`);
  if (e.kind === "input" && e.author === "agent" && ["page", "problem", "answer", "interact", "drop"].includes(e.input.type)) console.log(`${t}    does ${JSON.stringify({ ...e.input, scene: undefined, strokes: undefined }).slice(0, 330)}`);
}
