#!/usr/bin/env bun
/**
 * Native messaging host for the Buzz Sharer extension. Chrome starts it per
 * connection, writes length-prefixed JSON requests to stdin and reads
 * length-prefixed JSON responses from stdout. Requests are handled one at a
 * time; the process exits when Chrome closes stdin.
 */
import type { HostResponse } from "../shared/protocol";
import { encodeMessage, FrameDecoder, MessageTooLargeError } from "./framing";
import { defaultContext, handleRequest } from "./handlers";

async function writeFrame(frame: Uint8Array): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    process.stdout.write(frame, (err) => (err ? reject(err) : resolve()));
  });
}

async function emit(response: HostResponse): Promise<void> {
  let frame: Uint8Array;
  try {
    frame = encodeMessage(response);
  } catch (err) {
    if (!(err instanceof MessageTooLargeError)) throw err;
    frame = encodeMessage({
      id: response.id,
      type: "result",
      ok: false,
      error: { source: "host", message: err.message },
    } satisfies HostResponse);
  }
  await writeFrame(frame);
}

async function main(): Promise<void> {
  const decoder = new FrameDecoder();
  const ctx = defaultContext(emit);
  let queue = Promise.resolve();

  for await (const chunk of Bun.stdin.stream()) {
    let messages: unknown[];
    try {
      messages = decoder.push(chunk);
    } catch (err) {
      await emit({ id: "", type: "result", ok: false, error: { source: "host", message: (err as Error).message } });
      process.exit(1);
    }
    for (const message of messages) {
      queue = queue.then(() => handleRequest(message, ctx));
    }
  }
  await queue;
  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(`buzz-sharer-host: ${(err as Error).stack ?? err}\n`);
  process.exit(1);
});
