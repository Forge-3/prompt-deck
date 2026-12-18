import assert from "node:assert/strict";
import { test } from "node:test";
import { usageKey } from "../com.forge3.prompt-deck.sdPlugin/bin/render.js";
import { merge } from "../com.forge3.prompt-deck.sdPlugin/bin/usage.js";

const limits = (percent, resets_at) => ({ five_hour: { used_percentage: percent, resets_at } });

test("an idle session does not lower the usage of the same window", () => {
  const current = merge({}, limits(40, 100_000));
  assert.equal(merge(current, limits(25, 100_000)).session.percent, 40);
  assert.equal(merge(current, limits(41, 100_000)).session.percent, 41);
});

test("a newer window replaces an older one, never the other way round", () => {
  const current = merge({}, limits(90, 100_000));
  const next = merge(current, limits(2, 118_000));
  assert.equal(next.session.percent, 2);
  assert.equal(merge(next, limits(90, 100_000)).session.percent, 2);
});

test("missing or malformed windows are ignored", () => {
  assert.deepEqual(merge({}, null), {});
  assert.deepEqual(merge({}, { five_hour: { used_percentage: "x" } }), {});
});

test("usage shows 0% once the window has passed", () => {
  const usage = merge({}, limits(80, 1000));
  assert.match(usageKey(usage, "session", 999_000), />80%</);
  assert.match(usageKey(usage, "session", 1_000_001), />0%</);
});
