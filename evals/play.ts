// Plays one session in Chrome against a running trip and prints what the agent did.
// Usage: node evals/play.ts <folder of a running trip> <character> [long|ask|ideas|book]
// ideas answers every proposal, yes and no in turn, and keeps talking. TRIP_MINUTES sets how long (default 2.5).
// ask makes five plain requests and takes a picture after each.
// long adds a refusal, overlapping moves, an accepted idea and a silence. It takes about three minutes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { through } from "../src/engine/geometry.ts";
import { cast, type Sketch } from "./drawings.ts";

const [dir, who, mode] = process.argv.slice(2);
const { address, sessionDir } = JSON.parse(readFileSync(join(dir, ".trip/current.json"), "utf8"));
const part = cast[who];
const REQUESTS = ["Add eyes to the thing", "The goal should be to find gold", "give it a long red tail", "make it night", "make it much smaller"];
const log = () => readFileSync(join(sessionDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const out = join(dir, "play");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("crash", () => errors.push("the page crashed"));
await page.goto(address);
await page.waitForTimeout(500);

async function draw(sketch: Sketch) {
  const tools = page.getByRole("button", { name: "Tools" }), folded = (await tools.getAttribute("aria-expanded")) === "false";
  if (folded) await tools.click();
  let colour = "";
  for (const [c, points] of sketch) {
    if (c !== colour) await page.getByRole("button", { name: `${(colour = c)} pen`, exact: true }).click();
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(...p);
    await page.mouse.up();
  }
  if (folded) await tools.click();
}
/** Waits for the agent's line after a move, then a little longer for whatever it does next. */
async function answer(name: string, timeout = 30_000) {
  const before = log().filter((e) => e.kind === "say").length;
  for (const end = Date.now() + timeout; Date.now() < end; await page.waitForTimeout(100))
    if (log().filter((e) => e.kind === "say").length > before) break;
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(out, `${name}.png`) });
  await page.waitForTimeout(5000);
}

await draw(part.sketch);
let wait = answer("1-born");
await page.getByRole("button", { name: "Bring it to life" }).click();
await wait;
if (mode !== "ask") {
  wait = answer("2-object");
  await draw(part.object);
  await wait;
  wait = answer("3-talk");
  await page.getByRole("textbox").fill(part.talk);
  await page.keyboard.press("Enter");
  await wait;
}
if (mode === "ask")
  for (const [i, request] of REQUESTS.entries()) {
    const done = answer(`ask-${i + 1}`);
    await page.getByRole("textbox").fill(request);
    await page.keyboard.press("Enter");
    await done;
  }
if (mode === "book") {
  // Turns pages in every way: by words, by hand to an empty one, back and forth. Then plays on and reads the book.
  const say = async (text: string) => { await page.getByRole("textbox").fill(text); await page.keyboard.press("Enter"); };
  const steps: [string, () => Promise<void>][] = [
    ["sea", () => say("let's go to the bottom of the sea")],
    ["sea-object", () => draw(part.object)],
    ["empty", () => page.getByRole("button", { name: "New page" }).click()],
    ["back", () => page.getByRole("button", { name: "Previous page" }).click()],
    ["secret", async () => { await page.keyboard.press("ArrowRight"); await say("somebody lives in the walls"); }],
    ["later", () => say("many years later")],
    ["end", () => say("how does it end?")],
  ];
  for (const [i, [name, act]] of steps.entries()) {
    const done = answer(`book-${i + 1}-${name}`);
    await act();
    await done;
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(out, `book-${i + 1}-${name}-after.png`) });
    const tag = page.getByRole("button", { name: "Do it", exact: true });
    if (await tag.isVisible()) await tag.click();
  }
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Read the book" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save" }).click();
  await (await saving).saveAs(join(out, "book.html"));
  console.log(`page errors ${JSON.stringify(errors)}`);
}
if (mode === "ideas") {
  const chat = ["she is late for something", "who lives under the ground here?", "I want a snail that follows us", "it smells of cinnamon", "somebody is lying", "we need music", "the sun knows her name", "what is behind the hill?",
    "make it bigger", "I miss the beginning", "give it a crown", "something is wrong with the sky", "is this a dream?", "tell me a secret", "where are we going?", "a train should come"];
  // How smooth it is: milliseconds between frames, for every minute.
  await page.evaluate(() => {
    const frames: number[] = ((window as any).frames = []);
    let last = performance.now();
    const next = (t: number) => { frames.push(t - last); last = t; requestAnimationFrame(next); };
    requestAnimationFrame(next);
  });
  // An eye, drawn on the walking character.
  const [ex, ey] = await page.evaluate(() => { const h = (window as any).trip.session.world.hero; return [h.x, h.y - (h.h * h.k) / 2]; });
  await draw([["Red", [[ex, ey], [ex + 14, ey + 4], [ex + 12, ey + 16], [ex, ey + 14], [ex, ey]]]]);
  const tag = page.getByRole("button", { name: "Do it", exact: true });
  const end = Date.now() + Number(process.env.TRIP_MINUTES ?? 2.5) * 60_000;
  const pause = Math.max(20_000, (Number(process.env.TRIP_MINUTES ?? 2.5) * 60_000) / chat.length);
  let offers = 0, said = 0, next = Date.now() + 5000;
  while (Date.now() < end) {
    if (await tag.isVisible()) {
      offers++;
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(out, `idea-${offers}-ghost.png`) });
      // Yes to the first, no to the second, and so on.
      await page.getByRole("button", { name: offers % 2 ? "Do it" : "No", exact: true }).click();
      await page.waitForTimeout(3000);
      await page.screenshot({ path: join(out, `idea-${offers}-${offers % 2 ? "yes" : "no"}.png`) });
    } else if (Date.now() > next && said < chat.length) {
      await page.getByRole("textbox").fill(chat[said++]);
      await page.keyboard.press("Enter");
      next = Date.now() + pause;
    }
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: join(out, "end.png") });
  const frames: number[] = await page.evaluate(() => (window as any).frames), sorted = frames.toSorted((a, b) => a - b);
  console.log(`offers ${offers}, page errors ${JSON.stringify(errors)}, frames ${frames.length}, median ${sorted[frames.length >> 1].toFixed(1)} ms, 99% under ${sorted[Math.floor(frames.length * 0.99)].toFixed(1)} ms, longest ${sorted.at(-1)!.toFixed(0)} ms`);
}
if (mode === "long") {
  const tag = (name: string) => page.getByRole("button", { name, exact: true });
  await tag("No").click();
  await page.waitForTimeout(6000);
  // Two moves at once: an object, and words before the agent can have answered.
  wait = answer("4-overlap");
  await draw([["Red", through([600, 540], [640, 470], [680, 540], [600, 540])]]);
  await page.waitForTimeout(1200);
  await page.getByRole("textbox").fill("the triangle knows everything");
  await page.keyboard.press("Enter");
  await wait;
  await tag("Do it").click({ timeout: 30_000 });
  await page.waitForTimeout(8000);
  wait = answer("5-talk");
  await page.getByRole("textbox").fill("what happens at night?");
  await page.keyboard.press("Enter");
  await wait;
  const quiets = () => log().filter((e) => e.kind === "move" && e.move.kind === "human_went_quiet").length;
  for (const end = Date.now() + 70_000; Date.now() < end && !quiets(); ) await page.waitForTimeout(500);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: join(out, "6-quiet.png") });
  wait = answer("7-end");
  await page.getByRole("textbox").fill("how does it end?");
  await page.keyboard.press("Enter");
  await wait;
}
await browser.close();

const start = log().find((e) => e.kind === "move")?.at;
const lines = [`# ${who}: ${part.seen}`];
for (const e of log()) {
  const t = `${((e.at - start) / 1000).toFixed(1).padStart(6)} s`;
  if (e.kind === "move") lines.push(`${t}  HUMAN ${e.move.kind} ${JSON.stringify(e.move.detail)}`);
  if (e.kind === "rehearsal") lines.push(`${t}      backstage: ${e.id} "${e.pitch}" ${e.problem ? `REJECTED ${e.problem}` : "works"}`);
  if (e.kind === "event" && /^proposal_(offered|accepted|refused|ignored|broke|undone)$/.test(e.event.type)) lines.push(`${t}      ${e.event.type} ${e.event.id} ${e.event.pitch ?? ""} ${e.event.error ?? ""}`);
  if (e.kind === "look") lines.push(`${t}    look ${e.view}`);
  if (e.kind === "say") lines.push(`${t}  AGENT "${e.line}"${e.delayMs ? ` (${(e.delayMs / 1000).toFixed(1)} s)` : ""}`);
  if (e.kind === "story") lines.push(`${t}    remembers ${e.add.map((f: { kind: string; text: string }) => `${f.kind}: ${f.text}`).join(" | ")}`);
  if (e.kind === "input" && e.author === "agent" && e.input.type !== "say") lines.push(`${t}    does ${JSON.stringify(e.input).slice(0, 170)}`);

}
// Rules a script can check. Whether it is funny takes a person.
const said = log().filter((e) => e.kind === "say").map((e) => e.line as string);
for (const line of said) {
  const words = line.split(/\s+/).length;
  if (words > 17) lines.push(`!! ${words} words: ${line}`);
  if (/would you|shall we|let me know|\bgreat\b|\bnice\b|love it|i see|looks like|your drawing|\bAI\b|\p{Extended_Pictographic}/iu.test(line)) lines.push(`!! assistant talk: ${line}`);
}
writeFileSync(join(out, "transcript.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
