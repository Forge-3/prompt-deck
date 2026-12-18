import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMANDS, commandFor, SHORTCUTS } from "../com.forge3.prompt-deck.sdPlugin/bin/commands.js";
import { assignTabs } from "../com.forge3.prompt-deck.sdPlugin/bin/slots.js";
import { readFileSync } from "node:fs";

const tab = (id, name = id) => ({ id, name });
const keys = [1, 2, 3].map((order) => ({ context: `k${order}`, order }));
const ids = (slots) => Object.fromEntries([...slots].map(([context, { id }]) => [context, id]));
const remember = (slots) => new Map(Object.entries(ids(slots)));

test("a new window does not move tabs to other keys", () => {
  const before = assignTabs(keys, [tab("b"), tab("c")]);
  const after = assignTabs(keys, [tab("a"), tab("b"), tab("c")], remember(before));
  assert.deepEqual(ids(after), { k1: "b", k2: "c", k3: "a" });
});

test("a closed tab only frees its own key", () => {
  const before = assignTabs(keys, [tab("a"), tab("b"), tab("c")]);
  const after = assignTabs(keys, [tab("a"), tab("c")], remember(before));
  assert.deepEqual(ids(after), { k1: "a", k3: "c" });
  assert.deepEqual(ids(assignTabs(keys, [tab("a"), tab("c"), tab("d")], remember(after))), { k1: "a", k2: "d", k3: "c" });
});

test("a key with a chosen name wins over automatic keys", () => {
  const before = assignTabs(keys, [tab("1", "api"), tab("2", "web")]);
  const pinned = [{ context: "p", name: "API", order: 9 }, ...keys];
  assert.deepEqual(ids(assignTabs(pinned, [tab("1", "api"), tab("2", "web")], remember(before))), { p: "1", k2: "2" });
});

test("commands are resolved and clearing needs confirmation", () => {
  assert.equal(commandFor({}).text, "/compact");
  assert.equal(commandFor({ command: "clear" }).confirm, true);
  assert.equal(commandFor({ command: "custom", custom: " clear work" }).confirm, true);
  assert.deepEqual(commandFor({ command: "custom", custom: "/my-skill x" }), { text: "/my-skill x", label: "my-skill x", confirm: false });
  assert.equal(commandFor({ command: "custom", custom: " " }), null);
  assert.equal(new Set(COMMANDS.map(({ name }) => name)).size, COMMANDS.length);
});

test("every shortcut exists in the terminal helper", () => {
  const helper = readFileSync(new URL("../com.forge3.prompt-deck.sdPlugin/bin/terminal.ps1", import.meta.url), "utf8");
  for (const { name } of SHORTCUTS) assert.match(helper, new RegExp(`\\b${name} = @\\(0x`));
});
