import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";

/**
 * Host configuration, written by the installer. Chrome starts native hosts
 * with a minimal environment, so executables are absolute paths and PATH for
 * child processes comes from here (captured at install time, needed when
 * `pi` is a `#!/usr/bin/env node` script).
 */
export interface HostConfig {
  buzzPath: string;
  piPath?: string;
  /** PATH given to buzz and pi. */
  path?: string;
  /** Extra environment for children, e.g. BUZZ_RELAY_URL. Never put keys in the browser; this file is local. */
  env?: Record<string, string>;
  /** Extra hardening flags for pi, on top of the mandatory -p --no-session --no-tools. */
  piExtraArgs?: string[];
  piTimeoutMs?: number;
  buzzTimeoutMs?: number;
  /** Maximum characters of page text handed to pi. */
  maxPageChars?: number;
}

export const DEFAULT_PI_EXTRA_ARGS = ["--no-context-files", "--no-skills", "--no-prompt-templates"];
export const DEFAULT_PI_TIMEOUT_MS = 180_000;
export const DEFAULT_BUZZ_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_PAGE_CHARS = 60_000;

export function homeDir(): string {
  return process.env.HOME || homedir() || userInfo().homedir;
}

export function defaultConfigPath(): string {
  return process.env.CHROME_BUZZ_SHARER_CONFIG || join(homeDir(), ".config", "chrome-buzz-sharer", "config.json");
}

export class ConfigError extends Error {}

export function loadConfig(path = defaultConfigPath()): HostConfig {
  if (!existsSync(path)) {
    throw new ConfigError(`host config not found at ${path}; run \`bun run install-host\` in the chrome-buzz-sharer checkout`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new ConfigError(`host config at ${path} is not valid JSON: ${(err as Error).message}`);
  }
  const cfg = raw as Partial<HostConfig>;
  if (typeof cfg.buzzPath !== "string" || !cfg.buzzPath.startsWith("/")) {
    throw new ConfigError(`host config at ${path} needs an absolute "buzzPath"`);
  }
  if (cfg.piPath !== undefined && (typeof cfg.piPath !== "string" || !cfg.piPath.startsWith("/"))) {
    throw new ConfigError(`host config at ${path}: "piPath" must be an absolute path`);
  }
  return cfg as HostConfig;
}

/**
 * Environment for child processes: whatever Chrome gave the host (HOME,
 * TMPDIR and friends, which buzz needs to reach the keychain and the paired
 * desktop), with PATH replaced by the configured one and config.env on top.
 */
export function childEnv(cfg: HostConfig): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.HOME ||= homeDir();
  env.PATH = cfg.path || "/usr/bin:/bin:/usr/sbin:/sbin";
  for (const [key, value] of Object.entries(cfg.env ?? {})) {
    if (typeof value === "string") env[key] = value;
  }
  return env;
}
