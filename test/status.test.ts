import assert from "node:assert/strict";
import { test } from "node:test";
import { applyResult, voiceTarget, voiceWord } from "../src/plugin/calls.ts";
import { COMMANDS, SHORTCUTS } from "../src/plugin/commands.ts";
import { isIcon } from "../src/plugin/icons.ts";
import { dictateKey, micKey, terminalKey } from "../src/plugin/render.ts";
import { parseSessions, tabStatus } from "../src/plugin/sessions.ts";
import { same } from "../src/plugin/slots.ts";

const LIST = JSON.stringify([
  { sessionId: "aaaaaa11-0", status: "busy" }, { sessionId: "bbbbbb11-0", status: "waiting", waitingFor: "permission prompt" },
  { sessionId: "cccccc11-0", status: "idle" }, { sessionId: "dddddd11-0", state: "blocked" },
]);

test("sessions give every tab its state, also in the background", () => {
  const sessions = parseSessions(LIST);
  const background = { selected: false };
  assert.equal(tabStatus(background, "aaaaaa", sessions)?.status, "busy");
  assert.deepEqual(tabStatus(background, "bbbbbb", sessions), { status: "waiting", waitingFor: "permission prompt" });
  assert.equal(tabStatus(background, "cccccc", sessions)?.status, "idle");
  assert.equal(tabStatus(background, undefined, sessions), null);
  assert.equal(tabStatus({ selected: true, claude: true, busy: true }, undefined, sessions)?.status, "busy");
  assert.equal(parseSessions("error: unknown option").size, 0);
  assert.match(terminalKey("api", { missing: false, active: false, status: "waiting", waitingFor: "permission prompt" }), />permission\?</);
});

test("each tab keeps its own microphone state", () => {
  const tabs = [{ id: "1", name: "api" }, { id: "2", name: "web" }, { id: "3", name: "docs" }];
  let calls = applyResult(new Map(), "1", "call", "Started a call with Claude.", 1).calls;
  calls = applyResult(calls, "2", "call", "Started a call with Claude.", 2).calls;
  calls = applyResult(calls, "1", "mute", "Muted the microphone.").calls;
  assert.equal(calls.get("1")?.muted, true);
  assert.equal(calls.get("2")?.muted, false);
  assert.equal(voiceTarget(calls, tabs, tabs[0], undefined, same)?.id, "1");
  assert.equal(voiceTarget(calls, tabs, tabs[1], undefined, same)?.id, "2");
  assert.equal(voiceTarget(calls, tabs, tabs[2], undefined, same)?.id, "2"); // latest call
  assert.equal(voiceTarget(calls, tabs, tabs[2], "API", same)?.id, "1");
  assert.equal(applyResult(calls, "1", "hangup", "Ended the call.").calls.has("1"), false);
});

test("the answer of Claude Code wins over the expected state", () => {
  const calls = new Map([["1", { muted: false, at: 1 }]]);
  assert.equal(applyResult(calls, "1", "mute", "Unmuted the microphone.").calls.get("1")?.muted, false);
  assert.equal(applyResult(calls, "1", "mute", null).calls.get("1")?.muted, true);
  const gone = applyResult(calls, "1", "mute", "Not on a call. Run /voice call to start one.");
  assert.deepEqual([gone.error, gone.calls.size], ["no-call", 0]);
  assert.equal(applyResult(new Map(), "1", "call", "No microphone found.").error, "call-failed");
  assert.match(micKey(undefined, "api"), />No call</);
});

test("every command and shortcut has an icon", () => {
  for (const { name } of [...COMMANDS, ...SHORTCUTS]) assert.ok(isIcon(name), name);
});

test("the dictation key is green only while Claude Code listens", () => {
  assert.match(dictateKey("listening", "api"), />Listening</);
  assert.match(dictateKey("ready"), />Hold to talk</);
  assert.notEqual(dictateKey("starting"), dictateKey("listening"));
});

test("the call and microphone keys are toggles", () => {
  const call = { muted: false, at: 1 };
  assert.equal(voiceWord("call", undefined), "call");
  assert.equal(voiceWord("call", call), "hangup");
  assert.equal(voiceWord("hangup", undefined), "hangup");
  assert.equal(voiceWord("mute", call), "mute");
  assert.equal(voiceWord("mute", { ...call, muted: true }), "unmute");
});
