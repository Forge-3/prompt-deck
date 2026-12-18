// Follows what every Claude Code session is doing, using "claude agents --json",
// the documented way to read session state from another program.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const END = "--end--";
// One listing per input line. The loop ends by itself when the plugin closes the pipe.
const WSL_LOOP = `c=$(command -v claude || echo "$HOME/.local/bin/claude")
[ -x "$c" ] || c=$(bash -lic 'command -v claude' 2>/dev/null | tail -n 1)
while read -r _; do "$c" agents --json 2>/dev/null; printf '\\n${END}\\n'; done`;

// The status line prints "#" and the first six characters of the session ID.
export const markerOf = (sessionId) => sessionId.slice(0, 6);

export function parseSessions(text) {
  const result = new Map();
  let list;
  try { list = JSON.parse(text); } catch { return result; }
  for (const { sessionId, status, waitingFor } of Array.isArray(list) ? list : []) {
    if (sessionId && status) result.set(markerOf(sessionId), { status, waitingFor });
  }
  return result;
}

// What a Terminal Tab key shows: "waiting", "busy", "idle", or null for a tab without Claude Code.
export function tabStatus(tab, marker, sessions) {
  const session = sessions.get(marker);
  if (session) return { status: ["busy", "waiting"].includes(session.status) ? session.status : "idle", waitingFor: session.waitingFor };
  // Not connected: the open tab of each window can still be judged by its screen.
  if (tab.selected && tab.claude) return { status: tab.busy ? "busy" : "idle" };
  return null;
}

function wslSource(distro, onList) {
  let child = null;
  let waitingSince = 0;
  const start = () => {
    const started = spawn("wsl.exe", ["-d", distro, "--exec", "sh", "-c", WSL_LOOP], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let buffer = "";
    started.stdout.setEncoding("utf8").on("data", (chunk) => {
      buffer += chunk;
      const end = buffer.lastIndexOf(END);
      if (end < 0) return;
      const list = buffer.slice(0, end).split(END).at(-1);
      buffer = buffer.slice(end + END.length);
      waitingSince = 0;
      onList(list);
    });
    started.stdin.on("error", () => {});
    const stopped = () => {
      if (child !== started) return;
      child = null;
      waitingSince = 0;
      onList("[]");
    };
    started.on("error", stopped);
    started.on("exit", stopped);
    return started;
  };
  const stop = () => {
    child?.stdin.end();
    child?.kill();
    child = null;
    waitingSince = 0;
  };
  return {
    stop,
    poll() {
      if (waitingSince && Date.now() - waitingSince < 20_000) return;
      if (waitingSince) stop();
      child ??= start();
      waitingSince = Date.now();
      child.stdin.write("\n");
    },
  };
}

function windowsSource(onList) {
  let busy = false;
  return {
    stop() {},
    poll() {
      if (busy) return;
      busy = true;
      const installed = join(homedir(), ".local", "bin", "claude.exe");
      const options = { windowsHide: true, timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] };
      const child = existsSync(installed)
        ? spawn(installed, ["agents", "--json"], options)
        : spawn("claude agents --json", { ...options, shell: true }); // npm installs a .cmd file
      let out = "";
      child.stdout.setEncoding("utf8").on("data", (chunk) => { out += chunk; });
      child.on("error", () => { busy = false; });
      child.on("close", () => {
        busy = false;
        onList(out);
      });
    },
  };
}

export function createSessions(onChange) {
  const sources = new Map(); // environment id -> { source, sessions }
  const all = () => new Map([...sources.values()].flatMap(({ sessions }) => [...sessions]));
  return {
    all,
    // Follows exactly the given environment ids.
    follow(ids) {
      for (const [id, { source }] of sources) {
        if (ids.includes(id)) continue;
        source.stop();
        sources.delete(id);
      }
      for (const id of ids) {
        if (sources.has(id)) continue;
        const entry = { sessions: new Map() };
        const onList = (text) => {
          const before = JSON.stringify([...entry.sessions]);
          entry.sessions = parseSessions(text);
          if (JSON.stringify([...entry.sessions]) !== before) onChange();
        };
        entry.source = id === "windows" ? windowsSource(onList) : wslSource(id.slice(4), onList);
        sources.set(id, entry);
      }
    },
    poll() { for (const { source } of sources.values()) source.poll(); },
  };
}
