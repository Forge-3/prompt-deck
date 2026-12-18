// Decides which terminal tab each Terminal Tab key shows.
import type { Tab } from "./types.ts";

export const same = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

export interface SlotKey { context: string; name?: string | undefined; order: number }

// previous: key context -> tab id.
// Keys with a chosen name show that tab. The others keep their tab for as long as it is open,
// so opening or closing a window never moves the remaining tabs to different keys.
export function assignTabs<T extends Pick<Tab, "id" | "name">>(
  keys: readonly SlotKey[], tabs: readonly T[], previous: ReadonlyMap<string, string> = new Map(),
): Map<string, T> {
  const result = new Map<string, T>();
  const taken = new Set<string>();
  const give = (key: SlotKey, tab: T | undefined) => {
    if (!tab) return;
    result.set(key.context, tab);
    taken.add(tab.id);
  };
  for (const key of keys) {
    const { name } = key;
    if (name) give(key, tabs.find((tab) => same(tab.name, name)));
  }
  const automatic = keys.filter((key) => !key.name).sort((a, b) => a.order - b.order);
  for (const key of automatic) {
    give(key, tabs.find((tab) => tab.id === previous.get(key.context) && !taken.has(tab.id)));
  }
  for (const key of automatic) {
    if (!result.has(key.context)) give(key, tabs.find((tab) => !taken.has(tab.id)));
  }
  return result;
}
