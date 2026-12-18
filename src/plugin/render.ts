// Key images as 144x144 SVG.
import type { Shortcut } from "./commands.ts";
import { type IconName, ICONS, isIcon } from "./icons.ts";
import type { Call, Limit, TabStatus, Usage } from "./types.ts";

const FONT = `font-family="Segoe UI, Arial, sans-serif"`;
const ACCENT = "#62b0ff";
const MUTED = "#9a9a9f";

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (value: string, x: number, y: number, size: number, fill = "#fff", extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${FONT} ${extra}>${escape(value)}</text>`;
const centered = (value: string, y: number, size: number, fill: string, weight = 600) =>
  text(value, 72, y, size, fill, `font-weight="${weight}" text-anchor="middle"`);
const svg = (body: string, background = "#17191d") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="${background}"/>${body}</svg>`;

// Draws an icon with its center at x, y.
const icon = (name: IconName, x: number, y: number, size: number, stroke: string, width = 2) =>
  `<path d="${ICONS[name]}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})"/>`;

export function messageKey(lines: readonly string[]): string {
  return svg(lines.map((line, i) => centered(line, 66 + i * 26, 20, "#fff")).join(""), "#6b2a22");
}

function remaining(resetsAt: number, now: number): string {
  const minutes = Math.ceil((resetsAt - now) / 60_000);
  if (minutes <= 0) return "reset";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

// After the reset time nothing has been used yet, as far as this computer knows.
const used = (data: Limit | undefined, now: number): number | null => (!data ? null : data.resetsAt <= now ? 0 : Math.round(data.percent));
const color = (percent: number) => (percent >= 90 ? "#ff5a4f" : percent >= 70 ? "#ffb020" : "#4cc38a");
const clamp = (percent: number) => Math.max(0, Math.min(100, percent));

function row(label: string, data: Limit | undefined, y: number, now: number): string {
  const percent = used(data, now);
  return text(label, 12, y + 17, 18, MUTED, `font-weight="600"`)
    + text(percent === null ? "–" : `${percent}%`, 132, y + 19, 24, "#fff", `font-weight="700" text-anchor="end"`)
    + `<rect x="12" y="${y + 27}" width="120" height="9" rx="4.5" fill="#343840"/>`
    + (percent ? `<rect x="12" y="${y + 27}" width="${Math.max(9, clamp(percent) * 1.2)}" height="9" rx="4.5" fill="${color(percent)}"/>` : "")
    + text(data ? remaining(data.resetsAt, now) : "", 132, y + 53, 14, MUTED, `text-anchor="end"`);
}

// A ring that fills the whole key.
function gauge(label: string, data: Limit | undefined, now: number): string {
  const percent = used(data, now);
  const length = 2 * Math.PI * 59;
  const ring = (stroke: string, part: number) =>
    `<circle cx="72" cy="72" r="59" fill="none" stroke="${stroke}" stroke-width="16" stroke-dasharray="${(length * part).toFixed(1)} 400" transform="rotate(-90 72 72)"/>`;
  return ring("#343840", 1) + (percent ? ring(color(percent), clamp(percent) / 100) : "")
    + centered(label, 50, 16, MUTED)
    + centered(percent === null ? "–" : `${percent}%`, 84, (percent ?? 0) >= 100 ? 33 : 37, "#fff", 700)
    + centered(data ? remaining(data.resetsAt, now) : "", 105, 15, MUTED);
}

export function usageKey(usage: Usage, view: "both" | "session" | "weekly" = "both", now = Date.now()): string {
  if (!usage.session && !usage.weekly) {
    return svg(centered("No data", 58, 22, "#fff", 700) + centered("Connect it in", 88, 16, MUTED) + centered("key settings", 109, 16, MUTED));
  }
  return svg(view === "session" ? gauge("5h", usage.session, now)
    : view === "weekly" ? gauge("week", usage.weekly, now)
    : row("5h", usage.session, 8, now) + row("Week", usage.weekly, 78, now));
}

function wrap(name: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const word of name.split(/(?<=[-_/])|\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    const glue = last && !/[-_/]$/.test(last) ? " " : "";
    if (last !== undefined && (last + glue + word).length <= width) lines[lines.length - 1] = last + glue + word;
    else for (let i = 0; i < word.length; i += width) lines.push(word.slice(i, i + width));
  }
  if (lines.length > maxLines) {
    const last = lines[maxLines - 1] ?? "";
    lines.splice(maxLines - 1, Infinity, last.slice(0, width - 1) + "…");
  }
  return lines;
}

const shorten = (name: string, width: number) => wrap(name, width, 1)[0] ?? "";

const STATES = {
  busy: { label: "working", color: ACCENT, background: "#17191d" },
  waiting: { label: "needs you", color: "#ffb020", background: "#4a3408" },
  idle: { label: "ready", color: "#4cc38a", background: "#17191d" },
};
const WAITING: Record<string, string> = { "permission prompt": "permission?", "input needed": "question", "sandbox request": "permission?", "dialog open": "dialog open" };

export interface TerminalState extends Partial<TabStatus> { missing: boolean; active: boolean }

export function terminalKey(name: string | undefined, { missing, active, status, waitingFor }: TerminalState): string {
  if (!name) return svg(icon("terminal", 72, 72, 40, "#4a4d55"));
  const state = status && STATES[status];
  const size = name.length <= 10 ? 22 : 18;
  const lines = wrap(name, size === 22 ? 11 : 13, 2);
  const label = missing ? "closed" : (waitingFor && status === "waiting" && WAITING[waitingFor]) || state?.label;
  const middle = label ? 89 : 97;
  return svg(
    icon(status ?? "terminal", 72, 38, state ? 44 : 36, missing ? "#4a4d55" : state?.color ?? MUTED)
    + lines.map((line, i) => centered(line, middle - (lines.length - 1) * 9 + i * 21, size, missing ? "#77736f" : "#fff")).join("")
    + (label ? centered(label, 128, 16, missing ? "#77736f" : state?.color ?? MUTED) : "")
    + (active ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="#fff" stroke-width="4"/>` : ""),
    missing ? undefined : state?.background);
}

// Slash Command and Saved Prompt keys.
export function iconKey(name: string, label: string | undefined): string {
  const picture = icon(isIcon(name) ? name : "custom", 72, 44, 50, ACCENT);
  if (!label) return svg(picture + centered("Set up in", 98, 17, MUTED) + centered("key settings", 120, 17, MUTED));
  const size = label.length <= 10 ? 22 : 18;
  const lines = wrap(label, size === 22 ? 11 : 13, 2);
  return svg(picture + lines.map((line, i) => centered(line, 108 - (lines.length - 1) * 8 + i * 22, size, "#fff")).join(""));
}

export function shortcutKey({ name, label, keys }: Shortcut): string {
  return svg(icon(isIcon(name) ? name : "custom", 72, 42, 48, ACCENT) + centered(shorten(label, 13), 100, 18, "#fff") + centered(keys, 126, 15, MUTED));
}

const PHONE = "M-22 -26c4 -4 9 -4 12 0l6 9c2 4 1 7 -2 10l-4 4c3 7 8 12 15 15l4 -4c3 -3 6 -4 10 -2l9 6c4 3 4 8 0 12c-5 6 -12 8 -19 6c-18 -5 -32 -19 -37 -37c-2 -7 0 -14 6 -19z";
const MIC = "M0 -30a10 10 0 0 1 10 10v16a10 10 0 0 1 -20 0v-16a10 10 0 0 1 10 -10zM-18 -6a18 18 0 0 0 36 0M0 12v12M-10 24h20";

// Terminal prompt badge: marks the voice keys as belonging to a terminal tab.
const badge = `<rect x="38" y="62" width="68" height="40" rx="8" fill="#0c0d10" stroke="${ACCENT}" stroke-width="3"/>`
  + `<path d="M52 74l9 8-9 8M68 91h20" fill="none" stroke="${ACCENT}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;

const PHONES = {
  call: { label: "Call", color: "#4cc38a", turn: "" },
  hangup: { label: "Hang up", color: "#ff5a4f", turn: " rotate(135)" },
};
export function phoneKey(kind: keyof typeof PHONES, tab?: string): string {
  const { label, color, turn } = PHONES[kind];
  return svg(`<path d="${PHONE}" fill="${color}" transform="translate(72 ${kind === "call" ? 32 : 36}) scale(.85)${turn}"/>`
    + badge
    + centered(label, tab ? 120 : 127, 19, "#fff")
    + (tab ? centered(shorten(tab, 16), 137, 13, MUTED) : ""));
}

// Shows the current state of the call in one tab, not what a press will do.
export function micKey(call: Pick<Call, "muted"> | undefined, tab?: string): string {
  const muted = call?.muted;
  const state = !call ? "#77736f" : muted ? "#ff5a4f" : "#4cc38a";
  return svg(`<g transform="translate(72 46)" fill="none" stroke="${state}" stroke-linecap="round"><path d="${MIC}" stroke-width="6"/>`
    + (muted ? `<path d="M-26 -28L26 22" stroke="#fff" stroke-width="6"/>` : "") + "</g>"
    + centered(!call ? "No call" : muted ? "Muted" : "Mic on", 103, 21, !call ? MUTED : muted ? state : "#fff")
    + (call && tab ? centered(shorten(tab, 15), 127, 15, MUTED) : "")
    + (muted ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="${state}" stroke-width="5"/>` : ""));
}

// Push-to-talk. Green only while Claude Code says that it is listening.
export function dictateKey(state: "ready" | "starting" | "listening", tab?: string): string {
  const listening = state === "listening";
  const stroke = listening ? "#4cc38a" : state === "starting" ? "#ffb020" : ACCENT;
  const waves = `<path d="M34 34a26 26 0 0 0 0 28M22 26a40 40 0 0 0 0 44M110 34a26 26 0 0 1 0 28M122 26a40 40 0 0 1 0 44" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>`;
  return svg(icon("mic", 72, 48, 66, stroke, 2.2) + (listening ? waves : "")
    + centered(listening ? "Listening" : state === "starting" ? "Starting" : "Hold to talk", 109, 20, "#fff")
    + (tab ? centered(shorten(tab, 15), 131, 15, MUTED) : "")
    + (listening ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="${stroke}" stroke-width="5"/>` : ""),
    listening ? "#123524" : undefined);
}
