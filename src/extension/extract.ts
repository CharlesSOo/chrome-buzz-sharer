/**
 * Injected into the page with chrome.scripting (activeTab grant only). Defines
 * a function the service worker then calls in the same isolated world.
 */
import { Readability } from "@mozilla/readability";
import { captureArticle, focusedPost, type TweetCapture } from "./tweet/post";

export interface Extracted {
  title: string;
  selection: string;
  pageText: string;
  linkText: string;
  /** Set on an X/Twitter post page: the focused post, via the Tweet Markdown scraper. */
  tweet?: TweetCapture;
}

const MAX_PAGE_TEXT = 200_000;

function extract(linkUrl?: string): Extracted {
  const selection = window.getSelection()?.toString() ?? "";

  let tweet: TweetCapture | undefined;
  try {
    const article = focusedPost(document, location.href);
    if (article) tweet = captureArticle(article, location.href);
  } catch (err) {
    console.warn("[buzz-sharer] tweet scrape failed", err);
  }

  const title = document.title;
  return { title, selection, pageText: tweet ? "" : readablePageText(), linkText: linkUrl ? linkTextFor(linkUrl) : "", tweet };
}

function readablePageText(): string {
  let pageText = "";
  try {
    const article = new Readability(document.cloneNode(true) as Document).parse();
    pageText = article?.textContent ?? "";
  } catch {
    // fall through to innerText
  }
  if (!pageText.trim()) pageText = document.body?.innerText ?? "";
  return pageText
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_PAGE_TEXT);
}

function linkTextFor(linkUrl: string): string {
  for (const a of Array.from(document.querySelectorAll("a[href]"))) {
    if ((a as HTMLAnchorElement).href === linkUrl) {
      const text = (a.textContent ?? "").replace(/\s+/g, " ").trim() || a.getAttribute("title") || "";
      if (text) return text;
    }
  }
  return "";
}

(globalThis as unknown as { __buzzSharerExtract: typeof extract }).__buzzSharerExtract = extract;
