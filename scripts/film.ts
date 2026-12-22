// Saves the film of a stored session as a video, by pressing the buttons in the cinema. Needs Chrome and `npm run build`.
// Usage: npm run film -- .trip/<session-id> film.mp4
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { longest } from "../src/film/material.ts";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error("Usage: npm run film -- <session folder> <film.mp4>");
const entries = longest(readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))), film = JSON.parse(readFileSync(join(dir, "film.json"), "utf8"));
const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => console.error("page error", e.message));
  await page.goto(pathToFileURL(join(import.meta.dirname, "../build/index.html")).href);
  await page.waitForFunction(() => "trip" in window);
  await page.evaluate((premiere) => { const { trip } = window as any; trip.premiere = premiere; trip.refresh(); }, { film, entries });
  await page.getByRole("button", { name: "Play it" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "Skip" }).click();
  const start = Date.now(), waiting = page.waitForEvent("download", { timeout: 400_000 });
  await page.getByRole("button", { name: "Save the film" }).click();
  await (await waiting).saveAs(out);
  console.log(`${out}: ${film.title}, ${film.look}, saved in ${((Date.now() - start) / 1000).toFixed(0)} s`);
} finally {
  await browser.close();
}
