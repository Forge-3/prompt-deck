// Writes the HTML pages that the Marketplace images are screenshots of.
// Usage: node marketplace/render.ts <output folder>
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { dictateKey, iconKey, micKey, phoneKey, shortcutKey, terminalKey, type TerminalState, usageKey } from "../src/plugin/render.ts";

const now = 0;
const usage = {
  session: { percent: 42, resetsAt: (2 * 60 + 35) * 60_000 },
  weekly: { percent: 76, resetsAt: (3 * 24 + 4) * 3_600_000 },
};
const tab = (name: string, status?: TerminalState["status"], active = false) =>
  terminalKey(name, { missing: false, active, ...(status && { status }) });
const all = {
  usage: usageKey(usage, "both", now), session: usageKey(usage, "session", now), weekly: usageKey(usage, "weekly", now),
};
const page = (title: string, size: number, keys: string[]) => `<!DOCTYPE html><meta charset="utf-8"><style>
body{margin:0;width:1920px;height:960px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:80px;background:#0c0d10;color:#fff;font:600 76px "Segoe UI",sans-serif}
div{display:flex;flex-wrap:wrap;justify-content:center;gap:40px;max-width:1800px}
svg{width:${size}px;height:${size}px;border-radius:${size / 8}px}</style>${title}<div>${keys.join("")}</div>`;
const output = process.argv[2];
if (!output) throw new Error("Name the output folder.");
const pages = {
  "thumbnail": page("Prompt Deck", 340, [all.session, tab("website", "waiting"), iconKey("compact", "Compact"), phoneKey("call")]),
  "gallery-1-usage": page("Your usage limits at a glance", 440, [all.usage, all.session, all.weekly]),
  "gallery-2-tabs": page("See which terminal needs you", 340, [tab("website", "waiting"), tab("api", "busy", true), tab("mobile-app", "idle"), tab("logs")]),
  "gallery-4-commands": page("Commands, prompts and shortcuts", 340, [
    iconKey("compact", "Compact"), iconKey("code-review", "Code review"), iconKey("prompt", "Run tests"), shortcutKey({ name: "interrupt", label: "Interrupt", keys: "Esc" }),
  ]),
  "gallery-3-voice": page("Dictation and voice calls", 320, [dictateKey("listening", "api"), phoneKey("call"), micKey({ muted: true }, "website"), phoneKey("hangup")]),
};
for (const [name, html] of Object.entries(pages)) writeFileSync(join(output, `${name}.html`), html);
