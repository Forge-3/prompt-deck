// Connects Claude Code's status line to the plugin, and restores it on disconnect.
// Only runs when the user presses a button in the key settings.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scripts = join(dirname(fileURLToPath(import.meta.url)), "..", "statusline");
const DIR = "prompt-deck";
export const DATA = join(process.env.LOCALAPPDATA ?? homedir(), "PromptDeck");

function run(command, args, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, env: { ...process.env, WSL_UTF8: "1" } });
    const timer = setTimeout(() => child.kill(), 30_000);
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { out += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { err += chunk; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(err.trim() || `${command} exited with ${code}`));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// An environment gives access to files inside one ~/.claude directory.
export function windowsEnvironment(home = homedir()) {
  const root = join(home, ".claude");
  return {
    id: "windows",
    label: "Windows",
    output: join(DATA, "windows.json"),
    script: "statusline.ps1",
    command: `powershell -NoProfile -ExecutionPolicy Bypass -File "${join(root, DIR, "statusline.ps1").replaceAll("\\", "/")}"`,
    exists: async () => existsSync(root),
    read: async (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : null),
    write: async (name, text) => {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    },
    removeDir: async () => rmSync(join(root, DIR), { recursive: true, force: true }),
  };
}

export function wslEnvironment(distro) {
  const sh = (script, args = [], input) => run("wsl.exe", ["-d", distro, "--exec", "sh", "-c", script, "sh", ...args], input);
  const output = join(DATA, `wsl-${distro.replace(/[^\w.-]/g, "_")}.json`);
  return {
    id: `wsl:${distro}`,
    label: `WSL: ${distro}`,
    output,
    script: "statusline.sh",
    command: `sh ~/.claude/${DIR}/statusline.sh`,
    linuxOutput: async () => (await run("wsl.exe", ["-d", distro, "--exec", "wslpath", "-u", output])).trim(),
    exists: async () => (await sh('[ -d ~/.claude ] && echo yes || echo no')).trim() === "yes",
    read: async (name) => {
      const text = await sh('if [ -f ~/.claude/"$1" ]; then printf 1; cat ~/.claude/"$1"; fi', [name]);
      return text ? text.slice(1) : null;
    },
    // Writing through "cat" keeps symlinked settings files (dotfiles) intact.
    write: (name, text) => sh('mkdir -p ~/.claude/prompt-deck && cat > ~/.claude/"$1"', [name], text),
    removeDir: () => sh("rm -rf ~/.claude/prompt-deck"),
  };
}

async function readSettings(env) {
  if (!(await env.exists())) throw new Error("Claude Code was not found here.");
  const text = await env.read("settings.json");
  if (!text?.trim()) return { text: text ?? "", settings: {} };
  let settings;
  try { settings = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { /* handled below */ }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("settings.json is not valid JSON, so it was left unchanged.");
  }
  return { text, settings };
}

const isOurs = (settings) => settings.statusLine?.command?.includes(`${DIR}/statusline.`) === true;
const saveSettings = (env, settings) => env.write("settings.json", JSON.stringify(settings, null, 2) + "\n");

export const isConnected = async (env) => (await env.exists()) && isOurs((await readSettings(env)).settings);

export async function connect(env) {
  const { text, settings } = await readSettings(env);
  mkdirSync(DATA, { recursive: true });
  if (!isOurs(settings)) {
    const previous = settings.statusLine;
    await env.removeDir();
    await env.write(`${DIR}/settings-backup.json`, text);
    if (previous) await env.write(`${DIR}/previous.json`, JSON.stringify(previous));
    if (previous?.command) {
      await env.write(`${DIR}/previous.sh`, previous.command + "\n");
      await env.write(`${DIR}/previous.ps1`, "\uFEFF" + previous.command + "\r\n");
    }
  }
  await env.write(`${DIR}/${env.script}`, readFileSync(join(scripts, env.script), "utf8"));
  if (env.linuxOutput) await env.write(`${DIR}/output-path`, await env.linuxOutput());
  // Last, so that a failure above never leaves a broken status line behind.
  await saveSettings(env, { ...settings, statusLine: { ...settings.statusLine, type: "command", command: env.command } });
}

export async function disconnect(env) {
  const { settings } = await readSettings(env);
  if (isOurs(settings)) {
    const previous = await env.read(`${DIR}/previous.json`);
    if (previous) settings.statusLine = JSON.parse(previous);
    else delete settings.statusLine;
    await saveSettings(env, settings);
  }
  await env.removeDir();
  rmSync(env.output, { force: true });
}

// After a plugin update, brings the scripts of a connected environment up to date.
export async function updateScript(env) {
  const current = readFileSync(join(scripts, env.script), "utf8");
  if ((await env.read(`${DIR}/${env.script}`)) !== current) await env.write(`${DIR}/${env.script}`, current);
}

async function distros(...args) {
  try {
    const names = (await run("wsl.exe", ["--list", "--quiet", ...args])).split(/\r?\n/).map((name) => name.trim());
    return names.filter((name) => name && !/^(docker-desktop|podman-machine)/.test(name));
  } catch {
    return []; // WSL is not installed or nothing is running
  }
}

export async function findEnvironments() {
  const running = new Set(await distros("--running"));
  const all = [windowsEnvironment(), ...(await distros()).map(wslEnvironment)];
  return Promise.all(all.map(async (env) => {
    // Checking a stopped distribution would start it, so that waits for a button press.
    const stopped = env.id !== "windows" && !running.has(env.id.slice(4));
    let state = "stopped";
    if (!stopped) {
      try {
        state = !(await env.exists()) ? "missing" : (await isConnected(env)) ? "connected" : "available";
      } catch { state = "available"; }
    }
    return { env, state };
  }));
}
