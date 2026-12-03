/** Settings in chrome.storage.sync, and the per-window capture in chrome.storage.session. */

export interface Settings {
  channelName: string;
  /** Resolved UUID for channelName; empty until resolved. */
  channelId: string;
  summarizeByDefault: boolean;
  /** Pi model; empty means Pi's own default. */
  piModel: string;
}

export const DEFAULT_SETTINGS: Settings = {
  channelName: "gen_frontier",
  channelId: "",
  summarizeByDefault: false,
  piModel: "",
};

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS as unknown as Record<string, unknown>);
  return { ...DEFAULT_SETTINGS, ...(stored as Partial<Settings>) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  await chrome.storage.sync.set(patch);
}

export type CaptureKind = "page" | "selection" | "link" | "tweet";

export interface Capture {
  kind: CaptureKind;
  url: string;
  title: string;
  selection: string;
  /** Readable page text (Readability, falling back to body text). Empty for links. */
  pageText: string;
  /** For kind "tweet": the post as Markdown (Tweet Markdown format). Posted as the body. */
  tweetMarkdown?: string;
  /** Page the capture came from (differs from url for links). */
  sourceUrl: string;
  capturedAt: number;
  /** Why extraction failed, e.g. on chrome:// pages. */
  note?: string;
}

export const captureKey = (windowId: number) => `capture:${windowId}`;

/** Upper bound on page text kept in the browser; the host truncates further for Pi. */
export const MAX_PAGE_TEXT = 200_000;
