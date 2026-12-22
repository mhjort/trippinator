// A film from the tools of the agent to a file in the downloads folder, in Chrome.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright-core";
import type { Point } from "../src/engine/geometry.ts";
import { drawings } from "./drawings.ts";

const root = join(import.meta.dirname, ".."), shots = process.env.TRIP_SHOTS;

test("the person asks for a film, watches it, cuts it, adds a line and saves it", { timeout: 90_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-film-")), client = new Client({ name: "test", version: "0" }), browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({ command: "node", args: [join(root, "dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string> }));
    const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[]).at(-1)!.text;
    const page = await browser.newPage({ viewport: { width: 1100, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.setDefaultTimeout(8000);
    await page.goto(await call("open_canvas", { transport: "wait" }));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const pen = async (p: Point[]) => { await page.mouse.move(...p[0]); await page.mouse.down(); for (const q of p.slice(1)) await page.mouse.move(...q); await page.mouse.up(); };
    assert.match(await call("film_material"), /no story yet/);
    await page.waitForTimeout(300);
    for (const s of drawings.stickFigure) await pen(s.p);
    await button("Bring it to life").click();
    await call("wait_for_move");
    await call("say", { move_id: 1, line: "He is late for a wedding." });
    await page.waitForTimeout(2500);
    await button("More").click();
    await button("Make a film of it").click();
    assert.match(await call("wait_for_move"), /kind=film_wanted/);

    // It does not work out, and they ask again.
    await button("More").click();
    assert(await button("The film is being made…").isDisabled());
    await button("More").click();
    await call("film_failed");
    await page.getByText("The film didn't work out this time").waitFor();
    if (shots) await page.screenshot({ path: join(shots, "film-0-failed.png") });
    await button("Try again").click();
    assert.equal(await page.getByText("The film didn't work out").count(), 0);
    assert.match(await call("wait_for_move"), /kind=film_wanted/);

    const born = /#(\d+) \S+ character_born/.exec(await call("film_material"))![1];
    const scenes = [
      { kind: "title", text: "Late" }, { kind: "drawing", seconds: 12, lines: ["Nobody asked for him."] }, { kind: "clip", at: +born, before: -2, seconds: 14, shot: "push_in", lines: ["He had one job."] },
      { kind: "interview", at: +born, seconds: 9, text: "Him", sub: "Guest", lines: ["I am never late.", "They were early."] }, { kind: "card", text: "The wedding went well.", seconds: 6 },
    ];
    const draft = { treatment: "One tone after another. ".repeat(12), title: "Late: a study", tone: "hushed", look: "nature", scenes };
    assert.match(await call("submit_film", { ...draft, scenes: scenes.filter((s) => s.kind !== "drawing").concat(scenes[0]) }), /exactly one drawing/);
    assert.match(await call("show_film"), /no film yet/);
    assert.match(await call("submit_film", draft), /It works, and is 5\d seconds long/);
    await call("show_film");

    await page.getByRole("heading", { name: "Your film is ready" }).waitFor();
    assert(!(await page.locator(".cinema").innerText()).includes("study"), "the title is a surprise");
    const tick = () => page.evaluate(() => (window as any).trip.session.tick);
    // Later is not never.
    await button("Later").click();
    await button("More").click();
    assert(await button("Make another film").isEnabled());
    await button("Watch the film").click();
    const still = await tick();
    await button("Play it").click();
    await page.waitForTimeout(5000);
    if (shots) await page.screenshot({ path: join(shots, "film-1-playing.png") });
    const seen = await page.evaluate(() => new Set((document.querySelector(".cinema canvas") as HTMLCanvasElement).getContext("2d")!.getImageData(200, 200, 900, 500).data).size);
    assert(seen > 5, "there is a picture");
    await page.mouse.move(500, 300);
    await button("Skip").click();
    assert.match(await call("wait_for_move"), /kind=film_seen/);
    assert(await tick() - still < 3, "the story waits");
    await button("Cut").last().click();
    await button("Add a line").first().click();
    await page.getByRole("textbox", { name: "Your line" }).fill("He was my cousin.");
    await button("Add").click();
    assert.equal(await button("Add a line").count(), 0, "one line only");
    if (shots) await page.screenshot({ path: join(shots, "film-2-rough-cut.png") });
    const waiting = page.waitForEvent("download", { timeout: 60_000 });
    await button("Save the film").click();
    const file = await waiting, path = join(dir, "film.mp4");
    assert.equal(file.suggestedFilename(), "Late a study.mp4");
    await file.saveAs(path);
    const bytes = readFileSync(path);
    assert(bytes.subarray(4, 8).toString() === "ftyp" && bytes.length > 500_000, `${bytes.length}`);
    assert.match(await call("wait_for_move"), /kind=film_saved scenes_cut=1 line="He was my cousin\."/);
    await button("Back to the story").click();
    await page.waitForTimeout(400);
    assert(await tick() > still + 10, "the story goes on");
    // A new attempt must not end with the old film.
    await call("film_material");
    assert.match(await call("show_film"), /no film yet/);
    const folder = join(dir, ".trip", readdirSync(join(dir, ".trip")).find((f) => f.startsWith("2"))!);
    for (const f of ["film.json", "treatment.md", "film.png"]) assert(existsSync(join(folder, f)), f);
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
