import { describe, expect, test } from "bun:test";
import { encodeMessage, FrameDecoder, MAX_OUTGOING_BYTES, MessageTooLargeError } from "../src/host/framing";

describe("native messaging framing", () => {
  test("prefixes the UTF-8 JSON body with a 32-bit little-endian length", () => {
    const frame = encodeMessage({ text: "héllo" });
    const body = JSON.stringify({ text: "héllo" });
    const bodyBytes = new TextEncoder().encode(body).byteLength;
    expect(bodyBytes).toBe(body.length + 1); // é is two bytes
    expect(new DataView(frame.buffer).getUint32(0, true)).toBe(bodyBytes);
    expect(new TextDecoder().decode(frame.subarray(4))).toBe(body);
  });

  test("decodes messages split across arbitrary chunk boundaries", () => {
    const a = encodeMessage({ id: "1", type: "doctor" });
    const b = encodeMessage({ id: "2", type: "channels", query: "gen_frontier ✓" });
    const stream = new Uint8Array([...a, ...b]);
    const decoder = new FrameDecoder();
    const out: unknown[] = [];
    for (let i = 0; i < stream.length; i += 3) out.push(...decoder.push(stream.subarray(i, i + 3)));
    expect(out).toEqual([
      { id: "1", type: "doctor" },
      { id: "2", type: "channels", query: "gen_frontier ✓" },
    ]);
    expect(decoder.pendingBytes).toBe(0);
  });

  test("decodes several messages from one chunk", () => {
    const decoder = new FrameDecoder();
    const out = decoder.push(new Uint8Array([...encodeMessage(1), ...encodeMessage("two"), ...encodeMessage([3])]));
    expect(out).toEqual([1, "two", [3]]);
  });

  test("refuses to emit messages over Chrome's 1 MB host-to-extension limit", () => {
    expect(() => encodeMessage({ blob: "x".repeat(MAX_OUTGOING_BYTES) })).toThrow(MessageTooLargeError);
    expect(() => encodeMessage({ blob: "x".repeat(MAX_OUTGOING_BYTES - 100) })).not.toThrow();
  });

  test("rejects absurd incoming lengths instead of buffering them", () => {
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, 0xffffffff, true);
    expect(() => new FrameDecoder().push(header)).toThrow(/exceeds/);
  });
});
