// Prompt Deck: a Stream Deck plugin without npm dependencies.
// The only network connection is the local WebSocket to the Stream Deck app.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { applyResult, voiceTarget } from "./calls.js";
import { COMMANDS, commandFor, SHORTCUTS } from "./commands.js";
import { gaugeKey, iconKey, messageKey, micKey, phoneKey, shortcutKey, terminalKey, usageKey } from "./render.js";
import { createSessions, tabStatus } from "./sessions.js";
import { connect, DATA, disconnect, findEnvironments, updateScript } from "./setup.js";
import { assignTabs, same } from "./slots.js";
import { createUsage } from "./usage.js";

const here = dirname(fileURLToPath(import.meta.url));
const UUID = "com.forge3.prompt-deck.";
const TABS_INTERVAL = 2_000;
const SOURCES_INTERVAL = 60_000;
const ERRORS = {
  "no-tab": ["Tab not", "found"],
  "no-focus": ["Could not", "focus tab"],
  "no-claude": ["No prompt", "in this tab"],
  "draft": ["Prompt is", "not empty"],
  "not-echoed": ["Check the", "prompt"],
  "blocked": ["Blocked by", "Windows"],
  "bad-text": ["Check key", "settings"],
  "not-set": ["Set up in", "key settings"],
  "no-call": ["Not on", "a call"],
  "call-failed": ["Call failed,", "see terminal"],
};

const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const keys = new Map(); // context -> { kind, settings, coordinates, device, image, errorUntil }
const log = (text) => send("logMessage", undefined, { message: text });

// --- Stream Deck -----------------------------------------------------------

const socket = new WebSocket(`ws://127.0.0.1:${arg("-port")}`);
socket.onopen = () => {
  socket.send(JSON.stringify({ event: arg("-registerEvent"), uuid: arg("-pluginUUID") }));
  send("getGlobalSettings", arg("-pluginUUID"));
};
socket.onclose = () => process.exit(0);
socket.onmessage = (message) => {
  const event = JSON.parse(message.data);
  Promise.resolve(handle(event)).catch((error) => log(`${event.event}: ${error.message}`));
};

function send(event, context, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ event, context, payload }));
}

async function handle({ event, action, context, device, payload }) {
  switch (event) {
    case "willAppear":
      keys.set(context, {
        kind: action.slice(UUID.length), settings: payload.settings, device,
        coordinates: payload.coordinates, image: null, errorUntil: 0,
      });
      draw();
      tick();
      break;
    case "willDisappear":
      keys.delete(context);
      break;
    case "didReceiveSettings":
      if (keys.has(context)) keys.get(context).settings = payload.settings;
      draw();
      break;
    case "didReceiveGlobalSettings":
      calls = new Map(payload.settings.calls ?? []);
      draw();
      break;
    case "keyDown":
      await press(context);
      break;
    case "propertyInspectorDidAppear":
      if (USAGE_KINDS.includes(action.slice(UUID.length))) {
        await sendSources(context);
      } else {
        await refreshTabs();
        send("sendToPropertyInspector", context, {
          tabs: [...new Set(tabs.map((tab) => tab.name))], commands: COMMANDS, shortcuts: SHORTCUTS,
        });
      }
      break;
    case "sendToPlugin":
      await changeSource(context, payload);
      break;
  }
}

// --- Terminal windows --------------------------------------------------------

let helper = null;
let requestId = 0;
const pending = new Map();

function startHelper() {
  const child = spawn("powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(here, "terminal.ps1")],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  createInterface({ input: child.stdout }).on("line", (line) => {
    let reply;
    try { reply = JSON.parse(line); } catch { return; }
    child.ready = true;
    pending.get(reply.rid)?.(reply);
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-500); });
  child.stdin.on("error", () => {});
  const stopped = () => {
    if (helper !== child) return;
    helper = null;
    if (stderr) log(`terminal.ps1: ${stderr}`);
    for (const resolve of [...pending.values()]) resolve({ error: "helper" });
  };
  child.on("error", stopped);
  child.on("exit", stopped);
  return child;
}

function ask(cmd, params = {}) {
  helper ??= startHelper();
  const child = helper;
  const rid = ++requestId;
  return new Promise((resolve) => {
    // A hung helper is killed; the next request starts a new one. The first reply may take
    // long, because Windows scans and compiles the helper before it runs.
    const timer = setTimeout(() => {
      finish({ error: "timeout" });
      child.kill();
    }, child.ready ? 15_000 : 60_000);
    const finish = (reply) => {
      clearTimeout(timer);
      pending.delete(rid);
      resolve(reply);
    };
    pending.set(rid, finish);
    child.stdin.write(JSON.stringify({ rid, cmd, ...params }) + "\n");
  });
}

let tabs = [];
const markers = new Map(); // tab id -> session marker last seen in that tab
const frontTab = () => tabs.filter((tab) => tab.selected).sort((a, b) => a.z - b.z)[0];
let tabsBusy = null;
function refreshTabs() {
  tabsBusy ??= ask("list").then((reply) => {
    if (!reply.tabs) return;
    tabs = reply.tabs;
    for (const tab of tabs) if (tab.marker) markers.set(tab.id, tab.marker);
  }).finally(() => { tabsBusy = null; });
  return tabsBusy;
}

let slots = new Map(); // key context -> tab
function updateSlots() {
  const terminals = [...keys].filter(([, key]) => key.kind === "terminal");
  // Stable order: by device, then left to right, top to bottom.
  const devices = [...new Set(terminals.map(([, key]) => key.device))].sort();
  const previous = new Map([...slots].map(([context, tab]) => [context, tab.id]));
  slots = assignTabs(terminals.map(([context, { settings, device, coordinates }]) => ({
    context, name: settings.tab,
    order: devices.indexOf(device) * 10_000 + (coordinates?.row ?? 99) * 100 + (coordinates?.column ?? 99),
  })), tabs, previous);
}

// --- Sessions --------------------------------------------------------------

const sessions = createSessions(() => draw());
let sourcesDue = 0;
async function followSources() {
  if (Date.now() < sourcesDue) return;
  sourcesDue = Date.now() + SOURCES_INTERVAL;
  const connected = (await findEnvironments()).filter(({ state }) => state === "connected").map(({ env }) => env);
  sessions.follow(connected.map((env) => env.id));
  sessions.poll();
  for (const env of connected) await updateScript(env);
}

// --- Usage -----------------------------------------------------------------

const usage = createUsage(DATA, () => draw());

async function sendSources(context, error) {
  const found = await findEnvironments();
  send("sendToPropertyInspector", context, {
    sources: found.map(({ env, state }) => ({ id: env.id, label: env.label, state })), error,
  });
}

let sourceBusy = false;
async function changeSource(context, { command, id }) {
  if (sourceBusy || !["connect", "disconnect"].includes(command)) return;
  sourceBusy = true;
  let problem;
  try {
    const source = (await findEnvironments()).find(({ env }) => env.id === id);
    if (source) await (command === "connect" ? connect : disconnect)(source.env);
  } catch (error) {
    problem = error.message;
  } finally {
    sourceBusy = false;
  }
  usage.reset();
  sourcesDue = 0;
  await sendSources(context, problem);
}

// --- Keys --------------------------------------------------------------

let calls = new Map(); // see calls.js; kept in the global plugin settings
function setCalls(next) {
  calls = next;
  send("setGlobalSettings", arg("-pluginUUID"), { calls: [...calls] });
}
const targetOf = (key) => voiceTarget(calls, tabs, frontTab(), key.settings.tab, same);

const USAGE_KINDS = ["usage", "session", "weekly"];
let typing = false;

async function press(context) {
  const key = keys.get(context);
  if (!key) return;
  if (USAGE_KINDS.includes(key.kind)) {
    usage.reset();
    send("showOk", context);
    return;
  }
  let reply;
  if (key.kind === "terminal") {
    const tab = slots.get(context);
    reply = tab ? await ask("focus", { id: tab.id }) : { error: "no-tab" };
  } else {
    if (typing) return;
    typing = true;
    try {
      reply = await type(key);
    } finally {
      typing = false;
    }
    if (!reply) return draw(); // waiting for the second press
    if (!reply.error) send("showOk", context);
  }
  if (reply.error) {
    log(`${key.kind}: ${reply.error}`);
    key.errorUntil = Date.now() + 2500;
    key.error = ERRORS[reply.error] ?? ["Helper", "error"];
    send("showAlert", context);
    draw();
    setTimeout(draw, 2600);
  }
  await refreshTabs();
  draw();
}

const CONFIRM_TIME = 3000;

async function type(key) {
  const name = key.settings.tab || undefined;
  if (key.kind === "command") {
    const command = commandFor(key.settings);
    if (!command) return { error: "not-set" };
    if (command.confirm && !(key.confirmUntil > Date.now())) {
      key.confirmUntil = Date.now() + CONFIRM_TIME;
      setTimeout(draw, CONFIRM_TIME + 100);
      return null;
    }
    key.confirmUntil = 0;
    return ask("type", { text: command.text, name });
  }
  if (key.kind === "prompt") {
    const text = key.settings.text?.trim();
    return text ? ask("type", { text, name }) : { error: "not-set" };
  }
  if (key.kind === "shortcut") return ask("shortcut", { shortcut: key.settings.shortcut ?? SHORTCUTS[0].name, name });
  return voice(key);
}

async function voice(key) {
  await refreshTabs();
  // A new call starts in the chosen tab or the one in front, the other keys go to an existing call.
  const tab = key.kind === "call" && !key.settings.tab ? frontTab() : targetOf(key);
  if (!tab) return { error: "no-tab" };
  const word = key.kind === "mute" && calls.get(tab.id)?.muted ? "unmute" : key.kind;
  const reply = await ask("type", { text: `/voice ${word}`, id: tab.id, wait: true });
  if (reply.error) return reply;
  const { calls: next, error } = applyResult(calls, tab.id, word, reply.result);
  if (error) log(`${word}: ${reply.result}`);
  setCalls(next);
  return error ? { error } : reply;
}

function draw() {
  updateSlots();
  const front = frontTab();
  const states = sessions.all();
  for (const [context, key] of keys) {
    let svg;
    if (key.errorUntil > Date.now()) svg = messageKey(key.error);
    else if (key.kind === "usage") svg = usageKey(usage.get(), key.settings.view);
    else if (key.kind === "terminal") {
      const tab = slots.get(context);
      svg = terminalKey(tab?.name ?? key.settings.tab, {
        missing: !tab, active: !!tab && tab.id === front?.id, ...(tab && tabStatus(tab, markers.get(tab.id), states)),
      });
    } else if (key.kind === "session" || key.kind === "weekly") svg = gaugeKey(usage.get(), key.kind);
    else if (key.kind === "call" || key.kind === "hangup") {
      const tab = key.kind === "hangup" ? targetOf(key) : null;
      svg = phoneKey(key.kind, key.settings.tab || (calls.has(tab?.id) ? tab.name : ""));
    }
    else if (key.kind === "mute") {
      const tab = targetOf(key);
      svg = micKey(calls.get(tab?.id), tab?.name);
    }
    else if (key.kind === "shortcut") svg = shortcutKey(SHORTCUTS.find(({ name }) => name === key.settings.shortcut) ?? SHORTCUTS[0]);
    else if (key.confirmUntil > Date.now()) svg = messageKey(["Press", "again"]);
    else if (key.kind === "command") {
      svg = iconKey(key.settings.command ?? COMMANDS[0].name, commandFor(key.settings)?.label);
    }
    else svg = iconKey("prompt", key.settings.label?.trim() || key.settings.text?.trim());
    if (svg === key.image) continue;
    key.image = svg;
    send("setImage", context, { image: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, target: 0 });
  }
}

function tick() {
  const kinds = new Set([...keys.values()].map((key) => key.kind));
  if (USAGE_KINDS.some((kind) => kinds.has(kind))) usage.read();
  if (kinds.has("terminal")) {
    sessions.poll();
    followSources().catch((error) => log(`sessions: ${error.message}`));
  }
  if (["terminal", "mute", "hangup"].some((kind) => kinds.has(kind))) refreshTabs().then(draw);
  else draw();
}
setInterval(tick, TABS_INTERVAL);
refreshTabs(); // start the helper now, so that the first key press does not wait for it
