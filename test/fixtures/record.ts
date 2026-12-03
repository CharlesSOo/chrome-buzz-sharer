import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Record how a fake executable was invoked: argv, stdin, cwd. */
export function record(name: string): { argv: string[]; stdin: string } {
  const argv = process.argv.slice(2);
  let stdin = "";
  try {
    stdin = readFileSync(0, "utf8");
  } catch {
    // stdin closed or ignored
  }
  const dir = process.env.FAKE_LOG_DIR;
  if (dir) {
    const entry = { name, argv, argv0: process.argv[1], stdin, cwd: process.cwd(), path: process.env.PATH };
    writeFileSync(join(dir, `${String(Date.now()).padStart(15, "0")}-${process.pid}-${name}.json`), JSON.stringify(entry));
  }
  return { argv, stdin };
}
