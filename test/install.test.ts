import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionIdFromKey, HOST_NAME } from "../scripts/lib/extension-id";
import { hostManifestTargets } from "../scripts/lib/paths";
import { encodeMessage, FrameDecoder } from "../src/host/framing";
import { FAKE_BUZZ, FAKE_PI } from "./helpers";

const ROOT = join(import.meta.dir, "..");

describe("extension ID", () => {
  test("is 32 letters a-p derived from SHA-256 of the DER key", () => {
    // Independent derivation: hex digest, each digit d mapped to "a" + d.
    const key = JSON.parse(readFileSync(join(ROOT, "src/extension/manifest.json"), "utf8")).key as string;
    const hex = new Bun.CryptoHasher("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32);
    const expected = hex.replace(/[0-9a-f]/g, (d) => "abcdefghijklmnop"[Number.parseInt(d, 16)] ?? "");
    expect(extensionIdFromKey(key)).toBe(expected);
    expect(expected).toMatch(/^[a-p]{32}$/);
  });
});

describe("install-host", () => {
  test(
    "compiles the host, writes config and a manifest pinned to the extension ID; the binary answers framed requests",
    async () => {
      const home = mkdtempSync(join(tmpdir(), "buzz-sharer-home-"));
      const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") };
      const install = Bun.spawnSync(
        [process.execPath, join(ROOT, "scripts/install-host.ts"), "--buzz", FAKE_BUZZ, "--pi", FAKE_PI],
        { cwd: ROOT, env, stdout: "pipe", stderr: "pipe" },
      );
      expect(install.stderr.toString()).not.toContain("error");
      expect(install.exitCode).toBe(0);

      const key = JSON.parse(readFileSync(join(ROOT, "src/extension/manifest.json"), "utf8")).key;
      const id = extensionIdFromKey(key);

      const prevHome = process.env.HOME;
      const prevXdg = process.env.XDG_CONFIG_HOME;
      process.env.HOME = home;
      process.env.XDG_CONFIG_HOME = join(home, ".config");
      const [target] = hostManifestTargets();
      process.env.HOME = prevHome;
      process.env.XDG_CONFIG_HOME = prevXdg;

      const manifest = JSON.parse(readFileSync(target?.path ?? "", "utf8"));
      expect(manifest.name).toBe(HOST_NAME);
      expect(manifest.type).toBe("stdio");
      expect(manifest.allowed_origins).toEqual([`chrome-extension://${id}/`]);
      expect(existsSync(manifest.path)).toBe(true);

      const cfgPath = join(home, ".config/chrome-buzz-sharer/config.json");
      expect(statSync(cfgPath).mode & 0o777).toBe(0o600);
      const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
      expect(cfg).toMatchObject({ buzzPath: FAKE_BUZZ, piPath: FAKE_PI });
      expect(cfg.piExtraArgs).toContain("--no-context-files");

      // Run the compiled binary the way Chrome does: bare environment, framed stdin.
      const logDir = mkdtempSync(join(home, "log-"));
      writeFileSync(cfgPath, JSON.stringify({ ...cfg, env: { FAKE_LOG_DIR: logDir } }));
      const proc = Bun.spawn([manifest.path, `chrome-extension://${id}/`], {
        env: { HOME: home },
        stdin: "pipe",
        stdout: "pipe",
      });
      proc.stdin.write(encodeMessage({ id: "1", type: "doctor" }));
      proc.stdin.write(
        encodeMessage({
          id: "2",
          type: "send",
          channelId: "11111111-1111-4111-8111-111111111111",
          url: "https://e.com",
          title: "E",
          summarize: false,
        }),
      );
      await proc.stdin.end();
      const out = new FrameDecoder().push(new Uint8Array(await new Response(proc.stdout).arrayBuffer()));
      expect(await proc.exited).toBe(0);
      expect(out[0]).toMatchObject({ id: "1", ok: true, data: { buzz: { ok: true }, pi: { ok: true, version: "9.9.9" } } });
      expect(out.at(-1)).toMatchObject({ id: "2", ok: true, data: { eventId: "e".repeat(64) } });

      const uninstall = Bun.spawnSync([process.execPath, join(ROOT, "scripts/uninstall-host.ts")], { cwd: ROOT, env });
      expect(uninstall.exitCode).toBe(0);
      expect(existsSync(target?.path ?? "")).toBe(false);
      expect(existsSync(manifest.path)).toBe(false);
      expect(existsSync(cfgPath)).toBe(true);
    },
    { timeout: 60_000 },
  );
});
