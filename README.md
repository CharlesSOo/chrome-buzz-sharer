# chrome-buzz-sharer

A Chrome extension that sends the current page, a selection, a link or an X post to a Buzz
channel as you, with an optional AI summary that Pi produces on your own machine. It has no backend and no telemetry: the
extension talks to a small native messaging host, and the host runs the `buzz` and `pi` CLIs
that are already on your Mac.

```
side panel / context menu / X Share menu
        │  chrome.runtime.connectNative (JSON, 4-byte length-prefixed)
        ▼
buzz-sharer-host (single compiled binary)
        ├── pi -p --no-session --no-tools …   (optional summary, prompt on stdin)
        └── buzz messages send --channel <uuid> --content -   (message on stdin)
```

## Install on your Mac

Prerequisites: [Bun](https://bun.sh), Google Chrome 116+, the Buzz desktop app with its CLI at
`~/.local/bin/buzz`, and optionally Pi at `~/.pi/agent/bin/pi` (needed only for summaries).

```sh
git clone https://github.com/CharlesSOo/chrome-buzz-sharer.git
cd chrome-buzz-sharer
bun install
bun run build              # extension into dist/, host binary into build/
bun run install-host       # compiles + installs the host, writes the config and Chrome's host manifest
```

`install-host` prints what it found. It looks for `buzz` and `pi` on your `PATH` and in their
usual places; pass `--buzz /abs/path` or `--pi /abs/path` if it misses one.

Then:

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the
   `dist/` folder. The extension ID must be `oiaepmmfemmaeindnmkncfndejljghgm` (pinned, see
   below); `install-host` printed the same ID.
2. Pair the Buzz CLI with the desktop app so it posts as you: with Buzz running, run
   `buzz auth desktop pair` and approve the request in Buzz. `buzz auth desktop list` shows the
   pairing.
3. Open the extension's **Settings** (right-click the toolbar icon, then Options). The default
   channel is `gen_frontier`: click **Resolve** to look up its UUID (both are stored). Click
   **Test connection**; you want `OK` for host, buzz (with your name) and pi.
4. Optional: pin the toolbar button. `Alt+Shift+B` also captures the page.

After `git pull`, run `bun run build` and click reload on the extension card; run
`bun run install-host` again if anything under `src/host` changed. `bun run uninstall-host`
removes the host manifests and the binary (add `--purge` to delete the config too).

### What install-host writes

| Path | What |
| --- | --- |
| `~/Library/Application Support/chrome-buzz-sharer/buzz-sharer-host` | the compiled host |
| `~/.config/chrome-buzz-sharer/config.json` (mode 0600) | absolute paths to `buzz` and `pi`, the `PATH` they get, optional settings |
| `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.enrichlayer.buzz_sharer.json` | Chrome's host manifest, allowing only the pinned extension ID (also written for Chromium, Brave, Edge, Arc, Chrome Beta/Canary when present) |

Config keys you can edit by hand (`install-host` keeps them on reinstall):

| Key | Default | Meaning |
| --- | --- | --- |
| `buzzPath`, `piPath` | detected | absolute paths; the host never searches `PATH` |
| `path` | your shell's `PATH` at install time | `PATH` given to `buzz` and `pi` (a `#!/usr/bin/env node` pi needs it under Chrome) |
| `env` | `{}` | extra environment for `buzz`/`pi`, e.g. `{"BUZZ_RELAY_URL": "…"}`; normally empty with desktop pairing |
| `piExtraArgs` | `["--no-context-files", "--no-skills", "--no-prompt-templates"]` | extra hardening flags for pi |
| `piTimeoutMs` / `buzzTimeoutMs` | `180000` / `60000` | timeouts |
| `maxPageChars` | `60000` | page text handed to pi is cut to this |

## Using it

- **Toolbar button** or **right-click → Send page to Buzz**: captures the page (title, URL,
  readable text via Readability, and your selection if any) and opens the side panel.
- **Right-click → Send selection to Buzz / Send link to Buzz**: same, prefilled with the
  selection, or with the link's URL and text. Link targets are not fetched, so there is nothing
  to summarize for a link unless you add a selection.
- **X / Twitter**: a post's Share menu gets a **Send to Buzz** row (next to *Copy link*). It
  scrapes that post to Markdown and opens the side panel with it. On a post page, the toolbar
  button and *Send page* also use the post scraper (for the focused post) instead of
  Readability.
- In the side panel you can edit the selection or post Markdown, add a comment, tick
  **Summarize with AI**, pick a channel (your member channels; the default is preselected) and
  **Send**. It shows *Summarizing with Pi…* and *Posting to Buzz…*, then the event ID and the
  exact message posted. Errors from buzz or pi are shown verbatim (for buzz with its error
  category and exit code: 1 bad input, 2 relay/network, 3 auth, 4 other, 5 write conflict).
  If the summary fails, nothing is posted.

## Message format

Pages, selections and links:

```markdown
**[Page title](https://example.com/page)**

Your comment.

**AI summary** (Pi):
One-line gist.
- key point
- key point

> The selected text,
> quoted line by line.
```

X posts (the post Markdown replaces the title link and the quote):

```markdown
**Name** (@handle) · 2026-12-03 06:57 UTC
https://x.com/handle/status/2128383114523123984

Post text

### Link card title
Card blurb
https://t.co/…

- photo: https://pbs.twimg.com/media/…?format=jpg&name=orig

619 replies · 703 reposts · 5245 likes · 138 bookmarks · 1026833 views

Quoting:

> **Quoted author** (@quoted) · …

Your comment.

**AI summary** (Pi):
…
```

Each part is optional except the first. Parts are clipped (comment and summary 4,000
characters, selection 3,000, post 8,000) and non-http(s) URLs are never turned into links.

## Security model

- **No key in the browser.** The extension never sees a Nostr key or token. `buzz` signs as you
  through the Buzz desktop pairing (the token lives in the macOS keychain); the extension only
  hands text to the host. Nothing secret is in this repo: the `key` in `manifest.json` is the
  public half of the key that pins the extension ID.
- **Only this extension can start the host.** The host manifest's `allowed_origins` lists just
  the pinned extension ID.
- **No shell.** The host starts `buzz` and `pi` from absolute paths with argv arrays. Message
  content and page text go over stdin (`--content -`, and pi's prompt), never through argv or a
  shell. Channel IDs must be UUIDs and model names are validated, so nothing can smuggle in a
  flag. Tests assert all of this with fake `buzz`/`pi` executables, including shell
  metacharacters that must arrive verbatim and never run.
- **Pi gets no tools.** Page content is untrusted and may contain prompt injection, so pi always
  runs with `-p --no-session --no-tools` (plus `--no-context-files --no-skills
  --no-prompt-templates`) in an empty temporary directory that is deleted afterwards. The page
  is wrapped in delimiters carrying a random token and the system prompt tells the model to
  treat it as data. The worst an injection can do is skew the summary text, which is posted
  only under the "AI summary" label. "Test connection"
  checks that your pi build lists every flag the host passes.
- **Minimal permissions.** `activeTab` + `scripting` (page text is read only from the tab you
  invoke the extension on), `contextMenus`, `sidePanel`, `storage`, `nativeMessaging`, and a
  content script on `x.com` / `twitter.com` for the Share-menu row. No host permissions.
- **Limits.** Host-to-extension messages stay under Chrome's 1 MB cap (oversized responses
  become an error); page text is capped at 200,000 characters in the browser and
  `maxPageChars` for pi.

## The pinned extension ID

`src/extension/manifest.json` carries a `key`, so the unpacked extension always gets the ID
`oiaepmmfemmaeindnmkncfndejljghgm` and the host manifest can name it. To use your own key:

```sh
bun run gen-key            # new key pair: public key into manifest.json, private key into .keys/ (git-ignored)
bun run build && bun run install-host
```

The ID is the first 32 hex digits of SHA-256 over the DER public key, mapped `0-f` to `a-p`
(`scripts/lib/extension-id.ts`). The private key is only needed if you ever pack a `.crx`.
`install-host --extension-id <id>` adds further allowed IDs.

## Development

```sh
bun test              # host: framing, composition, send flow with fake buzz/pi, installer; X scraper fixtures
bun run typecheck
bun run build
bun run e2e           # real Chromium (Playwright) + compiled host + fake buzz; see below
```

`bun run e2e` needs Playwright's Chromium (`bunx playwright install chromium`; branded Chrome
no longer accepts `--load-extension`). It loads `dist/`, installs the host into a temporary
home, and drives the options page, the side panel, the X Share-menu row (X pages come from the
fixtures through request routing) and real native messaging end to end. Options:
`--real-pi /abs/path/to/pi` uses your real pi (a real model call), `--tweet-markdown
/path/to/Tweet-markdown` loads that extension too and checks both Share-menu rows coexist,
`--shots /dir` saves screenshots. `buzz` is always the fake, so nothing is ever posted.

Layout:

```
src/host/          native host: framing, config, exec (argv only), buzz, pi, compose, handlers, main
src/extension/     MV3 extension: background (menus, capture), side panel, options, extract (Readability),
                   x-content (X Share-menu row), tweet/ (ported scraper + glue)
src/shared/        request/response types shared by both
scripts/           build, install-host, uninstall-host, gen-key
test/              bun tests and fixtures (fake-buzz, fake-pi, X post HTML + expected Markdown)
e2e/               Chromium end-to-end run
```

## Credits

The X post scraper (`src/extension/tweet/tweet-markdown.js`: `scrape`, `toMarkdown` and their
helpers) is ported unchanged from [Tweet Markdown](https://github.com/CharlesSOo/Tweet-markdown)
(`content.js` at `40092d3`), and the Share-menu row reuses its clone-the-*Copy link*-row
technique. The tests pin the port to the original: the expected Markdown for each fixture was
generated by the original `content.js` in Chromium.
