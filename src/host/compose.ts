/**
 * The Markdown message posted to Buzz:
 *
 *   **[Page title](https://example.com/page)**
 *
 *   The sharer's comment.
 *
 *   **AI summary** (Pi):
 *   One-line gist
 *   - point
 *
 *   > Selected text,
 *   > quoted line by line.
 *
 * For an X post the Tweet Markdown block replaces the title link and the
 * quote, followed by the comment and the summary:
 *
 *   **Name** (@handle) · 2026-12-03 06:57 UTC
 *   https://x.com/handle/status/123
 *
 *   Post text
 *
 *   The sharer's comment.
 *
 *   **AI summary** (Pi):
 *   ...
 */

export const LIMITS = {
  title: 300,
  comment: 4000,
  summary: 4000,
  selection: 3000,
  tweet: 8000,
} as const;

export interface ComposeInput {
  url: string;
  title: string;
  comment?: string;
  summary?: string;
  selection?: string;
  tweetMarkdown?: string;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** Escape characters that would break out of link text. */
export function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]*_`<>]/g, (c) => `\\${c}`);
}

/** Make a URL safe as a Markdown link destination. */
export function escapeUrl(url: string): string {
  return url.replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

export function quote(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

export function composeMessage(input: ComposeInput): string {
  const tweet = input.tweetMarkdown?.trim();
  if (tweet) return composeTweetMessage(tweet, input);
  const url = input.url.trim();
  const title = clip(input.title.replace(/\s+/g, " ").trim() || url, LIMITS.title);
  const linkable = /^https?:\/\//i.test(url);
  const head = linkable
    ? `**[${escapeLinkText(title)}](${escapeUrl(url)})**`
    : `**${escapeLinkText(title)}**${url && url !== title ? `\n\`${url.replaceAll("`", "")}\`` : ""}`;
  const blocks: string[] = [head];

  const comment = input.comment?.trim();
  if (comment) blocks.push(clip(comment, LIMITS.comment));

  const summary = input.summary?.trim();
  if (summary) blocks.push(`**AI summary** (Pi):\n${clip(summary, LIMITS.summary)}`);

  const selection = input.selection?.trim();
  if (selection) blocks.push(quote(clip(selection, LIMITS.selection)));

  return blocks.join("\n\n");
}

function composeTweetMessage(tweet: string, input: ComposeInput): string {
  const blocks = [clip(tweet, LIMITS.tweet)];
  const comment = input.comment?.trim();
  if (comment) blocks.push(clip(comment, LIMITS.comment));
  const summary = input.summary?.trim();
  if (summary) blocks.push(`**AI summary** (Pi):\n${clip(summary, LIMITS.summary)}`);
  return blocks.join("\n\n");
}
