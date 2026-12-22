// Makes a video of a stored session, by playing its log again. Needs Chrome and ffmpeg, and `npm run build` before.
// Usage: npm run record -- .trip/<session-id>/events.jsonl video.mp4 [most seconds]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { readRuns } from "./replay.ts";

const root = join(import.meta.dirname, ".."), [file, out, most = "600"] = process.argv.slice(2);
if (!file || !out) throw new Error("Usage: npm run record -- <events.jsonl> <video.mp4> [most seconds]");
// Every page load is a run. The longest one is the story.
const run = readRuns(file).sort((a, b) => b.length - a.length)[0];
const { outputFiles } = await build({ entryPoints: [join(root, "scripts/record-page.ts")], bundle: true, write: false, format: "esm", external: ["module"], target: "chrome123", logLevel: "error" });
mkdirSync(dirname(resolve(out)), { recursive: true });
const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "30", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
const ended = new Promise<number | null>((done, fail) => ffmpeg.on("close", done).on("error", fail));
const browser = await chromium.launch({ channel: "chrome" });
try {
  // The page itself brings the fonts.
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  page.on("pageerror", (e) => console.error("page error", e.message));
  await page.exposeFunction("frame", (jpeg: string) => new Promise<void>((done) => (ffmpeg.stdin.write(Buffer.from(jpeg, "base64")) ? done() : void ffmpeg.stdin.once("drain", done))));
  await page.goto(pathToFileURL(join(root, "build/index.html")).href);
  await page.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())));
  await page.addScriptTag({ type: "module", content: outputFiles[0].text });
  await page.waitForFunction(() => "record" in window);
  const { frames, seconds } = await page.evaluate(([run, limit]) => (window as any).record(run, limit), [run, Number(most) * 30] as const);
  console.log(`${out}: ${frames} frames, ${seconds.toFixed(0)} s`);
} finally {
  await browser.close();
  ffmpeg.stdin.end();
}
if (await ended) throw new Error("ffmpeg failed");
