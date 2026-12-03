import type { Channel, SendResult } from "../shared/protocol";
import { defaultChannel, memberChannels } from "./channels";
import { callHost, describeError } from "./native";
import { type Capture, captureKey, getSettings } from "./settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  empty: $("empty"),
  captured: $("captured"),
  kind: $("kind"),
  capturedAt: $("captured-at"),
  title: $("title"),
  url: $("url"),
  note: $("note"),
  form: $<HTMLFormElement>("form"),
  selection: $<HTMLTextAreaElement>("selection"),
  selectionBlock: $("selection-block"),
  tweet: $<HTMLTextAreaElement>("tweet"),
  tweetBlock: $("tweet-block"),
  comment: $<HTMLTextAreaElement>("comment"),
  summarize: $<HTMLInputElement>("summarize"),
  summarizeHint: $("summarize-hint"),
  channel: $<HTMLSelectElement>("channel"),
  refresh: $<HTMLButtonElement>("refresh-channels"),
  send: $<HTMLButtonElement>("send"),
  status: $("status"),
  preview: $<HTMLDetailsElement>("preview"),
  previewText: $("preview-text"),
};

const KIND_LABEL = { page: "Page", selection: "Selection", link: "Link", tweet: "X post" } as const;

let windowId = -1;
let capture: Capture | null = null;
let sending = false;

function setStatus(kind: "progress" | "ok" | "error" | null, text = "") {
  els.status.hidden = kind === null;
  if (kind) els.status.dataset.kind = kind;
  els.status.textContent = text;
}

const isTweet = () => capture?.kind === "tweet";

function canSummarize(): boolean {
  if (!capture) return false;
  if (isTweet()) return Boolean(els.tweet.value.trim());
  return Boolean(capture.pageText.trim() || els.selection.value.trim());
}

function updateSummarizeAvailability() {
  const ok = canSummarize();
  els.summarize.disabled = !ok;
  if (!ok) els.summarize.checked = false;
  els.summarizeHint.hidden = ok;
  els.summarizeHint.textContent =
    capture?.kind === "link"
      ? "Links are not fetched, so there is nothing to summarize unless you add a selection."
      : "No page text was captured, so there is nothing to summarize.";
}

async function render(next: Capture | null) {
  capture = next;
  els.empty.hidden = Boolean(capture);
  els.captured.hidden = !capture;
  els.form.hidden = !capture;
  els.preview.hidden = true;
  if (!capture) return;

  setStatus(null);
  els.kind.textContent = KIND_LABEL[capture.kind];
  els.capturedAt.textContent = `captured ${new Date(capture.capturedAt).toLocaleTimeString()}`;
  els.title.textContent = capture.title || "(untitled)";
  els.url.textContent = capture.url;
  els.note.hidden = !capture.note;
  els.note.textContent = capture.note ?? "";
  els.selection.value = capture.selection;
  els.tweet.value = capture.tweetMarkdown ?? "";
  els.tweetBlock.hidden = !isTweet();
  els.selectionBlock.hidden = isTweet();
  els.comment.value = "";
  const settings = await getSettings();
  els.summarize.checked = settings.summarizeByDefault;
  updateSummarizeAvailability();
  els.comment.focus();
}

function option(ch: Channel, label = `#${ch.name}`): HTMLOptionElement {
  const o = document.createElement("option");
  o.value = ch.channelId;
  o.textContent = label;
  return o;
}

async function loadChannels(force = false) {
  const previous = els.channel.value;
  els.channel.replaceChildren();
  const settings = await getSettings();
  // The default channel is always there, even before resolution or if listing fails.
  const def: Channel = { channelId: settings.channelId, name: settings.channelName };
  els.channel.append(option(def, `#${def.name} (default)`));

  els.refresh.disabled = true;
  try {
    const channels = await memberChannels(force);
    for (const ch of channels) if (ch.channelId !== def.channelId) els.channel.append(option(ch));
  } catch (err) {
    if (force) setStatus("error", `Could not list channels.\n${describeError(err)}`);
  } finally {
    els.refresh.disabled = false;
  }
  if (previous && [...els.channel.options].some((o) => o.value === previous)) els.channel.value = previous;
}

async function send(event: SubmitEvent) {
  event.preventDefault();
  if (!capture || sending) return;
  sending = true;
  els.send.disabled = true;
  els.preview.hidden = true;
  els.form.setAttribute("aria-busy", "true");

  try {
    let channelId = els.channel.value;
    let channelName = els.channel.selectedOptions[0]?.textContent ?? "";
    if (!channelId) {
      setStatus("progress", "Resolving the default channel…");
      const ch = await defaultChannel();
      channelId = ch.channelId;
      channelName = `#${ch.name}`;
      await loadChannels();
    }

    const summarize = els.summarize.checked && canSummarize();
    setStatus("progress", summarize ? "Starting…" : "Posting…");
    const settings = await getSettings();
    const result = await callHost<SendResult>(
      {
        type: "send",
        channelId,
        url: capture.url,
        title: capture.title,
        selection: isTweet() ? "" : els.selection.value,
        tweetMarkdown: isTweet() ? els.tweet.value : undefined,
        comment: els.comment.value,
        pageText: summarize ? capture.pageText : undefined,
        summarize,
        model: settings.piModel,
      },
      (stage) =>
        setStatus("progress", stage === "summarizing" ? "Summarizing with Pi… (can take a minute)" : "Posting to Buzz…"),
    );
    setStatus("ok", `Posted to ${channelName.replace(/ \(default\)$/, "")}.\nEvent ${result.eventId}`);
    els.previewText.textContent = result.content;
    els.preview.hidden = false;
  } catch (err) {
    setStatus("error", describeError(err));
  } finally {
    sending = false;
    els.send.disabled = false;
    els.form.removeAttribute("aria-busy");
  }
}

async function init() {
  windowId = (await chrome.windows.getCurrent()).id ?? -1;
  const key = captureKey(windowId);
  const { [key]: stored } = await chrome.storage.session.get(key);
  await render((stored as Capture | undefined) ?? null);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[key] && !sending) void render((changes[key].newValue as Capture) ?? null);
    if (area === "sync" && (changes.channelId || changes.channelName)) void loadChannels();
  });

  els.form.addEventListener("submit", (e) => void send(e));
  els.selection.addEventListener("input", updateSummarizeAvailability);
  els.tweet.addEventListener("input", updateSummarizeAvailability);
  els.refresh.addEventListener("click", () => void loadChannels(true));
  $("open-options").addEventListener("click", (e) => {
    e.preventDefault();
    void chrome.runtime.openOptionsPage();
  });
  await loadChannels();
}

void init();
