import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HostConfig } from "../src/host/config";
import type { Context } from "../src/host/handlers";
import type { HostResponse } from "../src/shared/protocol";

export const FIXTURES = join(import.meta.dir, "fixtures");
export const FAKE_BUZZ = join(FIXTURES, "fake-buzz");
export const FAKE_PI = join(FIXTURES, "fake-pi");

export interface Invocation {
  name: "buzz" | "pi";
  argv: string[];
  stdin: string;
  cwd: string;
  path: string;
}

export function makeSandbox(env: Record<string, string> = {}, overrides: Partial<HostConfig> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "buzz-sharer-test-"));
  const logDir = mkdtempSync(join(dir, "log-"));
  const config: HostConfig = {
    buzzPath: FAKE_BUZZ,
    piPath: FAKE_PI,
    // The fakes are `#!/usr/bin/env bun` scripts, so bun must be on PATH.
    path: `${dirname(process.execPath)}:/usr/bin:/bin`,
    env: { FAKE_LOG_DIR: logDir, ...env },
    ...overrides,
  };
  const configPath = join(dir, "config.json");
  writeFileSync(configPath, JSON.stringify(config));

  const responses: HostResponse[] = [];
  const ctx: Context = { config: () => config, configPath, emit: (r) => void responses.push(r) };

  const invocations = (): Invocation[] =>
    readdirSync(logDir)
      .sort()
      .map((f) => JSON.parse(readFileSync(join(logDir, f), "utf8")) as Invocation);

  return { dir, config, configPath, ctx, responses, invocations };
}

export function lastResult(responses: HostResponse[]) {
  const r = responses.at(-1);
  if (!r || r.type !== "result") throw new Error(`no result: ${JSON.stringify(responses)}`);
  return r;
}
