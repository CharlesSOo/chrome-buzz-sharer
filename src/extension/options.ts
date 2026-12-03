import type { Channel, DoctorResult } from "../shared/protocol";
import { callHost, describeError, HostCallError } from "./native";
import { getSettings, saveSettings } from "./settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const channelName = $<HTMLInputElement>("channel-name");
const channelId = $("channel-id");
const choices = $("channel-choices");
const resolveBtn = $<HTMLButtonElement>("resolve");
const summarizeDefault = $<HTMLInputElement>("summarize-default");
const piModel = $<HTMLInputElement>("pi-model");
const doctorBtn = $<HTMLButtonElement>("doctor");
const doctorResult = $("doctor-result");
const status = $("status");

function setStatus(kind: "ok" | "error" | "progress" | null, text = "") {
  status.hidden = kind === null;
  if (kind) status.dataset.kind = kind;
  status.textContent = text;
}

function showChannel(name: string, id: string) {
  channelId.textContent = id ? `#${name} = ${id}` : "Not resolved yet; it will be resolved on first send.";
}

async function choose(ch: Channel) {
  await saveSettings({ channelName: ch.name, channelId: ch.channelId });
  channelName.value = ch.name;
  showChannel(ch.name, ch.channelId);
  choices.hidden = true;
  setStatus("ok", `Default channel set to #${ch.name}.`);
}

async function resolve() {
  const name = channelName.value.trim().replace(/^#/, "");
  if (!name) return;
  resolveBtn.disabled = true;
  choices.hidden = true;
  setStatus("progress", `Looking up #${name}…`);
  try {
    let matches = await callHost<Channel[]>({ type: "channels", query: name, exact: true });
    if (matches.length === 0) {
      // No exact match: offer substring matches instead.
      matches = await callHost<Channel[]>({ type: "channels", query: name });
      if (matches.length === 0) throw new Error(`No channel matching "${name}" is visible to your Buzz identity.`);
    }
    if (matches.length === 1 && matches[0] && matches[0].name.toLowerCase() === name.toLowerCase()) {
      await choose(matches[0]);
      return;
    }
    choices.replaceChildren(
      ...matches.slice(0, 20).map((ch) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = `#${ch.name}  ${ch.channelId.slice(0, 8)}${ch.visibility ? `  (${ch.visibility})` : ""}`;
        b.style.cssText = "display:block;width:100%;text-align:left;margin-top:4px;font-family:var(--font-mono);font-size:12px";
        b.addEventListener("click", () => void choose(ch));
        return b;
      }),
    );
    choices.hidden = false;
    setStatus("progress", `${matches.length} channels match; pick one.`);
  } catch (err) {
    setStatus("error", describeError(err));
  } finally {
    resolveBtn.disabled = false;
  }
}

function line(ok: boolean, label: string, detail: string): HTMLElement {
  const div = document.createElement("div");
  div.style.color = ok ? "var(--success)" : "var(--danger)";
  div.textContent = `${ok ? "OK" : "FAIL"}  ${label}: ${detail}`;
  return div;
}

async function doctor() {
  doctorBtn.disabled = true;
  doctorResult.replaceChildren(document.createTextNode("Running doctor…"));
  try {
    const r = await callHost<DoctorResult>({ type: "doctor" });
    doctorResult.replaceChildren(
      line(true, "host", `v${r.hostVersion}, config ${r.configPath}`),
      line(r.buzz.ok, "buzz", `${r.buzz.detail}${r.buzz.path ? ` (${r.buzz.path})` : ""}`),
      line(r.pi.ok, "pi", `${r.pi.detail}${r.pi.path ? ` (${r.pi.path})` : ""}`),
    );
  } catch (err) {
    const detail = err instanceof HostCallError ? describeError(err) : String(err);
    doctorResult.replaceChildren(line(false, "host", detail));
  } finally {
    doctorBtn.disabled = false;
  }
}

async function init() {
  $("ext-id").textContent = chrome.runtime.id;
  const s = await getSettings();
  channelName.value = s.channelName;
  showChannel(s.channelName, s.channelId);
  summarizeDefault.checked = s.summarizeByDefault;
  piModel.value = s.piModel;

  resolveBtn.addEventListener("click", () => void resolve());
  channelName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void resolve();
  });
  summarizeDefault.addEventListener("change", () => void saveSettings({ summarizeByDefault: summarizeDefault.checked }));
  piModel.addEventListener("change", async () => {
    const value = piModel.value.trim();
    if (value && !/^[A-Za-z0-9][A-Za-z0-9._:/@*+-]{0,199}$/.test(value)) {
      setStatus("error", "Model names may only contain letters, digits and . _ : / @ * + -");
      return;
    }
    await saveSettings({ piModel: value });
    setStatus("ok", value ? `Pi model set to ${value}.` : "Using Pi's default model.");
  });
  doctorBtn.addEventListener("click", () => void doctor());
}

void init();
