// The drawing tools with a real mouse in Chrome. The page alone, without a server.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { oval, type Point, through } from "../src/engine/geometry.ts";

const shots = process.env.TRIP_SHOTS;

test("draw a character with the tools, and bring it to life", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.setDefaultTimeout(8000);
    await page.goto(pathToFileURL(join(import.meta.dirname, "../build/index.html")).href);
    const shot = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, name + ".png") })));
    const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const pen = async (p: Point[]) => {
      await page.mouse.move(...p[0]);
      await page.mouse.down();
      for (const q of p.slice(1)) await page.mouse.move(...q);
      await page.mouse.up();
    };
    const strokes = () => page.evaluate(() => (window as any).trip.session.world.strokes as { p: Point[]; w?: number[]; s?: number; in?: number }[]);

    const covered = () => page.locator("canvas").evaluate((c) => [c.clientWidth, c.clientHeight]);
    assert.deepEqual(await covered(), [1000, 700]);
    await press("Brush");
    await press("Smooth");
    await press("Mirror");
    await press("Thick line");
    await shot("tools-1-empty");
    const half = (cx: number, cy: number, a: number, b: number) => oval(cx, cy, a, b, 60).slice(15, 46);
    await pen(half(500, 380, 95, 80)); // body
    await pen(half(500, 245, 70, 60)); // head
    await pen(through([455, 200], [430, 150], [478, 188])); // ears
    await pen(through([462, 452], [455, 500], [440, 505])); // legs
    await pen(through([410, 360], [370, 400], [362, 420])); // arms
    await press("Normal line");
    await pen(oval(474, 238, 11, 14, 16)); // eyes
    await pen(through([500, 262], [490, 276], [474, 272])); // mouth
    let now = await strokes();
    assert.equal(now.length, 2 + 5 * 2 - 0, "halves are joined, the rest are twins");
    assert(new Set(now[0].w).size > 3, "the brush should vary");
    await press("Fill");
    await press("Brown pen");
    await page.mouse.click(500, 420);
    await page.mouse.click(500, 215);
    await press("White pen");
    await page.mouse.click(474, 238);
    await page.mouse.click(526, 238);
    now = await strokes();
    assert.deepEqual([now[0].in, now[1].in], [6, 6]);
    assert.equal(now.filter((s) => s.in === 3).length, 2);
    await shot("tools-2-drawn");
    await press("Eraser");
    await page.mouse.click(438, 165);
    assert.equal((await strokes()).length, now.length - 1);
    await page.keyboard.press("ControlOrMeta+z");
    assert.equal((await strokes()).length, now.length);
    await press("Bring it to life");
    await page.waitForTimeout(4000);
    await shot("tools-3-alive");
    assert.equal(await page.getByRole("button", { name: "Mirror" }).count(), 0);
    /** Share of the page under buttons. */
    const inTheWay = () => page.evaluate(() => [...document.querySelectorAll("nav > *, .strip, .corner")].reduce((a, e) => a + e.clientWidth * e.clientHeight, 0) / (innerWidth * innerHeight));
    assert.equal(await page.getByRole("button", { name: "Brush" }).count(), 0, "the tools fold away when it comes alive");
    assert(await inTheWay() < 0.06, `${await inTheWay()}`);
    // The world stands still from the first touch until a moment after the last stroke.
    const moment = () => page.evaluate(() => { const { session } = (window as any).trip, w = session.world; return { tick: session.tick, x: w.hero.x + w.pan, things: w.props.length }; });
    const line = async (x: number) => { await page.mouse.move(x, 180); await page.mouse.down(); await page.mouse.move(x + 20, 220); await page.mouse.move(x + 40, 180); };
    await page.keyboard.press("p");
    assert.equal(await page.locator("canvas").getAttribute("data-tool"), "pen");
    await page.waitForTimeout(300);
    await line(720);
    const still = await moment();
    await page.waitForTimeout(500);
    assert.deepEqual(await moment(), still, "still while the pen is down");
    await page.mouse.up();
    await page.waitForTimeout(500);
    assert.deepEqual(await moment(), still, "and between two strokes");
    await line(780);
    await page.mouse.up();
    await press("Tools");
    await press("Red pen");
    await page.waitForTimeout(1500);
    assert.deepEqual(await moment(), still, "and while they pick a colour");
    await page.waitForTimeout(1500);
    const moving = await moment();
    assert(moving.tick > still.tick + 10 && moving.x !== still.x, "then it goes on");
    assert.equal(moving.things, still.things + 1, "with both strokes as one thing");
    await page.mouse.click(900, 200);
    const tapped = (await moment()).tick;
    await page.waitForTimeout(250);
    assert((await moment()).tick > tapped + 5, "a tap does not stop it");
    await press("Tools");
    // Colour and erase while it walks.
    await press("Tools");
    await press("Fill");
    await press("Pink pen");
    await shot("tools-4-open-alive");
    const belly = await page.evaluate(() => { const h = (window as any).trip.session.world.hero; return [h.x, h.y - h.h * h.k * 0.35]; });
    await page.mouse.click(belly[0], belly[1]);
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => (window as any).trip.session.world.figure().some((f: any) => f.s.in === 7)), "the walking character should turn pink");
    await press("Tools");
    // Keys do the same with the tools folded, but not while typing.
    const held = () => page.locator("canvas").getAttribute("data-tool");
    await page.keyboard.press("b");
    assert.equal(await held(), "brush");
    const talk = page.getByRole("textbox"), size = () => talk.evaluate((e) => [e.clientWidth, e.clientHeight]);
    const [wide, low] = await size();
    assert(wide > 500, String(wide));
    const words = "every evening the owl counts the trees, and there is always one more than yesterday. ".repeat(3).trim();
    await talk.fill(words);
    assert((await size())[1] > low + 40, "it should grow with the text");
    await shot("tools-5-talk");
    await page.keyboard.press("Enter");
    assert.equal(await talk.inputValue(), "");
    assert.equal(await held(), "brush");
    assert.deepEqual(await page.evaluate(() => (window as any).trip.session.world.wishes.map((q: any) => q.text)), [words], "their words hang on the page as a balloon");
    await press("More");
    await shot("tools-6-more");
    const fits = () => page.evaluate(() => [...document.querySelectorAll("button, textarea")].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && (!e.closest("nav") || e.scrollWidth <= e.clientWidth + 1); }));
    assert(await fits(), "every button should be on the page and show its whole text");
    assert.deepEqual(await page.locator(".more [role=group] button").allTextContents(), ["Read the book", "Pop this page up", "Watch its origin", "Start over"], "nothing steers the character");
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("button", { name: "Start over" }).count(), 0, "the menu closes");
    await page.setViewportSize({ width: 390, height: 760 });
    await page.waitForTimeout(400);
    await shot("tools-7-phone");
    assert(await fits(), "also on a phone");
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(300);
    assert.deepEqual(await covered(), [1000, 700]);
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
  }
});
