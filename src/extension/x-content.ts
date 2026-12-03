/**
 * Content script on x.com / twitter.com: adds a "Send to Buzz" row to a
 * post's Share menu. Same technique as Tweet Markdown's "Copy as Markdown"
 * row (https://github.com/CharlesSOo/Tweet-markdown): clone X's own
 * "Copy link" row and swap only the icon and label, so X's classes and inline
 * styles carry over. Both rows can coexist; ours sits below Tweet Markdown's.
 */
import { captureArticle } from "./tweet/post";

const LABEL = "Send to Buzz";
const MARK = "buzzSharer"; // data-buzz-sharer
const TWEET_MD_MARK = "[data-tweet-ai]";

// Paper plane at X's 2px outline weight; only shapes go into X's own <svg>.
const SEND_ICON =
  '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z"/>';

// Mirrors X's own "Copied to clipboard" toast (from Tweet Markdown).
function toast(text: string) {
  const el = document.createElement("div");
  el.textContent = text;
  el.style.cssText =
    "position:fixed;bottom:32px;left:50%;z-index:2147483647;padding:12px 16px;border-radius:4px;background:rgb(29,155,240);color:#fff;font:400 15px/20px TwitterChirp,-apple-system,system-ui,sans-serif;box-shadow:rgba(101,119,134,.2) 0 0 15px,rgba(101,119,134,.15) 0 0 3px 1px;transform:translate(-50%,8px);opacity:0;transition:opacity .2s,transform .2s;pointer-events:none;";
  document.body.appendChild(el);
  requestAnimationFrame(() => {
    el.style.opacity = "1";
    el.style.transform = "translate(-50%,0)";
  });
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 200);
  }, 3200);
}

function send(article: Element) {
  let tweet: ReturnType<typeof captureArticle>;
  try {
    tweet = captureArticle(article, location.href);
  } catch (err) {
    console.error("[buzz-sharer]", err);
    toast(`Could not read this post: ${(err as Error).message}`);
    return;
  }
  // Sent synchronously from the click handler so the user gesture reaches the
  // service worker, which opens the side panel.
  chrome.runtime
    .sendMessage({ type: "buzz-sharer:tweet", tweet })
    .then((res: { opened?: boolean; error?: string } | undefined) => {
      if (!res?.opened) {
        toast("Post captured. Click the Buzz Sharer toolbar button to open the panel and send it.");
        if (res?.error) console.warn("[buzz-sharer] sidePanel.open:", res.error);
      }
    })
    .catch((err: Error) => {
      console.error("[buzz-sharer]", err);
      toast(`Buzz Sharer: ${err.message}. Reload the page if the extension was just updated.`);
    });
}

function build(menu: Element, copyLink: HTMLElement, article: Element): HTMLElement {
  const item = copyLink.cloneNode(true) as HTMLElement;
  for (const el of [item, ...Array.from(item.querySelectorAll("*"))]) {
    el.removeAttribute("id");
    el.removeAttribute("data-testid");
  }
  item.removeAttribute("data-highlighted");
  item.style.removeProperty("background-color");
  item.dataset[MARK] = "";

  const svg = item.querySelector("svg");
  if (svg) {
    svg.removeAttribute("data-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.innerHTML = SEND_ICON;
  }

  const label = document
    .createTreeWalker(item, NodeFilter.SHOW_TEXT, (n) =>
      n.nodeValue?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    )
    .nextNode();
  if (label) label.nodeValue = LABEL;

  // xds animates a shared highlight behind the hovered row; classic paints the row itself.
  const highlight = menu.querySelector<HTMLElement>('[data-slot="xds-menu-highlight"]');
  item.addEventListener("pointerenter", () => {
    if (highlight) {
      for (const el of Array.from(menu.querySelectorAll("[data-highlighted]"))) el.removeAttribute("data-highlighted");
      item.setAttribute("data-highlighted", "");
      Object.assign(highlight.style, { top: `${item.offsetTop}px`, height: `${item.offsetHeight}px`, opacity: "1" });
    } else if (label?.parentElement) {
      item.style.backgroundColor = `color-mix(in srgb, ${getComputedStyle(label.parentElement).color} 6%, transparent)`;
    }
  });
  item.addEventListener("pointerleave", () => {
    item.removeAttribute("data-highlighted");
    if (highlight) highlight.style.opacity = "0";
    else item.style.removeProperty("background-color");
  });

  item.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    send(article);
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  return item;
}

// The post whose control was pressed last: the fallback when a menu doesn't name its trigger.
let lastArticle: Element | null = null;
document.addEventListener(
  "pointerdown",
  (e) => {
    const article = (e.target as Element | null)?.closest?.("article");
    if (article) lastArticle = article;
  },
  true,
);

function sync(menu: Element) {
  const copyLink = Array.from(
    menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-tweet-ai]):not([data-buzz-sharer])'),
  ).find((el) => el.querySelector('svg[data-icon*="link"]') || /^copy link$/i.test(el.textContent?.trim() ?? ""));
  if (!copyLink) return; // not the share menu

  let item = menu.querySelector<HTMLElement>("[data-buzz-sharer]");
  if (!item) {
    const labelledBy = menu.getAttribute("aria-labelledby");
    const article = (labelledBy && document.getElementById(labelledBy)?.closest("article")) || lastArticle;
    if (!article) return console.warn("[buzz-sharer] share menu without a post", menu);
    item = build(menu, copyLink, article);
  }
  // Below Copy link, or below Tweet Markdown's row when that extension is installed: both
  // extensions re-position their rows on every mutation, so we must not fight over one slot.
  const anchor = menu.querySelector(TWEET_MD_MARK) ?? copyLink;
  if (anchor.nextElementSibling !== item) anchor.after(item);
}

new MutationObserver(() => {
  for (const menu of Array.from(document.querySelectorAll('[role="menu"]'))) sync(menu);
}).observe(document.body, { childList: true, subtree: true });
