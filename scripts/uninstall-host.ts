#!/usr/bin/env bun
/**
 * Remove the native host: manifests from every known browser, and the binary.
 * The config file is kept unless --purge is given.
 */
import { existsSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { configPath, hostManifestTargets, installDir } from "./lib/paths";

const { values: args } = parseArgs({ options: { purge: { type: "boolean" } } });

const removed: string[] = [];
function remove(path: string, opts: { recursive?: boolean } = {}) {
  if (!existsSync(path)) return;
  rmSync(path, { force: true, ...opts });
  removed.push(path);
}

for (const target of hostManifestTargets(true)) remove(target.path);
remove(installDir(), { recursive: true });
if (args.purge) remove(dirname(configPath()), { recursive: true });

console.log(removed.length ? `Removed:\n${removed.map((p) => `  ${p}`).join("\n")}` : "Nothing to remove.");
if (!args.purge) console.log(`Kept ${configPath()} (use --purge to delete it).`);
