/**
 * Run an executable with an argv array. There is deliberately no shell
 * anywhere in this host: arguments and stdin reach the child byte for byte.
 */

export interface RunOptions {
  stdin?: string;
  env: Record<string, string>;
  cwd?: string;
  timeoutMs: number;
  /** Cap on captured stdout/stderr, in bytes each. */
  maxOutputBytes?: number;
}

export interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Set when the process could not be started at all. */
  spawnError?: string;
}

const DEFAULT_MAX_OUTPUT = 512 * 1024;

export async function run(argv: string[], opts: RunOptions): Promise<RunResult> {
  const [file] = argv;
  if (!file || !file.startsWith("/")) {
    return { exitCode: null, stdout: "", stderr: "", timedOut: false, spawnError: `not an absolute path: ${file}` };
  }

  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn(argv, {
      stdin: opts.stdin === undefined ? "ignore" : new TextEncoder().encode(opts.stdin),
      stdout: "pipe",
      stderr: "pipe",
      env: opts.env,
      cwd: opts.cwd,
    });
  } catch (err) {
    return { exitCode: null, stdout: "", stderr: "", timedOut: false, spawnError: (err as Error).message };
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill("SIGTERM");
    setTimeout(() => proc.kill("SIGKILL"), 2000).unref?.();
  }, opts.timeoutMs);

  const max = opts.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
  const [stdout, stderr, exitCode] = await Promise.all([
    readCapped(proc.stdout as ReadableStream<Uint8Array>, max),
    readCapped(proc.stderr as ReadableStream<Uint8Array>, max),
    proc.exited,
  ]);
  clearTimeout(timer);
  return { exitCode: timedOut ? null : exitCode, stdout, stderr, timedOut };
}

async function readCapped(stream: ReadableStream<Uint8Array>, max: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for await (const chunk of stream) {
    if (total >= max) {
      truncated = true;
      continue; // keep draining so the child never blocks on a full pipe
    }
    const room = max - total;
    chunks.push(chunk.byteLength > room ? chunk.subarray(0, room) : chunk);
    if (chunk.byteLength > room) truncated = true;
    total += Math.min(chunk.byteLength, room);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  return truncated ? `${text}\n[output truncated]` : text;
}

export function truncate(text: string, max: number, marker = "\n[truncated]"): string {
  return text.length > max ? text.slice(0, max) + marker : text;
}
