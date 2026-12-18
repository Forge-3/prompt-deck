// Remembers the voice call of each terminal tab, because every tab has its own microphone state.
// Calls: Map(tab id -> { muted, at }).

import type { Call, Calls, Tab } from "./types.ts";

// The tab that a voice key acts on and describes: the chosen tab, else the tab in front
// when it has a call, else the tab with the latest call, else the tab in front.
export function voiceTarget<T extends Pick<Tab, "id" | "name">>(
  calls: Calls, tabs: readonly T[], front: T | undefined, chosenName: string | undefined, same: (a: string, b: string) => boolean,
): T | undefined {
  if (chosenName) return tabs.find((tab) => same(tab.name, chosenName));
  if (front && calls.has(front.id)) return front;
  const startedAt = (tab: T) => calls.get(tab.id)?.at ?? 0;
  const latest = tabs.filter((tab) => calls.has(tab.id)).sort((a, b) => startedAt(b) - startedAt(a))[0];
  return latest ?? front;
}

export type VoiceWord = "call" | "hangup" | "mute" | "unmute";

// What a voice key types. The call and microphone keys are toggles.
export function voiceWord(kind: "call" | "hangup" | "mute", call: Call | undefined): VoiceWord {
  if (kind === "mute") return call?.muted ? "unmute" : "mute";
  return kind === "call" && !call ? "call" : "hangup";
}

// Claude Code's own answer decides. Without one (Claude is busy) the command is assumed to have worked.
export function applyResult(
  calls: Calls, tabId: string, word: VoiceWord, result: string | null | undefined, now = Date.now(),
): { calls: Calls; error?: "no-call" | "call-failed" } {
  const next = new Map<string, Call>(calls);
  const answer = result ?? "";
  if (/not on a call/i.test(answer)) {
    next.delete(tabId);
    return { calls: next, error: "no-call" };
  }
  if (word === "call") {
    if (answer && !/started a call|already on a call/i.test(answer)) return { calls, error: "call-failed" };
    const known = /already on a call/i.test(answer) ? calls.get(tabId) : null;
    next.set(tabId, { muted: known?.muted ?? false, at: now });
  } else if (word === "hangup") {
    next.delete(tabId);
  } else {
    const muted = /unmuted/i.test(answer) ? false : /muted/i.test(answer) ? true : word === "mute";
    next.set(tabId, { muted, at: calls.get(tabId)?.at ?? now });
  }
  return { calls: next };
}
