/** Messages exchanged between the extension and the native host. */

export const HOST_NAME = "com.enrichlayer.buzz_sharer";

export interface DoctorRequest {
  id: string;
  type: "doctor";
}

export interface ChannelsRequest {
  id: string;
  type: "channels";
  /** Name to search for. Omitted: list channels the identity is a member of. */
  query?: string;
  exact?: boolean;
}

export interface SendRequest {
  id: string;
  type: "send";
  channelId: string;
  url: string;
  title: string;
  selection?: string;
  comment?: string;
  pageText?: string;
  /** X/Twitter post as Markdown (Tweet Markdown format). Replaces the title link and quote; Pi summarizes it. */
  tweetMarkdown?: string;
  summarize: boolean;
  /** Pi model; empty or omitted means Pi's own default. */
  model?: string;
}

export type HostRequest = DoctorRequest | ChannelsRequest | SendRequest;

export type ErrorSource = "buzz" | "pi" | "host";

export interface HostError {
  source: ErrorSource;
  message: string;
  /** Category from buzz's stderr JSON (e.g. "auth_error"). */
  code?: string;
  exitCode?: number | null;
  /** Raw stderr, truncated. Shown verbatim in the UI. */
  stderr?: string;
}

export interface Channel {
  channelId: string;
  name: string;
  visibility?: string | null;
}

export interface CheckResult {
  ok: boolean;
  detail: string;
}

export interface DoctorResult {
  hostVersion: string;
  configPath: string;
  buzz: CheckResult & { path?: string; identity?: string };
  pi: CheckResult & { path?: string; version?: string };
}

export interface SendResult {
  eventId: string;
  accepted: boolean;
  content: string;
  summary?: string;
}

export type ProgressStage = "summarizing" | "posting";

export type HostResponse =
  | { id: string; type: "progress"; stage: ProgressStage }
  | { id: string; type: "result"; ok: true; data: unknown }
  | { id: string; type: "result"; ok: false; error: HostError };
