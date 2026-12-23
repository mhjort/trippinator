// Taking a move back in Chrome, while the agent is still busy with it.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright-core";
import { fingerprint, readRuns } from "../scripts/replay.ts";
import type { Point } from "../src/engine/geometry.ts";
import { drawings } from "./drawings.ts";

const root = join(import.meta.dirname, ".."), shots = process.env.TRIP_SHOTS;

test("take a move back, try another way, and bring the first one back", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-undo-"));
  const client = new Client({ name: "test", version: "0" });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({ command: "node", args: [join(root, "dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string> }));
    const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[]).at(-1)!.text;
    const address = await call("open_canvas", { transport: "wait" });
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.setDefaultTimeout(8000);
    await page.goto(address);
    const pen = async (p: Point[]) => { await page.mouse.move(...p[0]); await page.mouse.down(); for (const q of p.slice(1)) await page.mouse.move(...q); await page.mouse.up(); };
    const world = () => page.evaluate(() => { const { session, marks } = (window as any).trip, w = session.world; return { mode: w.mode, tick: session.tick, things: w.props.length, pages: w.pages.length, problem: w.problem && !w.problem.solved ? w.problem.text : null, marks: marks.length, W: w.W }; });
    const undo = page.getByRole("button", { name: "Undo" }), redo = page.getByRole("button", { name: "Redo" });
    await page.waitForTimeout(400);
    for (const s of drawings.stickFigure) await pen(s.p);
    await page.getByRole("button", { name: "Bring it to life" }).click();
    assert.match(await call("wait_for_move"), /id=1 kind=character_born/);
    await call("say", { move_id: 1, line: "This is Kevin" });
    await call("update_world", { add: [{ kind: "character", text: "Kevin hates soup" }] });
    await call("set_problem", { problem: "The guard", line: "A guard.", tries: ["He said no.", "He said it again."], strokes: [{ colour: "red", filled: true, points: [[20, 100], [20, 20], [80, 20], [80, 100], [20, 100]] }] });
    // It comes when the line has been read.
    await page.waitForFunction(() => (window as any).trip.session.world.problem, undefined, { timeout: 15_000 });
    await page.waitForTimeout(1500);
    // A tap is no move.
    await page.mouse.click(820, 250);
    await page.waitForTimeout(100);
    assert.equal((await world()).marks, 1);

    const before = await world();
    await pen([[700, 540], [710, 500], [740, 480], [770, 500], [780, 540]]);
    await pen([[720, 470], [740, 450], [760, 470]]);
    assert.match(await call("wait_for_move"), /id=2 kind=object_drawn strokes=2/);
    await call("say", { move_id: 2, line: "A hill" });
    await call("update_world", { add: [{ kind: "joke", text: "The hill is a hat" }] });
    await call("turn_page", { text: "On the hill.", mood: "day", backdrop: [{ points: [[0, 50], [100, 50]] }], character: { at: 30, size: 0.6 } });
    // The line before it is read first.
    await page.waitForTimeout(4500);
    assert.equal((await world()).pages, 2);
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(200);

    await undo.click();
    await page.waitForTimeout(250);
    if (shots) await page.screenshot({ path: join(shots, "undo-1-rewinding.png") });
    await page.waitForTimeout(1000);
    const after = await world();
    assert.deepEqual([after.things, after.pages, after.problem, after.W, after.marks], [before.things, 1, "The guard", 900, 1], "back before the drawing, in the window as it is now");
    // The agent was still busy with the hill.
    assert.match(await call("turn_page", { text: "Behind the hill.", mood: "day", backdrop: [{ points: [[0, 50], [100, 50]] }], character: { at: 30, size: 0.6 } }), /Not done.*human_took_back.*a drawing/);
    assert.match(await call("update_world", { add: [{ kind: "joke", text: "Hats are hills" }] }), /Not done/);
    const move = await call("wait_for_move");
    assert.match(move, /id=3 kind=human_took_back what="a drawing" things_gone=\[2\] page=1 problem="The guard"/);
    assert.equal((await world()).pages, 1);
    assert.equal(await call("say", { move_id: 3, line: "There was never a hill." }), "shown");
    assert.match(await call("look", { view: "scene" }), /Kevin hates soup\n(?!.*hat)/);
    assert.equal(await call("act", { emote: "question" }), "done");

    await redo.click();
    await page.waitForTimeout(1200);
    assert.equal((await world()).pages, 2);
    assert.match(await call("wait_for_move"), /id=4 kind=human_brought_back/);
    await call("say", { move_id: 4, line: "The hill is back." });
    assert.match(await call("look", { view: "scene" }), /The hill is a hat/);

    // With the key, and then another way: that closes the first version's door.
    await page.locator("canvas").focus().catch(() => {});
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.keyboard.press("ControlOrMeta+z");
    await page.waitForTimeout(1200);
    assert.match(await call("wait_for_move"), /id=5 kind=human_took_back/);
    await call("say", { move_id: 5, line: "Gone again." });
    await pen([[700, 300], [700, 200], [760, 200]]);
    assert.match(await call("wait_for_move"), /id=6 kind=object_drawn strokes=1/);
    assert.equal(await redo.count(), 0);
    // The version with the hill is still there, and so is this one afterwards.
    const more = async () => { await page.getByRole("button", { name: "More" }).click(); await page.getByRole("button", { name: "What else happened (1)" }).click(); await page.getByRole("dialog", { name: "Other versions" }).waitFor(); await page.waitForTimeout(200); };
    await more();
    if (shots) await page.screenshot({ path: join(shots, "undo-3-versions.png") });
    await page.getByRole("button", { name: /The hill is back/ }).click();
    await page.waitForTimeout(500);
    assert.equal((await world()).pages, 2);
    assert.match(await call("wait_for_move"), /kind=human_brought_back what="another version of the story"/);
    await more();
    await page.locator(".versions button").click();
    await page.waitForTimeout(500);
    const again = await world();
    assert.deepEqual([again.pages, again.things, again.marks], [1, 2, 2]);
    assert.match(await call("wait_for_move"), /kind=human_brought_back/);
    // The birth, too.
    await undo.click();
    await page.waitForTimeout(1200);
    await undo.click();
    await page.waitForTimeout(1200);
    assert.equal((await world()).mode, "draw");
    await redo.click();
    await page.waitForTimeout(1200);
    assert.equal((await world()).mode, "live");
    if (shots) await page.screenshot({ path: join(shots, "undo-2-after.png") });

    const live = await page.evaluate(() => { const { session, link } = (window as any).trip; session.mark(); link.send(); return { n: session.n, hero: JSON.stringify(session.world.hero) }; });
    await page.waitForTimeout(300);
    assert.deepEqual(problems, []);
    await page.close();
    const folder = readdirSync(join(dir, ".trip")).find((n) => n.startsWith("2"))!, [run] = readRuns(join(dir, ".trip", folder, "events.jsonl"));
    assert.equal(JSON.stringify(fingerprint(run.filter((e) => e.n < live.n)).session.world.hero), live.hero, "the log replays to the last version");
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
