// Prompt Deck: a Stream Deck plugin without npm dependencies.
// The only network connection is the local WebSocket to the Stream Deck app.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { COMMANDS, commandFor, SHORTCUTS } from "./commands.js";
import { gaugeKey, messageKey, micKey, phoneKey, shortcutKey, terminalKey, textKey, usageKey } from "./render.js";
import { connect, DATA, disconnect, findEnvironments } from "./setup.js";
import { assignTabs } from "./slots.js";
import { createUsage } from "./usage.js";

const here = dirname(fileURLToPath(import.meta.url));
const UUID = "com.forge3.prompt-deck.";
const TABS_INTERVAL = 2_000;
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
      call = { tab: payload.settings.callTab ?? null, muted: payload.settings.muted === true };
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
let tabsBusy = null;
function refreshTabs() {
  tabsBusy ??= ask("list").then((reply) => {
    if (reply.tabs) tabs = reply.tabs;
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
  await sendSources(context, problem);
}

// --- Keys --------------------------------------------------------------

// The tab with the call and the microphone state, kept in the global plugin settings.
let call = { tab: null, muted: false };
function setCall(tab, muted) {
  call = { tab, muted };
  send("setGlobalSettings", arg("-pluginUUID"), { callTab: tab, muted });
}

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
  return voice(key.kind, name);
}

async function voice(kind, name) {
  if (kind === "call") {
    const reply = await ask("type", { text: "/voice call", name, wait: true });
    if (reply.error) return reply;
    if (reply.result && !/started a call|already on a call/i.test(reply.result)) {
      log(`call: ${reply.result}`);
      return { error: "call-failed" };
    }
    setCall(reply.id, false);
    return reply;
  }
  // Hanging up and muting go to the tab with the call, not to the one currently open.
  await refreshTabs();
  const known = tabs.some((tab) => tab.id === call.tab);
  const muted = known && call.muted;
  const hangup = kind === "hangup";
  const word = hangup ? "hangup" : muted ? "unmute" : "mute";
  const reply = await ask("type", { text: `/voice ${word}`, id: known ? call.tab : undefined, name, wait: true });
  if (reply.error) return reply;
  if (/not on a call/i.test(reply.result ?? "")) {
    setCall(null, false);
    return { error: "no-call" };
  }
  setCall(hangup ? null : reply.id, !hangup && !muted);
  return reply;
}

function draw() {
  updateSlots();
  const front = tabs.filter((tab) => tab.selected).sort((a, b) => a.z - b.z)[0];
  for (const [context, key] of keys) {
    let svg;
    if (key.errorUntil > Date.now()) svg = messageKey(key.error);
    else if (key.kind === "usage") svg = usageKey(usage.get(), key.settings.view);
    else if (key.kind === "terminal") {
      const tab = slots.get(context);
      svg = terminalKey(tab?.name ?? key.settings.tab, { missing: !tab, active: !!tab && tab.id === front?.id });
    } else if (key.kind === "session" || key.kind === "weekly") svg = gaugeKey(usage.get(), key.kind);
    else if (key.kind === "call" || key.kind === "hangup") svg = phoneKey(key.kind, key.settings.tab);
    else if (key.kind === "mute") svg = micKey(call.muted);
    else if (key.kind === "shortcut") svg = shortcutKey(SHORTCUTS.find(({ name }) => name === key.settings.shortcut) ?? SHORTCUTS[0]);
    else if (key.confirmUntil > Date.now()) svg = messageKey(["Press", "again"]);
    else if (key.kind === "command") svg = textKey("/", commandFor(key.settings)?.label);
    else svg = textKey(">", key.settings.label?.trim() || key.settings.text?.trim());
    if (svg === key.image) continue;
    key.image = svg;
    send("setImage", context, { image: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, target: 0 });
  }
}

function tick() {
  const kinds = new Set([...keys.values()].map((key) => key.kind));
  if (USAGE_KINDS.some((kind) => kinds.has(kind))) usage.read();
  if (kinds.has("terminal")) refreshTabs().then(draw);
  else draw();
}
setInterval(tick, TABS_INTERVAL);
refreshTabs(); // start the helper now, so that the first key press does not wait for it
