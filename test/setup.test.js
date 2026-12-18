import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const temp = mkdtempSync(join(tmpdir(), "prompt-deck-"));
process.env.LOCALAPPDATA = join(temp, "Local App Data");
const { connect, DATA, disconnect, isConnected, windowsEnvironment } =
  await import("../com.forge3.prompt-deck.sdPlugin/bin/setup.js");
const windows = process.platform === "win32";

const INPUT = JSON.stringify({
  session_id: "d4fe1b77-cca2-45a0-9acf-c3dd8a40d914", cwd: "C:\\Zażółć", model: { id: "m" },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } },
  vim: { mode: "NORMAL" },
}, null, 1);

let count = 0;
function environment(settings) {
  const home = join(temp, `home dir ${++count}`);
  const file = join(home, ".claude", "settings.json");
  mkdirSync(join(home, ".claude"), { recursive: true });
  if (settings !== undefined) writeFileSync(file, settings);
  const env = windowsEnvironment(home);
  if (!windows) {
    // The same code paths with the shell script, without needing WSL.
    const dir = join(home, ".claude", "prompt-deck");
    Object.assign(env, { script: "statusline.sh", command: `sh "${dir}/statusline.sh"`, linuxOutput: async () => env.output });
  }
  return { env, file, read: () => JSON.parse(readFileSync(file, "utf8")) };
}
const shells = windows
  ? [["C:\\Program Files\\Git\\bin\\bash.exe", "-c"], ["powershell.exe", "-NoProfile", "-Command"]].filter(([exe]) => !exe.includes("\\") || existsSync(exe))
  : [["sh", "-c"]];
const statusLine = (command, [shell, ...args], input = INPUT) => {
  const env = { ...process.env };
  delete env.MSYSTEM;
  return execFileSync(shell, [...args, command], { input, env, encoding: "utf8" }).replace(/\u001b\[\d*m/g, "").trim();
};

test("connect saves only rate limits and prints them", async () => {
  const { env, read } = environment('{"model":"opus"}');
  await connect(env);
  assert.equal(read().model, "opus");
  assert.equal(await isConnected(env), true);
  for (const shell of shells) {
    writeFileSync(env.output, "");
    assert.equal(statusLine(read().statusLine.command, shell), "5h 23%  7d 41%  #d4fe1b");
    assert.deepEqual(JSON.parse(readFileSync(env.output, "utf8")), JSON.parse(INPUT).rate_limits);
    assert.equal(statusLine(read().statusLine.command, shell, '{"cwd":"/"}'), "");
    assert.deepEqual(JSON.parse(readFileSync(env.output, "utf8")), JSON.parse(INPUT).rate_limits);
  }
  await disconnect(env);
  assert.deepEqual(read(), { model: "opus" });
  assert.equal(existsSync(env.output), false);
});

test("an existing status line keeps working and is restored", async () => {
  for (const shell of shells) {
    const powershell = shell[0].startsWith("powershell");
    const command = powershell
      ? `$d = [Console]::In.ReadToEnd() | ConvertFrom-Json; "mine ' " + $d.vim.mode`
      : `grep -o 'NORMAL' | sed "s/^/mine ' /"`;
    const previous = { type: "command", command, padding: 2 };
    const { env, read } = environment(JSON.stringify({ statusLine: previous }));
    await connect(env);
    await connect(env); // connecting twice must not treat our own script as the previous one
    assert.equal(read().statusLine.padding, 2);
    assert.equal(statusLine(read().statusLine.command, shell), "mine ' NORMAL  #d4fe1b");
    await disconnect(env);
    assert.deepEqual(read().statusLine, previous);
  }
});

test("missing settings are created and invalid ones are left alone", async () => {
  const fresh = environment();
  await connect(fresh.env);
  assert.equal(fresh.read().statusLine.type, "command");
  const broken = environment("{ // comment\n}");
  await assert.rejects(connect(broken.env), /not valid JSON/);
  assert.equal(readFileSync(broken.file, "utf8"), "{ // comment\n}");
  assert.ok(existsSync(DATA));
});
