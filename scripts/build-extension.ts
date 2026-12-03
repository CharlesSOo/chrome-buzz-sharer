#!/usr/bin/env bun
/** Build the unpacked extension into dist/ (load it from there). */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const src = join(root, "src/extension");
const dist = join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

async function bundle(entry: string, format: "esm" | "iife") {
  const result = await Bun.build({
    entrypoints: [join(src, entry)],
    outdir: dist,
    target: "browser",
    format,
    minify: false,
    sourcemap: "none",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}

await bundle("background.ts", "esm");
await bundle("sidepanel.ts", "esm");
await bundle("options.ts", "esm");
// Injected with chrome.scripting.executeScript({ files }): a classic script.
await bundle("extract.ts", "iife");
// Declared content script on x.com / twitter.com (Share menu row).
await bundle("x-content.ts", "iife");

for (const file of ["manifest.json", "sidepanel.html", "options.html", "ui.css"]) {
  copyFileSync(join(src, file), join(dist, file));
}
console.log(`Extension built in ${dist}`);
