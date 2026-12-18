// Decides which terminal tab each Terminal Tab key shows.
export const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

// keys: [{ context, name, order }], tabs: [{ id, name }], previous: Map(context -> tab id).
// Keys with a chosen name show that tab. The others keep their tab for as long as it is open,
// so opening or closing a window never moves the remaining tabs to different keys.
export function assignTabs(keys, tabs, previous = new Map()) {
  const result = new Map();
  const taken = new Set();
  const give = (key, tab) => {
    if (!tab) return;
    result.set(key.context, tab);
    taken.add(tab.id);
  };
  for (const key of keys) if (key.name) give(key, tabs.find((tab) => same(tab.name, key.name)));
  const automatic = keys.filter((key) => !key.name).sort((a, b) => a.order - b.order);
  for (const key of automatic) {
    give(key, tabs.find((tab) => tab.id === previous.get(key.context) && !taken.has(tab.id)));
  }
  for (const key of automatic) {
    if (!result.has(key.context)) give(key, tabs.find((tab) => !taken.has(tab.id)));
  }
  return result;
}
