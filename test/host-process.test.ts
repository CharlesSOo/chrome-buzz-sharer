import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { encodeMessage, FrameDecoder } from "../src/host/framing";
import { makeSandbox } from "./helpers";

const MAIN = join(import.meta.dir, "../src/host/main.ts");

/** Drive the real host entry point over stdin/stdout, the way Chrome does. */
async function talk(configPath: string, requests: unknown[]): Promise<unknown[]> {
  const proc = Bun.spawn([process.execPath, MAIN], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    // Chrome starts hosts with a minimal environment.
    env: { HOME: "/nonexistent", CHROME_BUZZ_SHARER_CONFIG: configPath },
  });
  for (const r of requests) proc.stdin.write(encodeMessage(r));
  await proc.stdin.end();
  const out = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  expect(await proc.exited).toBe(0);
  return new FrameDecoder().push(out);
}

describe("host process", () => {
  test("handles framed requests in order and exits when stdin closes", async () => {
    const sb = makeSandbox();
    const responses = await talk(sb.configPath, [
      { id: "a", type: "channels", query: "gen_frontier", exact: true },
      {
        id: "b",
        type: "send",
        channelId: "11111111-1111-4111-8111-111111111111",
        url: "https://e.com",
        title: "E",
        pageText: "text",
        summarize: true,
      },
    ]);
    expect(responses).toEqual([
      expect.objectContaining({ id: "a", type: "result", ok: true }),
      { id: "b", type: "progress", stage: "summarizing" },
      { id: "b", type: "progress", stage: "posting" },
      expect.objectContaining({ id: "b", type: "result", ok: true }),
    ]);
  });

  test("missing config is reported, not a crash", async () => {
    const responses = await talk("/nonexistent/config.json", [{ id: "a", type: "channels" }]);
    expect(responses).toEqual([
      {
        id: "a",
        type: "result",
        ok: false,
        error: { source: "host", message: expect.stringContaining("host config not found") },
      },
    ]);
  });
});
