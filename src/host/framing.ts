/**
 * Chrome native messaging framing: each message is UTF-8 JSON preceded by a
 * 32-bit length in native byte order (little-endian on every Mac Chrome ships
 * for). Host -> extension messages may not exceed 1 MB.
 */

export const MAX_OUTGOING_BYTES = 1024 * 1024;
/** Extension -> host messages; Chrome allows more, but we never need it. */
export const MAX_INCOMING_BYTES = 16 * 1024 * 1024;

export function encodeMessage(message: unknown): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(message));
  if (body.byteLength > MAX_OUTGOING_BYTES) {
    throw new MessageTooLargeError(body.byteLength);
  }
  const out = new Uint8Array(4 + body.byteLength);
  new DataView(out.buffer).setUint32(0, body.byteLength, true);
  out.set(body, 4);
  return out;
}

export class MessageTooLargeError extends Error {
  constructor(public readonly size: number) {
    super(`message of ${size} bytes exceeds the native messaging limit of ${MAX_OUTGOING_BYTES} bytes`);
  }
}

/** Incremental decoder: feed it stdin chunks, get complete messages back. */
export class FrameDecoder {
  private buffer = new Uint8Array(0);

  push(chunk: Uint8Array): unknown[] {
    const merged = new Uint8Array(this.buffer.byteLength + chunk.byteLength);
    merged.set(this.buffer, 0);
    merged.set(chunk, this.buffer.byteLength);
    this.buffer = merged;

    const messages: unknown[] = [];
    while (this.buffer.byteLength >= 4) {
      const length = new DataView(this.buffer.buffer, this.buffer.byteOffset, 4).getUint32(0, true);
      if (length > MAX_INCOMING_BYTES) {
        throw new Error(`incoming message of ${length} bytes exceeds ${MAX_INCOMING_BYTES}`);
      }
      if (this.buffer.byteLength < 4 + length) break;
      const body = this.buffer.subarray(4, 4 + length);
      messages.push(JSON.parse(new TextDecoder().decode(body)));
      this.buffer = this.buffer.slice(4 + length);
    }
    return messages;
  }

  get pendingBytes(): number {
    return this.buffer.byteLength;
  }
}
