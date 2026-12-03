import { createHash } from "node:crypto";

/**
 * Chrome derives an extension ID from the manifest `key` (base64 DER
 * SubjectPublicKeyInfo): SHA-256 of the DER bytes, first 16 bytes as hex,
 * each hex digit 0-f mapped to the letters a-p.
 */
export function extensionIdFromKey(base64Key: string): string {
  const der = Buffer.from(base64Key, "base64");
  const hex = createHash("sha256").update(der).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode("a".charCodeAt(0) + Number.parseInt(c, 16))).join("");
}

export { HOST_NAME } from "../../src/shared/protocol";
