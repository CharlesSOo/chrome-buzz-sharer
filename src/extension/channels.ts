import type { Channel } from "../shared/protocol";
import { callHost } from "./native";
import { getSettings, saveSettings } from "./settings";

/** Resolve a channel name to exactly one channel via `buzz channels search --exact`. */
export async function resolveChannelName(name: string): Promise<Channel> {
  const clean = name.trim().replace(/^#/, "");
  const matches = await callHost<Channel[]>({ type: "channels", query: clean, exact: true });
  if (matches.length === 1 && matches[0]) return matches[0];
  if (matches.length === 0) throw new Error(`No Buzz channel named "${clean}" is visible to your identity.`);
  throw new Error(
    `"${clean}" matches ${matches.length} channels (${matches.map((c) => c.channelId).join(", ")}); pick one in Settings.`,
  );
}

/** The default channel from settings, resolving and storing its UUID on first use. */
export async function defaultChannel(): Promise<Channel> {
  const s = await getSettings();
  if (s.channelId) return { channelId: s.channelId, name: s.channelName };
  const ch = await resolveChannelName(s.channelName);
  await saveSettings({ channelId: ch.channelId, channelName: ch.name });
  return ch;
}

const CACHE_KEY = "channelsCache";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export async function memberChannels(force = false): Promise<Channel[]> {
  if (!force) {
    const { [CACHE_KEY]: cached } = await chrome.storage.local.get(CACHE_KEY);
    const c = cached as { at: number; channels: Channel[] } | undefined;
    if (c && Date.now() - c.at < CACHE_TTL_MS) return c.channels;
  }
  const channels = await callHost<Channel[]>({ type: "channels" });
  channels.sort((a, b) => a.name.localeCompare(b.name));
  await chrome.storage.local.set({ [CACHE_KEY]: { at: Date.now(), channels } });
  return channels;
}
