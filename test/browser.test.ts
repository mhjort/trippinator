// The real thing: Chrome, the local server and a pretend agent.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium, type Page } from "playwright-core";
import type { Point } from "../src/engine/geometry.ts";
import { fingerprint, readRuns } from "../scripts/replay.ts";
import { drawings } from "./drawings.ts";
import { bad, moth } from "./ideas.ts";

const root = join(import.meta.dirname, "..");
const shots = process.env.TRIP_SHOTS;

async function pen(page: Page, points: Point[]) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...p);
  await page.mouse.up();
}

test("draw, come alive, hear the agent, lose the connection, and replay it all", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-browser-"));
  const client = new Client({ name: "test", version: "0" });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({
      command: "node", args: [join(root, "dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string>,
    }));
    const call = async (name: string, args = {}) =>
      ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text;
    const address = await call("open_canvas", { transport: "wait" });

    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const problems: string[] = [];
    page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    page.on("pageerror", (e) => problems.push(String(e)));
    const sockets: string[] = [];
    page.on("websocket", (s) => sockets.push(s.url()));
    page.setDefaultTimeout(8000);
    await page.goto(address);
    const shot = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, name + ".png") })));
    const title = (text: string) => page.getByRole("heading", { name: text }).waitFor({ timeout: 15_000 });

    await title("Draw someone");
    await page.waitForTimeout(1500);
    await shot("1-empty");
    for (const s of drawings.stickFigure) await pen(page, s.p);
    await shot("2-drawn");
    await page.getByRole("button", { name: "Bring it to life" }).click();
    await title("It's alive");
    assert.match(await call("wait_for_move"), /^move id=1 kind=character_born strokes=6 legs=2 arms=2/);
    for (const view of ["character", "rig", "scene"]) {
      const { content } = (await client.callTool({ name: "look", arguments: { view } })) as { content: { type: string; data?: string; text?: string }[] };
      const png = Buffer.from(content[0].data!, "base64");
      assert.equal(png.toString("latin1", 1, 4), "PNG");
      assert(png.length > 3000, `the ${view} picture should not be empty`);
      assert.match(content[1].text!, /1:body 2:body 3:arm 4:arm 5:leg 6:leg/);
      if (shots) writeFileSync(join(shots, `look-${view}.png`), png);
    }
    await call("act", { name: "Kevin", emote: "sweat", drop: { strokes: [{ colour: "red", points: [[0, 100], [0, 40], [50, 0], [100, 40], [100, 100], [0, 100]] }] } });
    assert.match(await call("update_world", { add: [{ kind: "character", text: "Kevin is afraid of Tuesdays" }] }), /1\. character: Kevin/);
    await call("say", { move_id: 1, line: "His name is Kevin" });
    await title("His name is Kevin");
    await page.waitForTimeout(1500);
    await shot("3-alive");

    await page.getByRole("button", { name: "Tools" }).click();
    await page.getByRole("button", { name: "Red pen" }).click();
    await pen(page, [[700, 540], [710, 500], [740, 480], [770, 500], [780, 540]]);
    assert.match(await call("wait_for_move"), /kind=object_drawn strokes=1/);

    const submit = (code: string) => client.callTool({ name: "submit_proposal", arguments: { pitch: "A moth has moved in", anchor: "hero", code } });
    assert.match(((await submit(bad["loops forever"][0])).content as { text: string }[])[0].text, /Rejected: .*too long/);
    const { content: handed } = (await submit(moth)) as { content: { data?: string; text?: string }[] };
    assert.match(handed[1].text!, /^p1 works/);
    if (shots) writeFileSync(join(shots, "preview.png"), Buffer.from(handed[0].data!, "base64"));
    assert.match(await call("offer_proposal", { id: "p1" }), /^offered; 0 more/);
    await page.getByRole("button", { name: "Do it" }).waitFor({ timeout: 20_000 });
    await shot("4-ghost");
    const under = await page.locator("aside").evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + 8, r.top + 8)?.tagName; });
    assert.equal(under, "CANVAS", "one can draw through the card");
    await page.getByRole("button", { name: "Do it" }).click();
    assert.match(await call("wait_for_move"), /kind=proposal_accepted proposal="p1" pitch="A moth has moved in"/);

    await page.getByRole("textbox", { name: "Say something" }).fill('He "hates"\\n doors');
    await page.keyboard.press("Enter");
    const spoken = await call("wait_for_move");
    assert.match(spoken, /kind=human_spoke text="He \\"hates/);

    // A problem that the drawn thing solves, in another art style with its own lettering.
    await call("act", { style: "ink" });
    // As an answer to what was said, it comes at once and always fits.
    await call("set_problem", { move_id: Number(/id=(\d+)/.exec(spoken)![1]), problem: "The guard wants a password", line: "A guard. He has all day.", tries: ["It said please.", "It said it louder."], strokes: [{ colour: "red", filled: true, points: [[20, 100], [20, 20], [80, 20], [80, 100], [20, 100]] }] });
    await title("A guard");
    assert.match(await page.locator("header").evaluate((e) => getComputedStyle(e).fontFamily), /Special Elite/);
    assert(await page.evaluate(() => document.fonts.check('20px "Special Elite"')), "the font comes with the page");
    await call("try_answer", { use: "throw", outcome: "falls", line: "A small red mountain.", after: "He was never good with mountains." });
    await page.waitForFunction(() => (window as any).trip.session.world.problem.solved, undefined, { timeout: 15_000 });
    await shot("problem-solved");
    assert.match(await call("wait_for_move"), /kind=problem_solved .*how="throw"/);
    await call("act", { style: "scribble" });

    // A wish: heard, promised at a place, and fulfilled.
    await page.waitForTimeout(700);
    await shot("wish-1-heard");
    await call("say", { line: "He has always wanted one.", promise: { wish: 1, what: "a small red hat", where: "head" } });
    await page.waitForTimeout(1300);
    await shot("wish-2-promised");
    await call("change_world", { switch_on: ["hat"], wish: 1 });
    await page.waitForTimeout(120);
    await shot("wish-3-there");
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => (window as any).trip.session.world.wishes.length), 0);

    // At night the page's own text must turn light too, or nobody can read it.
    const ink = () => page.locator("h1").evaluate((e) => Number(getComputedStyle(e).color.match(/\d+/)![0]));
    assert(await ink() < 100);
    await call("change_world", { switch_on: ["night"] });
    await page.waitForTimeout(200);
    assert(await ink() > 200, "the text should be light at night");

    // A new page: turn it, leaf back with the key, and read the book.
    await call("change_world", { switch_off: ["night"] });
    const at = () => page.evaluate(() => (window as any).trip.session.world.at);
    const hut = [{ colour: "brown", filled: true, points: [[60, 56], [60, 36], [84, 36], [84, 56], [60, 56]] }, { points: [[56, 37], [72, 22], [88, 37]], width: 2 }];
    assert.equal(await call("turn_page", { text: "Kevin has rented a hut at the bottom of the sea.", mood: "sea", backdrop: hut, character: { at: 30, size: 0.6 }, bring: ["p1"] }), "turned");
    await page.waitForTimeout(550);
    await shot("page-1-turning");
    await title("Kevin has rented a hut");
    await page.waitForTimeout(2600);
    await shot("page-2-turned");
    assert.equal(await at(), 1);
    await page.keyboard.press("ArrowLeft");
    assert.match(await call("wait_for_move"), /kind=human_turned_page page=1 of=2/);
    await page.waitForTimeout(500);
    await shot("page-3-back");
    await page.getByRole("button", { name: "Next page" }).click();
    assert.equal(await at(), 1);
    assert.match(await call("wait_for_move"), /page=2 of=2/);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Read the book" }).click();
    const book = page.getByRole("dialog", { name: "The book of Kevin" });
    await book.waitFor();
    assert.equal(await book.getByRole("img").count(), 2);
    assert(await book.getByRole("img").evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth === 1200)));
    await page.waitForTimeout(200);
    await shot("page-4-book");
    const saving = page.waitForEvent("download");
    await book.getByRole("button", { name: "Save" }).click();
    const saved = await saving, text = readFileSync(await saved.path(), "utf8");
    assert.equal(saved.suggestedFilename(), "The book of Kevin.html");
    assert(text.includes("rented a hut") && text.includes("data:image/png") && !text.includes("<script") && !text.includes("token="));
    if (shots) await page.pdf({ path: join(shots, "book.pdf"), landscape: true }).catch(() => {});
    await book.getByRole("button", { name: "Close" }).click();

    // Drop the connection. Things drawn meanwhile must still reach the log.
    await page.evaluate(() => (window as any).trip.link.socket.close());
    await page.getByRole("textbox", { name: "Say something" }).fill("is anybody there?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(2000);
    assert.equal(sockets.length, 2, "it should have reconnected");
    await shot("5-dance");

    const live = await page.evaluate(() => {
      const { session, link } = (window as any).trip;
      session.mark();
      link.send();
      return { tick: session.tick, hero: JSON.stringify(session.world.hero), run: session.run };
    });
    await page.waitForTimeout(300);
    await page.close({ runBeforeUnload: false });
    assert.deepEqual(problems, []);

    assert.match(readFileSync(join(dir, ".trip", readdirSync(join(dir, ".trip")).find((n) => n.startsWith("2"))!, "proposals/p1/proposal.json"), "utf8"), /"status": "accepted"/);
    const [session] = readdirSync(join(dir, ".trip"), { withFileTypes: true }).filter((e) => e.isDirectory());
    const file = join(dir, ".trip", session.name, "events.jsonl");
    const [run] = readRuns(file);
    assert.deepEqual(run.map((e) => e.n), run.map((_, i) => i), "every entry, once, in order");
    const upToLive = run.slice(0, run.findLastIndex((e) => e.tick === live.tick && e.kind === "tick") + 1);
    assert(run.some((e) => e.kind === "input" && e.input.type === "talk" && e.input.text === "is anybody there?"), "words said while offline arrive later");
    const a = fingerprint(upToLive), b = fingerprint(upToLive);
    assert.equal(a.hash, b.hash);
    assert.equal(a.session.tick, live.tick);
    assert.equal(JSON.stringify(a.session.world.hero), live.hero, "the replay should end where the page was");
    assert(readFileSync(file, "utf8").includes('"author":"agent","input":{"type":"say"'));
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
