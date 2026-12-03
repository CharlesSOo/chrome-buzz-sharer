import type { Channel, HostError } from "../shared/protocol";
import { childEnv, DEFAULT_BUZZ_TIMEOUT_MS, type HostConfig } from "./config";
import { run, type RunResult, truncate } from "./exec";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isChannelId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

const EXIT_MEANING: Record<number, string> = {
  1: "bad input",
  2: "relay/network error",
  3: "auth error",
  4: "other error",
  5: "write conflict",
};

export class BuzzError extends Error {
  constructor(public readonly detail: HostError) {
    super(detail.message);
  }
}

/** Turn a failed buzz run into a HostError, keeping buzz's own words. */
export function buzzFailure(result: RunResult): HostError {
  if (result.spawnError) {
    return { source: "buzz", message: `could not start buzz: ${result.spawnError}`, exitCode: null };
  }
  if (result.timedOut) {
    return { source: "buzz", message: "buzz timed out", exitCode: null, stderr: truncate(result.stderr, 8000) };
  }
  const stderr = result.stderr.trim();
  let code: string | undefined;
  let message: string | undefined;
  // buzz prints one JSON object on stderr; tolerate log lines before it.
  const lastLine = stderr.split("\n").filter(Boolean).pop() ?? "";
  for (const candidate of [stderr, lastLine]) {
    try {
      const parsed = JSON.parse(candidate) as { error?: unknown; message?: unknown };
      if (typeof parsed.message === "string") {
        message = parsed.message;
        code = typeof parsed.error === "string" ? parsed.error : undefined;
        break;
      }
    } catch {
      // not JSON
    }
  }
  const exit = result.exitCode ?? -1;
  return {
    source: "buzz",
    code,
    exitCode: result.exitCode,
    message: message ?? (stderr || `buzz exited with code ${exit} (${EXIT_MEANING[exit] ?? "unknown"})`),
    stderr: truncate(stderr, 8000),
  };
}

async function buzz(cfg: HostConfig, args: string[], stdin?: string): Promise<string> {
  const result = await run([cfg.buzzPath, ...args], {
    stdin,
    env: childEnv(cfg),
    timeoutMs: cfg.buzzTimeoutMs ?? DEFAULT_BUZZ_TIMEOUT_MS,
  });
  if (result.exitCode !== 0) throw new BuzzError(buzzFailure(result));
  return result.stdout;
}

function parseJson(stdout: string, what: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new BuzzError({ source: "buzz", message: `unexpected ${what} output from buzz: ${truncate(stdout, 500)}` });
  }
}

/** Own profile: proves the binary runs, credentials resolve and the relay answers. */
export async function whoami(cfg: HostConfig): Promise<string> {
  const data = parseJson(await buzz(cfg, ["users", "get"]), "users get");
  const profile = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!profile || typeof profile !== "object") return "unknown identity";
  const inner = (profile.profile && typeof profile.profile === "object" ? profile.profile : profile) as Record<
    string,
    unknown
  >;
  const name = [inner.display_name, inner.displayName, inner.name, profile.name].find(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
  const pubkey = typeof profile.pubkey === "string" ? profile.pubkey : undefined;
  if (name && pubkey) return `${name} (${pubkey.slice(0, 12)}…)`;
  return name ?? pubkey ?? "unknown identity";
}

function toChannels(data: unknown): Channel[] {
  if (!Array.isArray(data)) return [];
  return data
    .map((c) => c as Record<string, unknown>)
    .filter((c) => typeof c.channel_id === "string" && c.channel_id)
    .map((c) => ({
      channelId: c.channel_id as string,
      name: typeof c.name === "string" ? c.name : (c.channel_id as string),
      visibility: typeof c.visibility === "string" ? c.visibility : null,
    }));
}

export async function listChannels(cfg: HostConfig): Promise<Channel[]> {
  return toChannels(parseJson(await buzz(cfg, ["channels", "list", "--member"]), "channels list"));
}

export async function searchChannels(cfg: HostConfig, query: string, exact: boolean): Promise<Channel[]> {
  // `--query=<q>` so a query starting with "-" is never read as a flag.
  const args = ["channels", "search", `--query=${query}`];
  if (exact) args.push("--exact");
  return toChannels(parseJson(await buzz(cfg, args), "channels search"));
}

export interface PostResult {
  eventId: string;
  accepted: boolean;
}

export async function postMessage(cfg: HostConfig, channelId: string, content: string): Promise<PostResult> {
  if (!isChannelId(channelId)) {
    throw new BuzzError({ source: "host", message: `not a channel UUID: ${channelId}` });
  }
  // Content goes over stdin (`--content -`): no argv length limits, no quoting.
  const stdout = await buzz(cfg, ["messages", "send", "--channel", channelId, "--content", "-"], content);
  const data = parseJson(stdout, "messages send") as Record<string, unknown>;
  const eventId = typeof data.event_id === "string" ? data.event_id : "";
  const accepted = data.accepted !== false;
  if (!accepted || !eventId) {
    throw new BuzzError({
      source: "buzz",
      message: `relay did not accept the message: ${typeof data.message === "string" && data.message ? data.message : truncate(stdout, 500)}`,
    });
  }
  return { eventId, accepted };
}
