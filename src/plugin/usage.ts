// Reads the rate limits saved by the status line scripts.
import { mkdirSync, readdirSync, readFileSync, watch } from "node:fs";
import { join } from "node:path";

import type { Usage } from "./types.ts";

const WINDOWS = [["session", "five_hour"], ["weekly", "seven_day"]] as const;

// "rate_limits" as Claude Code writes it. Anything can be missing.
export type RateLimits = { [field in (typeof WINDOWS)[number][1]]?: { used_percentage?: unknown; resets_at?: unknown } | null } | null;
const isNumber = (value: unknown): value is number => Number.isFinite(value);

// Every open session reports the limits it saw last, so an idle session can report old
// numbers. Within one window usage only grows: keep the highest value of the newest window.
export function merge(current: Usage, limits: RateLimits): Usage {
  const result: Usage = { ...current };
  for (const [name, field] of WINDOWS) {
    const { used_percentage: percent, resets_at: resetsAt } = limits?.[field] ?? {};
    if (!isNumber(percent) || !isNumber(resetsAt)) continue;
    const next = { percent, resetsAt: resetsAt * 1000 };
    const known = result[name];
    const sameWindow = known && Math.abs(known.resetsAt - next.resetsAt) < 10 * 60_000;
    if (!known || (sameWindow ? next.percent > known.percent : next.resetsAt > known.resetsAt)) result[name] = next;
  }
  return result;
}

export function createUsage(folder: string, onChange: () => void) {
  let usage: Usage = {};
  const read = () => {
    const before = JSON.stringify(usage);
    let files: string[] = [];
    try { files = readdirSync(folder).filter((name) => name.endsWith(".json")); } catch { return; }
    for (const file of files) {
      try { usage = merge(usage, JSON.parse(readFileSync(join(folder, file), "utf8")) as RateLimits); } catch { /* being written */ }
    }
    if (JSON.stringify(usage) !== before) onChange();
  };
  mkdirSync(folder, { recursive: true });
  let timer: NodeJS.Timeout | undefined;
  watch(folder, () => { clearTimeout(timer); timer = setTimeout(read, 100); }).on("error", () => {});
  read();
  return { get: () => usage, read, reset: () => { usage = {}; read(); onChange(); } };
}
