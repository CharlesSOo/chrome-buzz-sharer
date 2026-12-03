/** Glue between the ported Tweet Markdown scraper and this extension. */
import { scrape, toMarkdown } from "./tweet-markdown.js";

export interface TweetCapture {
  url: string;
  title: string;
  markdown: string;
}

const POST_URL = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^/?#]+\/status\/(\d+)/;

/** Status ID if the URL is an X/Twitter post page. */
export function postIdFromUrl(url: string): string | undefined {
  return url.match(POST_URL)?.[1];
}

export function isXHost(url: string): boolean {
  return /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\//.test(url);
}

/** Top-level posts only: a quoted post is an <article> nested inside its quoter (xds). */
function topLevelArticles(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll("article")).filter((a) => !a.parentElement?.closest("article"));
}

/** On a post page, the post the page is about (not the replies or the post it replies to). */
export function focusedPost(doc: Document, url: string): Element | undefined {
  const id = postIdFromUrl(url);
  const articles = topLevelArticles(doc);
  if (!id) return undefined;
  return (
    articles.find((a) => postIdFromUrl(scrape(a).url ?? "") === id) ??
    articles.find((a) => a.getAttribute("tabindex") === "-1") ??
    articles[0]
  );
}

export function captureArticle(article: Element, fallbackUrl: string): TweetCapture {
  const post = scrape(article);
  const who = [post.name, post.handle ? `(@${post.handle})` : ""].filter(Boolean).join(" ");
  return {
    url: post.url ?? fallbackUrl,
    title: who ? `Post by ${who}` : "Post on X",
    markdown: toMarkdown(post),
  };
}
