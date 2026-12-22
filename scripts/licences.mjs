// Collects the licences of everything that ends up in dist/. Run after a dependency was added: npm run licences
import { build } from "esbuild";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const common = { bundle: true, write: false, metafile: true, logLevel: "error", outdir: "x" };
const server = await build({ ...common, entryPoints: ["src/server/main.ts", "src/server/monitor.ts"], platform: "node", format: "cjs", loader: { ".html": "text" }, logOverride: { "empty-import-meta": "silent" } });
const page = await build({ ...common, entryPoints: ["src/canvas/main.tsx"], format: "esm", external: ["module"], loader: { ".woff2": "empty", ".woff": "empty" } });
const folders = new Set(
  [server, page].flatMap((b) => Object.keys(b.metafile.inputs)).filter((f) => !f.startsWith("(disabled)")).flatMap((f) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(f)?.[0] ?? []),
);
const missing = [];
const parts = [...folders].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const file = readdirSync(folder).find((f) => /^licen[sc]e/i.test(f));
  if (!file) missing.push(name);
  const notice = existsSync(join(folder, "NOTICE")) ? `\n${readFileSync(join(folder, "NOTICE"), "utf8").trim()}\n` : "";
  return `=== ${name} ${version} (${license}) ===\n\n${file ? readFileSync(join(folder, file), "utf8").trim() : `Licence: ${license}`}\n${notice}`;
});
writeFileSync("THIRD_PARTY_LICENSES.txt", `dist/ contains the following software and fonts. Each keeps its own licence.\n\n${parts.join("\n\n")}`);
console.log(`${parts.length} packages${missing.length ? `; no licence file in: ${missing.join(", ")}` : ""}`);
