import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HOST_NAME } from "./extension-id";

export function home(): string {
  return process.env.HOME || homedir();
}

export function installDir(): string {
  return process.platform === "darwin"
    ? join(home(), "Library/Application Support/chrome-buzz-sharer")
    : join(home(), ".local/share/chrome-buzz-sharer");
}

export function configPath(): string {
  return join(home(), ".config/chrome-buzz-sharer/config.json");
}

/** Browser profile roots whose NativeMessagingHosts dir we manage. Chrome always; others if installed. */
function browserRoots(): { name: string; root: string; always: boolean }[] {
  if (process.platform === "darwin") {
    const as = join(home(), "Library/Application Support");
    return [
      { name: "Google Chrome", root: join(as, "Google/Chrome"), always: true },
      { name: "Chrome Beta", root: join(as, "Google/Chrome Beta"), always: false },
      { name: "Chrome Canary", root: join(as, "Google/Chrome Canary"), always: false },
      { name: "Chromium", root: join(as, "Chromium"), always: false },
      { name: "Brave", root: join(as, "BraveSoftware/Brave-Browser"), always: false },
      { name: "Microsoft Edge", root: join(as, "Microsoft Edge"), always: false },
      { name: "Arc", root: join(as, "Arc/User Data"), always: false },
    ];
  }
  const cfg = process.env.XDG_CONFIG_HOME || join(home(), ".config");
  return [
    { name: "Google Chrome", root: join(cfg, "google-chrome"), always: true },
    { name: "Chromium", root: join(cfg, "chromium"), always: false },
    { name: "Brave", root: join(cfg, "BraveSoftware/Brave-Browser"), always: false },
    { name: "Microsoft Edge", root: join(cfg, "microsoft-edge"), always: false },
  ];
}

export function hostManifestTargets(all = false): { name: string; path: string }[] {
  return browserRoots()
    .filter((b) => all || b.always || existsSync(b.root))
    .map((b) => ({ name: b.name, path: join(b.root, "NativeMessagingHosts", `${HOST_NAME}.json`) }));
}
