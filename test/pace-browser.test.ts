// A full page, in Chrome: the agent is told so, clears something, and the director's note comes with its next tool.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright-core";
import { drawings } from "./drawings.ts";

const root = join(import.meta.dirname, "..");
const box = { strokes: [{ colour: "red", filled: true, points: [[10, 100], [10, 20], [90, 20], [90, 100], [10, 100]] }], size: 60 };

test("a page holds two things of the agent, and the director tidies up behind the scenes", { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-pace-")), client = new Client({ name: "test", version: "0" });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({ command: "node", args: [join(root, "dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string> }));
    const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[]).at(-1)!.text;
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.setDefaultTimeout(8000);
    await page.goto(await call("open_canvas", { transport: "wait" }));
    const pen = async (p: [number, number][]) => { await page.mouse.move(...p[0]); await page.mouse.down(); for (const q of p.slice(1)) await page.mouse.move(...q); await page.mouse.up(); };
    const things = () => page.evaluate(() => (window as any).trip.session.world.props.map((o: any) => [o.id, o.by]) as [number, string][]);
    await page.waitForTimeout(300);
    for (const s of drawings.animal) await pen(s.p as [number, number][]);
    await page.getByRole("button", { name: "Bring it to life", exact: true }).click();
    await call("wait_for_move");
    await call("say", { move_id: 1, line: "He has never been outside." });
    const backdrop = [{ colour: "green", filled: true, points: [[0, 56], [0, 38], [100, 40], [100, 56], [0, 56]] }];
    assert.match(await call("turn_page", { text: "Outside.", mood: "forest", backdrop: Array(15).fill(backdrop[0]) }), /15 strokes are too many/);
    assert.equal(await call("turn_page", { text: "Outside.", mood: "forest", backdrop }), "turned");
    // It is not turned yet, but the new page is known to be empty.
    assert.equal(await call("act", { drop: box }), "done");
    await page.waitForTimeout(6500);
    // Well away from the character, or it would be drawn on it.
    const x = await page.evaluate(() => ((window as any).trip.session.world.hero.x < 500 ? 850 : 90));
    await pen([[x, 500], [x + 60, 500], [x + 60, 560], [x, 560], [x, 500]]);
    assert.match(await call("wait_for_move"), /object_drawn/);
    await call("say", { move_id: 2, line: "A box of his own." });
    assert.equal(await call("act", { drop: box }), "done");
    await page.waitForTimeout(500);
    assert.deepEqual((await things()).map((o) => o[1]), ["agent", "human", "agent"]);
    assert.match(await call("act", { drop: box }), /page is full.*Room for two/s);
    assert.match(await call("set_problem", { problem: "A wall is there", line: "A wall.", strokes: box.strokes, tries: ["No.", "No again."] }), /page is full/);
    const [first, human] = await things();
    assert.match(await call("act", { clear: [human[0]] }), /drawn by the human/);
    assert.match(await call("look", { view: "scene" }), /"room":0/);

    await page.waitForTimeout(4000);
    assert.match(await call("direct", { page: 1, clear: [first[0]] }), /Too late/);
    assert.match(await call("direct", { page: 2, clear: [first[0], human[0]], quiet: 1, note: "The page is about his box." }), /left alone: \d+ is not the agent's/);
    await page.waitForTimeout(1200);
    assert.deepEqual((await things()).map((o) => o[1]), ["human", "agent"]);
    assert.match(await call("act", { emote: "heart" }), /note from the director, for you only: The page is about his box/);
    assert.equal(await call("act", { emote: "heart" }), "done", "only once");
    // What the human asks for always fits.
    await page.getByRole("textbox").fill("three more boxes");
    await page.keyboard.press("Enter");
    assert.match(await call("wait_for_move"), /human_spoke/);
    assert.equal(await call("act", { drop: { ...box, count: 3 }, wish: 1 }), "done");
    await page.waitForTimeout(500);
    assert.equal((await things()).length, 5);
    const log = readFileSync(join(dir, ".trip", readdirSync(join(dir, ".trip")).find((f) => f.startsWith("2"))!, "events.jsonl"), "utf8");
    assert(log.includes('"kind":"refused"') && log.includes('"kind":"directed"'));
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
