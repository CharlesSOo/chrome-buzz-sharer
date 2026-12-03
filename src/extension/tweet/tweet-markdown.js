// Ported verbatim from Tweet Markdown (https://github.com/CharlesSOo/Tweet-markdown, content.js
// at 40092d3): the scraping half, unchanged except for `export`. Keep it in step with the source
// rather than rewriting it here; the menu-row half lives in ../x-content.ts.
//
// X serves two DOMs: the classic React Native Web one (logged in, data-testid hooks) and the
// newer xds one (logged out, Base UI). Selectors below cover both.

// ---- scraping ----------------------------------------------------------------

// NFKC folds X's "𝗯𝗼𝗹𝗱" math-alphanumeric styling back to plain text.
export const clean = (s) => s.normalize("NFKC").trim();

// Tweet ids are snowflakes: the top bits are ms since the Twitter epoch.
export const snowflakeDate = (id) => new Date(Number((BigInt(id) >> 22n) + 1288834974657n));

const statusId = (a) => a.getAttribute("href").match(/^\/[^/]+\/status\/(\d+)/)?.[1];

// A quoted post is a role=link box (classic) or a nested <article> inside one (xds).
const quoteOf = (root) =>
  [...root.querySelectorAll('div[role="link"]')].find((el) => el.querySelector('[data-testid="User-Name"], article'));

// Elements that belong to this post rather than to the post it quotes.
function own(root, sel) {
  const quote = quoteOf(root);
  return [...root.querySelectorAll(sel)].filter((el) => !quote?.contains(el));
}

// Text with emoji images turned back into their characters.
function textOf(el) {
  const copy = el.cloneNode(true);
  copy.querySelectorAll("img[alt]").forEach((img) => img.replaceWith(img.alt));
  return clean(copy.textContent);
}

function author(root) {
  const userName = own(root, '[data-testid="User-Name"]')[0];
  if (userName) {
    const lines = userName.innerText.split("\n").map((l) => l.trim()).filter(Boolean);
    return { name: lines[0], handle: lines.find((l) => l.startsWith("@"))?.slice(1) };
  }
  // xds: the name and the @handle are separate links to the profile.
  const texts = own(root, "a[href]").map((a) => [a.getAttribute("href"), a.innerText.trim()]);
  const handle = texts.find(([, t]) => t.startsWith("@"))?.[1].slice(1);
  const name = texts.find(([href, t]) => href === `/${handle}` && t && !t.startsWith("@"))?.[1];
  return { name, handle };
}

function stats(root) {
  // Classic: the action bar's aria-label sums up every count, e.g. "12 replies, 6 reposts, 166 likes".
  const summary = own(root, '[role="group"][aria-label]').map((g) => g.getAttribute("aria-label")).filter((l) => /\d/.test(l)).pop();
  if (summary) return summary.split(/,\s*/);
  // xds: each action button shows its own count.
  const counts = {};
  for (const el of own(root, "button[aria-label], a[aria-label]")) {
    const key = [[/repl/i, "replies"], [/repost/i, "reposts"], [/like/i, "likes"], [/bookmark/i, "bookmarks"], [/view/i, "views"]]
      .find(([re]) => re.test(el.getAttribute("aria-label")))?.[1];
    const n = el.innerText.trim();
    if (key && n && !counts[key]) counts[key] = n;
  }
  const views = own(root, "a[href]").map((a) => a.innerText.trim()).find((t) => /\sViews$/.test(t));
  if (views && !counts.views) counts.views = views.replace(/\s+Views$/, "");
  return Object.entries(counts).map(([k, v]) => `${v} ${k}`);
}

export function scrape(root) {
  const { name, handle } = author(root);
  const permalink = own(root, 'a[href*="/status/"]:has(time)')[0] || own(root, 'a[href*="/status/"]').find(statusId);
  const id = permalink && statusId(permalink);
  const time = own(root, "time[datetime]")[0];
  const textEl = own(root, '[data-testid="tweetText"]')[0] || own(root, 'div[dir="auto"]').find((el) => !el.closest("a"));
  // X Articles (xds) and link previews (classic) render as a card with a title and blurb.
  const cardEl = own(root, 'a[href^="/i/article/"], [data-testid="card.wrapper"]')[0];
  const cardParts = cardEl && [...cardEl.querySelectorAll('div[dir="auto"]')];
  const quote = quoteOf(root);

  return {
    name, handle,
    url: id && `https://x.com/${handle}/status/${id}`,
    date: id ? snowflakeDate(id) : time && new Date(time.dateTime),
    text: textEl ? textOf(textEl) : "",
    truncated: own(root, '[data-testid="tweet-text-show-more-link"], button, a, span')
      .some((el) => el.dataset.testid === "tweet-text-show-more-link" || el.innerText?.trim() === "Show more"),
    photos: [...new Set(own(root, '[data-testid="tweetPhoto"] img, a[href*="/photo/"] img')
      .filter((img) => !img.closest('[data-testid="videoPlayer"]'))
      .map((img) => img.src.replace(/name=\w+/, "name=orig")))],
    videos: own(root, "video").length,
    card: cardEl && {
      lines: (cardParts.length ? cardParts.map(textOf) : cardEl.innerText.split("\n").map(clean)).filter(Boolean),
      href: cardEl.href || cardEl.querySelector("a[href]")?.href,
    },
    stats: stats(root),
    quote: quote && scrape(quote),
  };
}

export function toMarkdown(p) {
  const date = p.date ? ` · ${p.date.toISOString().replace("T", " ").slice(0, 16)} UTC` : "";
  const lines = [`**${p.name}** (@${p.handle})${date}`];
  if (p.url) lines.push(p.url);
  lines.push("", p.text);
  if (p.truncated) lines.push("", "_(truncated — open the post to copy the full text)_");
  if (p.card?.lines.length) lines.push("", `### ${p.card.lines[0]}`, ...p.card.lines.slice(1), ...(p.card.href ? [p.card.href] : []));
  if (p.photos.length || p.videos) lines.push("");
  for (const src of p.photos) lines.push(`- photo: ${src}`);
  if (p.videos) lines.push(`- video (${p.videos}): ${p.url}`);
  if (p.stats.length) lines.push("", p.stats.join(" · "));
  let out = lines.join("\n");
  if (p.quote) out += "\n\nQuoting:\n\n" + toMarkdown({ ...p.quote, stats: [] }).replace(/^/gm, "> ");
  return out;
}
