import { HOST_NAME, type HostError, type HostRequest, type HostResponse, type ProgressStage } from "../shared/protocol";

type RequestBody = HostRequest extends infer R ? (R extends HostRequest ? Omit<R, "id"> : never) : never;

export class HostCallError extends Error {
  constructor(public readonly detail: HostError) {
    super(detail.message);
  }
}

const INSTALL_HINT =
  "The native host is not installed or not allowed for this extension ID. Run `bun run install-host` in the chrome-buzz-sharer checkout, then reload the extension.";

/**
 * One request per connection: Chrome starts a fresh host process, we read
 * progress events until the result, then disconnect (which ends the host).
 */
export function callHost<T>(body: RequestBody, onProgress?: (stage: ProgressStage) => void): Promise<T> {
  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connectNative(HOST_NAME);
    } catch (err) {
      reject(new HostCallError({ source: "host", message: `${(err as Error).message}. ${INSTALL_HINT}` }));
      return;
    }
    port.onMessage.addListener((msg: HostResponse) => {
      if (msg.id !== id && msg.id !== "") return;
      if (msg.type === "progress") {
        onProgress?.(msg.stage);
        return;
      }
      settled = true;
      port.disconnect();
      if (msg.ok) resolve(msg.data as T);
      else reject(new HostCallError(msg.error));
    });
    port.onDisconnect.addListener(() => {
      if (settled) return;
      const reason = chrome.runtime.lastError?.message ?? "native host disconnected";
      const hint = /not found|forbidden|access/i.test(reason) ? ` ${INSTALL_HINT}` : "";
      reject(new HostCallError({ source: "host", message: `${reason}.${hint}` }));
    });
    port.postMessage({ ...body, id });
  });
}

export function describeError(err: unknown): string {
  if (err instanceof HostCallError) {
    const d = err.detail;
    const head = [`[${d.source}]`, d.code, d.exitCode != null ? `exit ${d.exitCode}` : ""].filter(Boolean).join(" ");
    const stderr = d.stderr && d.stderr.trim() !== d.message.trim() ? `\n\n${d.stderr}` : "";
    return `${head}: ${d.message}${stderr}`;
  }
  return err instanceof Error ? err.message : String(err);
}
