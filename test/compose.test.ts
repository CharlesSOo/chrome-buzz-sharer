import { describe, expect, test } from "bun:test";
import { composeMessage, escapeUrl, LIMITS, quote } from "../src/host/compose";

describe("composeMessage", () => {
  test("title link, comment, labelled AI summary, quoted selection, in that order", () => {
    const msg = composeMessage({
      url: "https://example.com/post",
      title: "A Post",
      comment: "Worth a read.",
      summary: "Gist.\n- a\n- b",
      selection: "first line\n\nsecond line",
    });
    expect(msg).toBe(
      [
        "**[A Post](https://example.com/post)**",
        "Worth a read.",
        "**AI summary** (Pi):\nGist.\n- a\n- b",
        "> first line\n>\n> second line",
      ].join("\n\n"),
    );
  });

  test("link and title only", () => {
    expect(composeMessage({ url: "https://example.com", title: "Example" })).toBe("**[Example](https://example.com)**");
  });

  test("falls back to the URL when the title is empty and collapses whitespace", () => {
    expect(composeMessage({ url: "https://e.com/x", title: "  " })).toBe("**[https://e.com/x](https://e.com/x)**");
    expect(composeMessage({ url: "https://e.com", title: "a\n  b" })).toBe("**[a b](https://e.com)**");
  });

  test("escapes link text and URL characters that would break the Markdown link", () => {
    const msg = composeMessage({ url: "https://e.com/a (b)", title: "[x] *y* `z`" });
    expect(msg).toBe("**[\\[x\\] \\*y\\* \\`z\\`](https://e.com/a%20%28b%29)**");
    expect(escapeUrl("https://e.com/<script>")).toBe("https://e.com/%3Cscript%3E");
  });

  test("never turns non-http URLs into links", () => {
    const msg = composeMessage({ url: "javascript:alert(1)", title: "Click" });
    expect(msg).toBe("**Click**\n`javascript:alert(1)`");
  });

  test("clips oversized parts", () => {
    const msg = composeMessage({ url: "https://e.com", title: "t", selection: "s".repeat(LIMITS.selection + 500) });
    const quoted = msg.split("\n\n")[1] ?? "";
    expect(quoted.length).toBeLessThanOrEqual(LIMITS.selection + 3);
    expect(quoted.endsWith("…")).toBe(true);
  });

  test("quote handles CRLF and blank lines", () => {
    expect(quote("a\r\n\r\nb")).toBe("> a\n>\n> b");
  });
});
