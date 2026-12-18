// Key images as 144x144 SVG.
const FONT = `font-family="Segoe UI, Arial, sans-serif"`;
const ACCENT = "#62b0ff";
const MUTED = "#9a9a9f";

const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (value, x, y, size, fill = "#fff", extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${FONT} ${extra}>${escape(value)}</text>`;
const centered = (value, y, size, fill, weight = 600) =>
  text(value, 72, y, size, fill, `font-weight="${weight}" text-anchor="middle"`);
const svg = (body, background = "#17191d") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="${background}"/>${body}</svg>`;

export function messageKey(lines) {
  return svg(lines.map((line, i) => centered(line, 66 + i * 26, 20, "#fff")).join(""), "#6b2a22");
}

function remaining(resetsAt, now) {
  const minutes = Math.ceil((resetsAt - now) / 60_000);
  if (minutes <= 0) return "reset";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

// After the reset time nothing has been used yet, as far as this computer knows.
const used = (data, now) => (!data ? null : data.resetsAt <= now ? 0 : Math.round(data.percent));
const color = (percent) => (percent >= 90 ? "#ff5a4f" : percent >= 70 ? "#ffb020" : "#4cc38a");
const clamp = (percent) => Math.max(0, Math.min(100, percent));

function row(label, data, y, now) {
  const percent = used(data, now);
  return text(label, 12, y + 17, 18, MUTED, `font-weight="600"`)
    + text(percent === null ? "–" : `${percent}%`, 132, y + 19, 24, "#fff", `font-weight="700" text-anchor="end"`)
    + `<rect x="12" y="${y + 27}" width="120" height="9" rx="4.5" fill="#343840"/>`
    + (percent > 0 ? `<rect x="12" y="${y + 27}" width="${Math.max(9, clamp(percent) * 1.2)}" height="9" rx="4.5" fill="${color(percent)}"/>` : "")
    + text(data ? remaining(data.resetsAt, now) : "", 132, y + 53, 14, MUTED, `text-anchor="end"`);
}

// A ring that fills the whole key.
function gauge(label, data, now) {
  const percent = used(data, now);
  const length = 2 * Math.PI * 59;
  const ring = (stroke, part) =>
    `<circle cx="72" cy="72" r="59" fill="none" stroke="${stroke}" stroke-width="16" stroke-dasharray="${(length * part).toFixed(1)} 400" transform="rotate(-90 72 72)"/>`;
  return ring("#343840", 1) + (percent > 0 ? ring(color(percent), clamp(percent) / 100) : "")
    + centered(label, 50, 16, MUTED)
    + centered(percent === null ? "–" : `${percent}%`, 84, percent >= 100 ? 33 : 37, "#fff", 700)
    + centered(data ? remaining(data.resetsAt, now) : "", 105, 15, MUTED);
}

export const gaugeKey = (usage, kind, now) => usageKey(usage, kind, now);

export function usageKey(usage, view = "both", now = Date.now()) {
  if (!usage.session && !usage.weekly) {
    return svg(centered("No data", 58, 22, "#fff", 700) + centered("Connect it in", 88, 16, MUTED) + centered("key settings", 109, 16, MUTED));
  }
  return svg(view === "session" ? gauge("5h", usage.session, now)
    : view === "weekly" ? gauge("week", usage.weekly, now)
    : row("5h", usage.session, 8, now) + row("Week", usage.weekly, 78, now));
}

function wrap(name, width, maxLines) {
  const lines = [];
  for (const word of name.split(/(?<=[-_/])|\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    const glue = last && !/[-_/]$/.test(last) ? " " : "";
    if (last !== undefined && (last + glue + word).length <= width) lines[lines.length - 1] = last + glue + word;
    else for (let i = 0; i < word.length; i += width) lines.push(word.slice(i, i + width));
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, width - 1) + "…";
  }
  return lines;
}

export function terminalKey(name, { missing, active }) {
  if (!name) return svg(centered("–", 80, 28, "#55524f"));
  const size = name.length <= 10 ? 23 : 19;
  const lines = wrap(name, size === 23 ? 10 : 12, 3);
  const top = 84 - (lines.length - 1) * 12;
  return svg(
    text(">_", 14, 34, 22, missing ? "#55524f" : ACCENT, `font-weight="700"`)
    + lines.map((line, i) => centered(line, top + i * 24, size, missing ? "#77736f" : "#fff")).join("")
    + (missing ? centered("closed", 134, 14, "#77736f") : "")
    + (active ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="${ACCENT}" stroke-width="5"/>` : ""));
}

// Slash Command ("/") and Saved Prompt (">") keys.
export function textKey(sign, label) {
  if (!label) return svg(text(sign, 14, 38, 30, ACCENT, `font-weight="700"`) + centered("Set up in", 80, 17, MUTED) + centered("key settings", 102, 17, MUTED));
  const size = label.length <= 10 ? 23 : 19;
  const lines = wrap(label, size === 23 ? 10 : 12, 3);
  return svg(text(sign, 14, 38, 30, ACCENT, `font-weight="700"`)
    + lines.map((line, i) => centered(line, 92 - (lines.length - 1) * 12 + i * 24, size, "#fff")).join(""));
}

export function shortcutKey({ label, keys }) {
  const width = 24 + keys.length * 9;
  const lines = wrap(label, 12, 2);
  return svg(`<rect x="${72 - width / 2}" y="18" width="${width}" height="34" rx="8" fill="#0c0d10" stroke="${ACCENT}" stroke-width="2.5"/>`
    + centered(keys, 41, 16, ACCENT) + lines.map((line, i) => centered(line, 92 - (lines.length - 1) * 8 + i * 24, 19, "#fff")).join(""));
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
export function phoneKey(kind, tab) {
  const { label, color, turn } = PHONES[kind];
  return svg(`<path d="${PHONE}" fill="${color}" transform="translate(72 ${kind === "call" ? 32 : 36}) scale(.85)${turn}"/>`
    + badge
    + centered(label, tab ? 120 : 127, 19, "#fff")
    + (tab ? centered(wrap(tab, 16, 1)[0], 137, 13, MUTED) : ""));
}

// Shows the current state, not what a press will do.
export function micKey(muted) {
  const state = muted ? "#ff5a4f" : "#4cc38a";
  return svg(`<g transform="translate(72 34) scale(.85)" fill="none" stroke="${state}" stroke-linecap="round"><path d="${MIC}" stroke-width="6"/>`
    + (muted ? `<path d="M-26 -28L26 22" stroke="#fff" stroke-width="6"/>` : "") + "</g>"
    + badge
    + centered(muted ? "Muted" : "Mic on", 127, 19, muted ? state : "#fff")
    + (muted ? `<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="${state}" stroke-width="5"/>` : ""));
}
