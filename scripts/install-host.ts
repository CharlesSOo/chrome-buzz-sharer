#!/usr/bin/env bun
/**
 * Build and install the native messaging host.
 *
 *   bun run install-host [--buzz /abs/path] [--pi /abs/path] [--extension-id id]...
 *
 * 1. Compiles src/host/main.ts into a single binary (no PATH or bun needed at runtime).
 * 2. Copies it to ~/Library/Application Support/chrome-buzz-sharer/ (Linux: ~/.local/share/...).
 * 3. Detects buzz and pi and writes ~/.config/chrome-buzz-sharer/config.json, keeping other keys.
 * 4. Writes the host manifest for Chrome (and Chromium/Brave/Edge/Arc if present), allowing only
 *    the extension ID pinned by the `key` in src/extension/manifest.json.
 */
import { accessSync, chmodSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_PI_EXTRA_ARGS, type HostConfig } from "../src/host/config";
import { extensionIdFromKey, HOST_NAME } from "./lib/extension-id";
import { configPath, home, hostManifestTargets, installDir } from "./lib/paths";

const root = join(import.meta.dir, "..");
const { values: args } = parseArgs({
  options: {
    buzz: { type: "string" },
    pi: { type: "string" },
    "extension-id": { type: "string", multiple: true },
    "skip-build": { type: "boolean" },
  },
});

function isExecutable(path: string | undefined | null): path is string {
  if (!path || !path.startsWith("/")) return false;
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function detect(label: string, explicit: string | undefined, candidates: (string | null | undefined)[]): string | undefined {
  if (explicit) {
    if (!isExecutable(explicit)) throw new Error(`--${label} ${explicit} is not an executable absolute path`);
    return explicit;
  }
  return candidates.find(isExecutable) ?? undefined;
}

// 1. Build.
const built = join(root, "build/buzz-sharer-host");
if (!args["skip-build"] || !existsSync(built)) {
  console.log("Compiling native host…");
  const proc = Bun.spawnSync(
    [process.execPath, "build", join(root, "src/host/main.ts"), "--compile", "--outfile", built],
    { cwd: root, stdout: "inherit", stderr: "inherit" },
  );
  if (proc.exitCode !== 0) process.exit(proc.exitCode ?? 1);
}

// 2. Install the binary.
const dir = installDir();
mkdirSync(dir, { recursive: true });
const binary = join(dir, "buzz-sharer-host");
copyFileSync(built, binary);
chmodSync(binary, 0o755);

// 3. Config.
const buzzPath = detect("buzz", args.buzz, [Bun.which("buzz"), join(home(), ".local/bin/buzz"), "/opt/homebrew/bin/buzz", "/usr/local/bin/buzz"]);
const piPath = detect("pi", args.pi, [Bun.which("pi"), join(home(), ".pi/agent/bin/pi"), "/opt/homebrew/bin/pi", "/usr/local/bin/pi"]);
if (!buzzPath) {
  console.error("Could not find the buzz CLI. Install Buzz, or pass --buzz /absolute/path/to/buzz.");
  process.exit(1);
}

const cfgPath = configPath();
let existing: Partial<HostConfig> = {};
if (existsSync(cfgPath)) {
  try {
    existing = JSON.parse(readFileSync(cfgPath, "utf8"));
  } catch {
    console.warn(`Existing ${cfgPath} is not valid JSON; replacing it.`);
  }
}
// PATH for children: this shell's PATH plus the tools' own directories, so a
// `#!/usr/bin/env node` pi script still finds node under Chrome's bare environment.
const pathEntries = [
  ...(piPath ? [dirname(piPath)] : []),
  dirname(buzzPath),
  ...(process.env.PATH ?? "").split(delimiter),
  "/usr/bin",
  "/bin",
].filter((p) => p.startsWith("/"));
const config: HostConfig = {
  piExtraArgs: DEFAULT_PI_EXTRA_ARGS,
  ...existing,
  buzzPath,
  piPath,
  path: [...new Set(pathEntries)].join(delimiter),
};
mkdirSync(dirname(cfgPath), { recursive: true, mode: 0o700 });
writeFileSync(cfgPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });

// 4. Host manifests.
const manifest = JSON.parse(readFileSync(join(root, "src/extension/manifest.json"), "utf8"));
if (typeof manifest.key !== "string") throw new Error("src/extension/manifest.json has no `key`; run `bun run gen-key`");
const ids = [extensionIdFromKey(manifest.key), ...(args["extension-id"] ?? [])];
for (const id of ids) if (!/^[a-p]{32}$/.test(id)) throw new Error(`not an extension ID: ${id}`);
const hostManifest = {
  name: HOST_NAME,
  description: "Buzz Sharer native host: posts to Buzz via the buzz CLI and summarizes with pi",
  path: binary,
  type: "stdio",
  allowed_origins: ids.map((id) => `chrome-extension://${id}/`),
};
const written: string[] = [];
for (const target of hostManifestTargets()) {
  mkdirSync(dirname(target.path), { recursive: true });
  writeFileSync(target.path, `${JSON.stringify(hostManifest, null, 2)}\n`);
  written.push(`  ${target.name}: ${target.path}`);
}

console.log(`
Installed native host ${HOST_NAME}
  binary:        ${binary}
  config:        ${cfgPath}
  buzz:          ${buzzPath}
  pi:            ${piPath ?? "NOT FOUND (AI summaries disabled; install pi and rerun, or pass --pi)"}
  extension ID:  ${ids.join(", ")}
Host manifests:
${written.join("\n")}

Next: load dist/ as an unpacked extension (chrome://extensions, Developer mode, Load unpacked),
check that its ID matches the one above, then open the extension's Settings and click "Test connection".`);
