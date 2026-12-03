/**
 * Service worker: toolbar button and context menus. Each invocation opens the
 * side panel (must happen synchronously inside the user gesture), captures
 * the page through the activeTab grant that gesture gives, and hands the
 * capture to the panel via chrome.storage.session.
 */
import type { Extracted } from "./extract";
import { type Capture, type CaptureKind, captureKey } from "./settings";
import { isXHost } from "./tweet/post";

const MENUS: { id: CaptureKind; title: string; contexts: NonNullable<chrome.contextMenus.CreateProperties["contexts"]> }[] = [
  { id: "page", title: "Send page to Buzz", contexts: ["page"] },
  { id: "selection", title: "Send selection to Buzz", contexts: ["selection"] },
  { id: "link", title: "Send link to Buzz", contexts: ["link"] },
];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const m of MENUS) chrome.contextMenus.create({ id: m.id, title: m.title, contexts: m.contexts });
  });
  // We open the panel ourselves so we also get action.onClicked (and activeTab).
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

chrome.action.onClicked.addListener((tab) => {
  openPanel(tab);
  void capture(tab, "page");
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  openPanel(tab);
  const kind = (MENUS.find((m) => m.id === info.menuItemId)?.id ?? "page") as CaptureKind;
  void capture(tab, kind, info);
});

// Handle for debugging from the service worker console and for the e2e test,
// which cannot click the toolbar button. Without an activeTab grant (or host
// permission) extraction fails and only the URL and title are captured.
(globalThis as unknown as { buzzSharer: unknown }).buzzSharer = { capture: (tab: chrome.tabs.Tab, kind: CaptureKind) => capture(tab, kind) };

function openPanel(tab: chrome.tabs.Tab) {
  // No await before this call: sidePanel.open must run inside the gesture.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => console.warn("sidePanel.open failed", err));
}

async function extract(tabId: number, linkUrl?: string): Promise<Extracted> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["extract.js"] });
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (link?: string) =>
      (globalThis as unknown as { __buzzSharerExtract: (l?: string) => unknown }).__buzzSharerExtract(link),
    args: [linkUrl ?? ""],
  });
  return frame?.result as Extracted;
}

async function capture(tab: chrome.tabs.Tab, kind: CaptureKind, info?: chrome.contextMenus.OnClickData) {
  const tabUrl = tab.url ?? info?.pageUrl ?? "";
  const result: Capture = {
    kind,
    url: tabUrl,
    title: tab.title ?? "",
    selection: info?.selectionText ?? "",
    pageText: "",
    sourceUrl: tabUrl,
    capturedAt: Date.now(),
  };

  if (tab.id !== undefined) {
    try {
      const page = await extract(tab.id, kind === "link" ? info?.linkUrl : undefined);
      result.title = page.title || result.title;
      // Script selection keeps line breaks; the menu's selectionText collapses them.
      result.selection = page.selection || result.selection;
      result.pageText = page.pageText;
      if (kind === "link") result.title = page.linkText || "";
      if (kind === "page" && page.tweet) {
        // On an X post page, "the page" is the focused post, scraped by Tweet Markdown.
        Object.assign(result, tweetCapture(page.tweet, tabUrl));
      }
    } catch (err) {
      result.note = `Could not read this page (${(err as Error).message}). Sharing the URL and title only.`;
    }
  }

  if (kind === "link") {
    result.url = info?.linkUrl ?? result.url;
    result.title ||= result.url;
    // The link target is not fetched, so there is no page text to summarize.
    result.pageText = "";
  }
  if (result.kind === "page") {
    // Toolbar / page menu: keep a selection only if the user has one.
    result.selection = result.selection.trim() ? result.selection : "";
  }

  await chrome.storage.session.set({ [captureKey(tab.windowId)]: result });
}

function tweetCapture(t: { url: string; title: string; markdown: string }, sourceUrl: string): Partial<Capture> {
  return {
    kind: "tweet",
    url: t.url,
    title: t.title,
    tweetMarkdown: t.markdown,
    selection: "",
    pageText: "",
    sourceUrl,
  };
}

const MAX_TWEET_MARKDOWN = 50_000;

/**
 * "Send to Buzz" row in X's Share menu (x-content.ts). The click is a user
 * gesture that Chrome carries over to this listener, so sidePanel.open is
 * called synchronously here, before anything is awaited. The capture is
 * stored either way, so if Chrome refuses to open the panel the user can open
 * it from the toolbar and find the post waiting.
 */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== "buzz-sharer:tweet") return;
  const tab = sender.tab;
  if (!tab || tab.windowId === undefined || !isXHost(sender.url ?? tab.url ?? "")) return;
  const t = msg.tweet as { url?: unknown; title?: unknown; markdown?: unknown } | undefined;
  if (typeof t?.url !== "string" || !/^https:\/\//.test(t.url) || typeof t.markdown !== "string") return;

  const opening = chrome.sidePanel.open({ windowId: tab.windowId });
  const result: Capture = {
    kind: "tweet",
    url: t.url,
    title: typeof t.title === "string" ? t.title : "Post on X",
    selection: "",
    pageText: "",
    tweetMarkdown: t.markdown.slice(0, MAX_TWEET_MARKDOWN),
    sourceUrl: sender.url ?? tab.url ?? t.url,
    capturedAt: Date.now(),
  };
  void (async () => {
    await chrome.storage.session.set({ [captureKey(tab.windowId)]: result });
    try {
      await opening;
      sendResponse({ opened: true });
    } catch (err) {
      sendResponse({ opened: false, error: (err as Error).message });
    }
  })();
  return true; // async sendResponse
});
