// Remembers the voice call of each terminal tab, because every tab has its own microphone state.
// Calls: Map(tab id -> { muted, at }).

// The tab that a voice key acts on and describes: the chosen tab, else the tab in front
// when it has a call, else the tab with the latest call, else the tab in front.
export function voiceTarget(calls, tabs, front, chosenName, same) {
  if (chosenName) return tabs.find((tab) => same(tab.name, chosenName));
  if (front && calls.has(front.id)) return front;
  const latest = tabs.filter((tab) => calls.has(tab.id)).sort((a, b) => calls.get(b.id).at - calls.get(a.id).at)[0];
  return latest ?? front;
}

// Claude Code's own answer decides. Without one (Claude is busy) the command is assumed to have worked.
export function applyResult(calls, tabId, word, result, now = Date.now()) {
  const next = new Map(calls);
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
