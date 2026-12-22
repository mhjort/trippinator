// Door and magnifying glass in the real page, with a pretend agent.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright-core";
import { oval, type Point, through } from "../src/engine/geometry.ts";
import { drawings } from "./drawings.ts";

test("through a drawn door, into a circled spot, out again, and back", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "trip-gate-")), client = new Client({ name: "test", version: "0" }), browser = await chromium.launch({ channel: "chrome" });
  try {
    await client.connect(new StdioClientTransport({ command: "node", args: [join(import.meta.dirname, "../dist/main.cjs")], env: { ...process.env, CLAUDE_PROJECT_DIR: dir } as Record<string, string> }));
    const raw = async (name: string, args = {}) => (await client.callTool({ name, arguments: args })).content as { text: string; data?: string }[];
    const call = async (name: string, args = {}) => (await raw(name, args))[0].text;
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    page.setDefaultTimeout(9000);
    await page.goto(await call("open_canvas", { transport: "wait" }));
    await page.waitForTimeout(600);
    const pen = async (p: Point[]) => {
      await page.mouse.move(...p[0]);
      await page.mouse.down();
      for (const q of p.slice(1)) await page.mouse.move(...q);
      await page.mouse.up();
    };
    const at = (n: number) => page.waitForFunction((n) => { const w = (window as any).trip.session.world; return w.at === n && !w.turn; }, n);
    const place = { mood: "sea", character: { at: 25, size: 0.6 }, backdrop: [{ colour: "white", filled: true, points: [[50, 56], [55, 10], [62, 10], [67, 56], [50, 56]] }] };

    for (const s of drawings.stickFigure) await pen(s.p);
    assert.equal(await page.getByRole("button", { name: "Look closer" }).count(), 0, "there is nothing to look into yet");
    await page.getByRole("button", { name: "Bring it to life" }).click();
    await call("wait_for_move");
    await page.waitForTimeout(2000);
    await pen(through([680, 545], [680, 400], [780, 400], [780, 545], [680, 545]));
    const thing = Number(/thing=(\d+)/.exec(await call("wait_for_move"))![1]);
    assert.match(await call("turn_page", { text: "No number.", way: "door", ...place }), /^Not turned/);
    assert.equal(await call("turn_page", { text: "The cupboard holds a harbour.", way: "door", thing, ...place }), "it is on its way to the door");
    await at(1);
    await page.getByRole("heading", { name: "The cupboard holds a harbour." }).waitFor();

    await page.getByRole("button", { name: "Tools" }).click();
    await page.getByRole("button", { name: "Look closer" }).click();
    await pen(oval(585, 200, 45, 45, 24));
    assert.match(await call("wait_for_move"), /kind=human_looked_closer what="the sky"/);
    assert((await raw("look", { view: "closer" }))[0].data!.length > 2000);
    await call("turn_page", { text: "In the paint lives a town.", way: "zoom_in", ...place });
    await at(2);
    await call("turn_page", { text: "It was a stamp.", way: "zoom_out", spot: { at: [70, 30], size: 16 }, ...place });
    await at(3);
    for (const n of [2, 1, 0]) {
      await page.getByRole("button", { name: "Previous page" }).click();
      await at(n);
    }
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
