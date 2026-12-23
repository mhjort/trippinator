// A page that pops up, in Chrome: by the agent and by the menu, with drawing, undo, the book and a film.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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

test("a page pops up, takes a drawing under the pen, and ends up in the book and the film", { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-deep-")), client = new Client({ name: "test", version: "0" });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({ command: "node", args: [join(root, "dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string> }));
    const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[]).at(-1)!.text;
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    page.setDefaultTimeout(8000);
    await page.goto(await call("open_canvas", { transport: "wait" }));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const pen = async (p: Point[]) => { await page.mouse.move(...p[0]); await page.mouse.down(); for (const q of p.slice(1)) await page.mouse.move(...q); };
    const shot = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, name + ".png") })));
    const deep = () => page.evaluate(() => { const w = (window as any).trip.session.world; return { deep: w.deep, page: w.at, things: w.props.length }; });
    /** How dark the canvas is around a spot: is there ink? */
    const ink = (q: Point) => page.evaluate(([x, y]) => {
      const c = document.querySelector("canvas")!, k = c.width / c.clientWidth, d = c.getContext("2d")!.getImageData((x - 4) * k, (y - 4) * k, 8 * k, 8 * k).data;
      let dark = 255;
      for (let i = 0; i < d.length; i += 4) dark = Math.min(dark, Math.max(d[i], d[i + 1], d[i + 2]));
      return dark;
    }, q);

    await page.waitForTimeout(300);
    for (const s of drawings.animal) { await pen(s.p); await page.mouse.up(); }
    await button("Bring it to life").click();
    await call("wait_for_move");
    await call("say", { move_id: 1, line: "He has never been outside." });
    await page.waitForTimeout(2000);
    await call("turn_page", {
      text: "Outside.", mood: "forest", deep: true, sun: true,
      backdrop: [{ colour: "green", filled: true, points: [[0, 56], [0, 38], [40, 30], [100, 40], [100, 56], [0, 56]] }, { colour: "red", filled: true, points: [[70, 56], [70, 34], [86, 34], [86, 56], [70, 56]] }],
    });
    await page.waitForTimeout(5500);
    assert.deepEqual(await deep(), { deep: true, page: 1, things: 0 });
    assert.match(await call("look", { view: "scene" }), /"popped_up":true/);
    await shot("deep-1-page");

    // Far from the character, where the depth moves things most.
    const line: Point[] = [[880, 160], [840, 190], [800, 170], [760, 210], [720, 180], [680, 220]];
    await pen(line);
    await page.waitForTimeout(100);
    // The pen rounds the corners, and passes through the middle between them.
    for (const q of line.slice(1, -2).map((a, i): Point => [(a[0] + line[i + 2][0]) / 2, (a[1] + line[i + 2][1]) / 2])) assert(await ink(q) < 90, `there is ink under the pen at ${q}`);
    await shot("deep-2-drawing");
    await page.mouse.up();
    assert.match(await call("wait_for_move"), /kind=object_drawn/);
    await page.waitForTimeout(1200);
    assert.equal((await deep()).things, 1);

    // The person can do it, too, and take it back.
    await button("More").click();
    await button("Make this page flat").click();
    await page.waitForTimeout(1000);
    assert.equal((await deep()).deep, false);
    await page.getByRole("button", { name: "Undo" }).click();
    await page.waitForTimeout(1200);
    assert.equal((await deep()).deep, true);

    await button("More").click();
    await button("Read the book").click();
    await page.waitForTimeout(800);
    await shot("deep-3-book");
    await page.keyboard.press("Escape");

    const facts = await call("film_material"), born = +/#(\d+) \S+ character_born/.exec(facts)![1], turned = +/#(\d+) \S+ page_turned/.exec(facts)![1];
    assert.match(facts, /pops up out of the paper/);
    const scenes = [
      { kind: "title", text: "Outside" }, { kind: "drawing", seconds: 12, lines: ["Nobody asked."] }, { kind: "clip", at: turned, before: -3, seconds: 14, shot: "push_in", lines: ["It was larger than he thought."] },
      { kind: "interview", at: born, seconds: 9, text: "Him", sub: "Guest", lines: ["I like it here."] }, { kind: "card", text: "He stayed.", seconds: 6 },
    ];
    assert.match(await call("submit_film", { treatment: "One tone after another. ".repeat(12), title: "Outside", tone: "hushed", look: "nature", scenes }), /It works/);
    await call("show_film");
    await button("Play it").click();
    await page.waitForTimeout(500);
    await page.mouse.move(500, 300);
    await button("Skip").click();
    const waiting = page.waitForEvent("download", { timeout: 60_000 });
    await button("Save the film").click();
    const path = join(shots ?? dir, "deep-film.mp4");
    await (await waiting).saveAs(path);
    assert(readFileSync(path).length > 500_000);
    await button("Back to the story").click();
    await page.waitForTimeout(300);

    const live = await page.evaluate(() => { const { session } = (window as any).trip; const n = session.mark(); return { n, pop: session.world.pop }; });
    await page.waitForTimeout(800);
    const folder = join(dir, ".trip", readdirSync(join(dir, ".trip")).find((f) => f.startsWith("2"))!);
    assert.equal(fingerprint(readRuns(join(folder, "events.jsonl")).at(-1)!.filter((e) => e.n <= live.n)).session.world.pop, live.pop, "the log replays to the same page");
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
