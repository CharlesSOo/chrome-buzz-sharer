/**
 * The ported Tweet Markdown scraper against saved X post fixtures.
 *
 * The *.expected.md goldens were produced by the ORIGINAL Tweet-markdown
 * content.js (40092d3) running in real Chromium, so these tests pin the port
 * to the original's output, not to our own reading of it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { composeMessage } from "../src/host/compose";
import { buildPrompt } from "../src/host/pi";
import { captureArticle, focusedPost, postIdFromUrl } from "../src/extension/tweet/post";
import { scrape, snowflakeDate, toMarkdown } from "../src/extension/tweet/tweet-markdown.js";

const X = join(import.meta.dir, "fixtures/x");

function load(name: string, url: string) {
  const window = new Window({ url, settings: { disableJavaScriptEvaluation: true, disableCSSFileLoading: true } });
  window.document.write(readFileSync(join(X, `${name}.html`), "utf8"));
  // The scraper uses DOM globals (NodeFilter is not needed; Element methods are).
  return window.document as unknown as Document;
}

const expected = (name: string) => readFileSync(join(X, `${name}.expected.md`), "utf8");

describe("ported Tweet Markdown scraper", () => {
  test("xds (logged-out) post page with a quoted post and video: identical to the original", () => {
    const doc = load("xds-quote-status", "https://x.com/elonmusk/status/2128383114523123984");
    const article = focusedPost(doc, "https://x.com/elonmusk/status/2128383114523123984");
    expect(article).toBeDefined();
    expect(toMarkdown(scrape(article as Element))).toBe(expected("xds-quote-status"));
  });

  test("classic (logged-in) post with photos, link card, quote and aria-label stats: identical to the original", () => {
    const doc = load("classic-post", "https://x.com/alice_example/status/1866000000000000000");
    const article = doc.querySelector("article") as Element;
    const post = scrape(article);
    expect(post.photos).toEqual([
      "https://pbs.twimg.com/media/GeAAAAAAAAAAAAA?format=jpg&name=orig",
      "https://pbs.twimg.com/media/GeBBBBBBBBBBBBB?format=png&name=orig",
    ]);
    expect(post.text).toBe("Shipping the big release today 🚀 details below"); // NFKC + emoji alt
    expect(post.quote?.handle).toBe("bob");
    expect(toMarkdown(post)).toBe(expected("classic-post"));
  });

  test("truncated post with a video: identical to the original", () => {
    const doc = load("classic-truncated", "https://x.com/carol/status/1800000000000000000");
    expect(toMarkdown(scrape(doc.querySelector("article") as Element))).toBe(expected("classic-truncated"));
  });

  test("dates come from the snowflake ID", () => {
    expect(snowflakeDate("2128383114523123984").toISOString()).toBe("2026-12-03T06:57:32.605Z");
  });
});

describe("focused post and capture", () => {
  test("picks the post the URL names, not the quoted post or replies", () => {
    const url = "https://x.com/elonmusk/status/2128383114523123984";
    const doc = load("xds-quote-status", url);
    const t = captureArticle(focusedPost(doc, url) as Element, url);
    expect(t.url).toBe(url);
    expect(t.title).toBe("Post by Elon Musk (@elonmusk)");
    expect(t.markdown).toBe(expected("xds-quote-status"));
  });

  test("not a post page: no focused post", () => {
    const doc = load("xds-quote-status", "https://x.com/elonmusk");
    expect(focusedPost(doc, "https://x.com/elonmusk")).toBeUndefined();
  });

  test("post URL parsing", () => {
    expect(postIdFromUrl("https://x.com/a/status/123")).toBe("123");
    expect(postIdFromUrl("https://twitter.com/a/status/123/photo/1")).toBe("123");
    expect(postIdFromUrl("https://x.com/a")).toBeUndefined();
    expect(postIdFromUrl("https://evil.com/x.com/a/status/1")).toBeUndefined();
  });
});

describe("tweet messages", () => {
  const md = expected("classic-post");

  test("tweet Markdown is the body, then the comment, then the AI summary; no title link or quote", () => {
    const msg = composeMessage({
      url: "https://x.com/alice_example/status/1866000000000000000",
      title: "Post by Alice",
      tweetMarkdown: md,
      comment: "Big release.",
      summary: "Gist.\n- one",
      selection: "ignored for tweets",
    });
    expect(msg).toBe(`${md}\n\nBig release.\n\n**AI summary** (Pi):\nGist.\n- one`);
    expect(msg).not.toContain("**[Post by Alice]");
    expect(msg).not.toContain("ignored for tweets");
  });

  test("tweet alone", () => {
    expect(composeMessage({ url: "https://x.com/a/status/1", title: "t", tweetMarkdown: md })).toBe(md);
  });

  test("Pi's input for a tweet is the tweet Markdown only", () => {
    const prompt = buildPrompt(
      { title: "t", url: "https://x.com/a/status/1", tweetMarkdown: md, pageText: "PAGE CHROME", selection: "SEL" },
      60_000,
      "0123456789abcdef",
    );
    expect(prompt).toContain(`<page_0123456789abcdef kind="x_post">\n${md}\n</page_0123456789abcdef>`);
    expect(prompt).toContain("Summarize the X post");
    expect(prompt).not.toContain("PAGE CHROME");
    expect(prompt).not.toContain("SEL");
  });
});
