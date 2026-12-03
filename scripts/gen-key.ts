#!/usr/bin/env bun
/**
 * Regenerate the extension signing key that pins the extension ID.
 *
 * Writes the public key into src/extension/manifest.json (`key`) and the
 * private key to .keys/extension-key.pem (git-ignored; only needed if you ever
 * pack a .crx). After running this, re-run `bun run build` and
 * `bun run install-host` so the native host's allowed_origins matches.
 */
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extensionIdFromKey } from "./lib/extension-id";

const root = join(import.meta.dir, "..");
const manifestPath = join(root, "src/extension/manifest.json");

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const der = publicKey.export({ type: "spki", format: "der" });
const key = Buffer.from(der).toString("base64");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.key = key;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

mkdirSync(join(root, ".keys"), { recursive: true, mode: 0o700 });
writeFileSync(join(root, ".keys/extension-key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), {
  mode: 0o600,
});

console.log(`New extension ID: ${extensionIdFromKey(key)}`);
console.log("Rebuild (bun run build) and reinstall the host (bun run install-host).");
