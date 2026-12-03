import type {
  ChannelsRequest,
  DoctorResult,
  HostError,
  HostRequest,
  HostResponse,
  ProgressStage,
  SendRequest,
  SendResult,
} from "../shared/protocol";
import { BuzzError, isChannelId, listChannels, postMessage, searchChannels, whoami } from "./buzz";
import { composeMessage } from "./compose";
import { ConfigError, defaultConfigPath, type HostConfig, loadConfig } from "./config";
import { PiError, piCheck, summarize } from "./pi";

export const HOST_VERSION = "0.1.0";

export interface Context {
  /** Lazily loaded so `doctor` can report a missing config instead of crashing. */
  config: () => HostConfig;
  configPath: string;
  emit: (response: HostResponse) => void | Promise<void>;
}

export function defaultContext(emit: Context["emit"]): Context {
  const configPath = defaultConfigPath();
  return { config: () => loadConfig(configPath), configPath, emit };
}

class RequestError extends Error {
  constructor(public readonly detail: HostError) {
    super(detail.message);
  }
}

function toHostError(err: unknown): HostError {
  if (err instanceof BuzzError || err instanceof PiError || err instanceof RequestError) return err.detail;
  if (err instanceof ConfigError) return { source: "host", message: err.message };
  return { source: "host", message: err instanceof Error ? err.message : String(err) };
}

function str(value: unknown, field: string, { required = false } = {}): string {
  if (value === undefined || value === null) {
    if (required) throw new RequestError({ source: "host", message: `missing field: ${field}` });
    return "";
  }
  if (typeof value !== "string") throw new RequestError({ source: "host", message: `field ${field} must be a string` });
  return value;
}

export async function handleRequest(raw: unknown, ctx: Context): Promise<void> {
  const req = (raw ?? {}) as Partial<HostRequest>;
  const id = typeof req.id === "string" ? req.id : "";
  try {
    const data = await dispatch(req as HostRequest, ctx, (stage) => ctx.emit({ id, type: "progress", stage }));
    await ctx.emit({ id, type: "result", ok: true, data });
  } catch (err) {
    await ctx.emit({ id, type: "result", ok: false, error: toHostError(err) });
  }
}

async function dispatch(
  req: HostRequest,
  ctx: Context,
  progress: (stage: ProgressStage) => void | Promise<void>,
): Promise<unknown> {
  switch (req.type) {
    case "doctor":
      return doctor(ctx);
    case "channels":
      return channels(req, ctx.config());
    case "send":
      return send(req, ctx.config(), progress);
    default:
      throw new RequestError({ source: "host", message: `unknown request type: ${String((req as { type?: unknown }).type)}` });
  }
}

async function doctor(ctx: Context): Promise<DoctorResult> {
  const result: DoctorResult = {
    hostVersion: HOST_VERSION,
    configPath: ctx.configPath,
    buzz: { ok: false, detail: "not checked" },
    pi: { ok: false, detail: "not checked" },
  };
  let cfg: HostConfig;
  try {
    cfg = ctx.config();
  } catch (err) {
    result.buzz.detail = toHostError(err).message;
    result.pi.detail = result.buzz.detail;
    return result;
  }

  result.buzz.path = cfg.buzzPath;
  result.pi.path = cfg.piPath;
  const [buzz, pi] = await Promise.allSettled([whoami(cfg), piCheck(cfg)]);

  if (buzz.status === "fulfilled") {
    result.buzz = { ...result.buzz, ok: true, identity: buzz.value, detail: `signed in as ${buzz.value}` };
  } else {
    const e = toHostError(buzz.reason);
    result.buzz.detail = [e.code, e.message].filter(Boolean).join(": ");
  }

  if (!cfg.piPath) {
    result.pi.detail = "pi not configured (summaries disabled); rerun install-host after installing pi";
  } else if (pi.status === "fulfilled") {
    const { version, missingFlags } = pi.value;
    result.pi.version = version;
    result.pi.ok = missingFlags.length === 0;
    result.pi.detail = result.pi.ok
      ? `pi ${version}`
      : `pi ${version} does not list ${missingFlags.join(", ")} in --help; update pi or adjust piExtraArgs in the host config`;
  } else {
    result.pi.detail = toHostError(pi.reason).message;
  }
  return result;
}

async function channels(req: ChannelsRequest, cfg: HostConfig) {
  const query = str(req.query, "query").trim();
  return query ? searchChannels(cfg, query, req.exact === true) : listChannels(cfg);
}

async function send(
  req: SendRequest,
  cfg: HostConfig,
  progress: (stage: ProgressStage) => void | Promise<void>,
): Promise<SendResult> {
  const channelId = str(req.channelId, "channelId", { required: true });
  if (!isChannelId(channelId)) throw new RequestError({ source: "host", message: `not a channel UUID: ${channelId}` });
  const url = str(req.url, "url", { required: true });
  const title = str(req.title, "title");
  const selection = str(req.selection, "selection");
  const comment = str(req.comment, "comment");
  const pageText = str(req.pageText, "pageText");
  const model = str(req.model, "model");
  const tweetMarkdown = str(req.tweetMarkdown, "tweetMarkdown");

  let summary: string | undefined;
  if (req.summarize === true) {
    await progress("summarizing");
    summary = await summarize(cfg, { title, url, pageText, selection, comment, tweetMarkdown, model });
  }

  const content = composeMessage({ url, title, comment, summary, selection, tweetMarkdown });
  await progress("posting");
  const posted = await postMessage(cfg, channelId, content);
  return { eventId: posted.eventId, accepted: posted.accepted, content, summary };
}
