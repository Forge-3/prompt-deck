// Prompt Deck: a Stream Deck plugin without runtime dependencies.
// The only network connection is the local WebSocket to the Stream Deck app.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { applyResult, voiceTarget, voiceWord } from "./calls.ts";
import { COMMANDS, commandFor, DEFAULT_COMMAND, SHORTCUTS, shortcutFor } from "./commands.ts";
import { dictateKey, iconKey, messageKey, micKey, phoneKey, shortcutKey, terminalKey, usageKey } from "./render.ts";
import { createSessions, tabStatus } from "./sessions.ts";
import { connect, DATA, disconnect, findEnvironments, updateScript } from "./setup.ts";
import { assignTabs, same } from "./slots.ts";
import { type Call, type Calls, messageOf, type Settings, type Tab } from "./types.ts";
import { createUsage } from "./usage.ts";

const here = dirname(fileURLToPath(import.meta.url));
// Child processes inherit this folder. Inside the plugin folder they would block an update of the plugin.
process.chdir(homedir());
const UUID = "com.forge3.prompt-deck.";
const TABS_INTERVAL = 2_000;
const SOURCES_INTERVAL = 60_000;

type Kind = "usage" | "session" | "weekly" | "terminal" | "command" | "prompt" | "shortcut" | "dictate" | "call" | "hangup" | "mute";
interface Coordinates { row: number; column: number }
interface Key {
  kind: Kind; settings: Settings; device: string; coordinates: Coordinates | undefined;
  image: string | null; error: readonly string[]; errorUntil: number; confirmUntil: number;
}
interface KeyEvent { action: string; context: string; device: string; payload: { settings: Settings; coordinates?: Coordinates } }
type DeckEvent =
  | ({ event: "willAppear" | "willDisappear" | "didReceiveSettings" | "keyDown" | "keyUp" } & KeyEvent)
  | { event: "didReceiveGlobalSettings"; payload: { settings: { calls?: [string, Call][] } } }
  | { event: "propertyInspectorDidAppear"; action: string; context: string }
  | { event: "sendToPlugin"; context: string; payload: { command?: string; id?: string } };

// Answer of terminal.ps1.
interface Reply {
  rid?: number; error?: string; id?: string; result?: string | null;
  tabs?: Tab[]; holding?: boolean; listening?: boolean;
}

const ERRORS: Record<string, readonly string[]> = {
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
  "no-voice": ["Run", "/voice hold"],
};

const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1] ?? "";
const kindOf = (action: string) => action.slice(UUID.length) as Kind;
const keys = new Map<string, Key>(); // by context
const log = (text: string) => send("logMessage", undefined, { message: text });

// --- Stream Deck -----------------------------------------------------------

const socket = new WebSocket(`ws://127.0.0.1:${arg("-port")}`);
socket.onopen = () => {
  socket.send(JSON.stringify({ event: arg("-registerEvent"), uuid: arg("-pluginUUID") }));
  send("getGlobalSettings", arg("-pluginUUID"));
};
socket.onclose = () => process.exit(0);
socket.onmessage = (message) => {
  const event = JSON.parse(String(message.data)) as DeckEvent;
  handle(event).catch((error: unknown) => log(`${event.event}: ${messageOf(error)}`));
};

function send(event: string, context?: string, payload?: object) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ event, context, payload }));
}

async function handle(event: DeckEvent): Promise<void> {
  switch (event.event) {
    case "willAppear": {
      const { action, context, device, payload } = event;
      keys.set(context, {
        kind: kindOf(action), settings: payload.settings, device,
        coordinates: payload.coordinates, image: null, error: [], errorUntil: 0, confirmUntil: 0,
      });
      draw();
      tick();
      break;
    }
    case "willDisappear":
      keys.delete(event.context);
      await stopDictation(event.context);
      break;
    case "didReceiveSettings": {
      const key = keys.get(event.context);
      if (key) key.settings = event.payload.settings;
      draw();
      break;
    }
    case "didReceiveGlobalSettings":
      calls = new Map(event.payload.settings.calls ?? []);
      draw();
      break;
    case "keyDown":
      await press(event.context);
      break;
    case "keyUp":
      await stopDictation(event.context);
      break;
    case "propertyInspectorDidAppear":
      if (USAGE_KINDS.has(kindOf(event.action))) {
        await sendSources(event.context);
      } else {
        await refreshTabs();
        send("sendToPropertyInspector", event.context, {
          tabs: [...new Set(tabs.map((tab) => tab.name))], commands: COMMANDS, shortcuts: SHORTCUTS,
        });
      }
      break;
    case "sendToPlugin":
      await changeSource(event.context, event.payload);
      break;
  }
}

// --- Terminal windows --------------------------------------------------------

interface Helper { child: ChildProcessWithoutNullStreams; ready: boolean }
let helper: Helper | null = null;
let requestId = 0;
const pending = new Map<number, (reply: Reply) => void>();

function startHelper(): Helper {
  const child = spawn("powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(here, "terminal.ps1")],
    { windowsHide: true });
  const started: Helper = { child, ready: false };
  createInterface({ input: child.stdout }).on("line", (line) => {
    let reply: Reply;
    try { reply = JSON.parse(line) as Reply; } catch { return; }
    started.ready = true;
    if (reply.rid !== undefined) pending.get(reply.rid)?.(reply);
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk).slice(-500); });
  child.stdin.on("error", () => {});
  const stopped = () => {
    if (helper !== started) return;
    helper = null;
    if (stderr) log(`terminal.ps1: ${stderr}`);
    for (const resolve of [...pending.values()]) resolve({ error: "helper" });
  };
  child.on("error", stopped);
  child.on("exit", stopped);
  return started;
}

function ask(cmd: string, params: object = {}): Promise<Reply> {
  const { child, ready } = helper ??= startHelper();
  const rid = ++requestId;
  return new Promise((resolve) => {
    // A hung helper is killed; the next request starts a new one. The first reply may take
    // long, because Windows scans and compiles the helper before it runs.
    const timer = setTimeout(() => {
      finish({ error: "timeout" });
      child.kill();
    }, ready ? 15_000 : 60_000);
    const finish = (reply: Reply) => {
      clearTimeout(timer);
      pending.delete(rid);
      resolve(reply);
    };
    pending.set(rid, finish);
    child.stdin.write(JSON.stringify({ rid, cmd, ...params }) + "\n");
  });
}

let tabs: Tab[] = [];
const markers = new Map<string, string>(); // tab id -> session marker last seen in that tab
const frontTab = () => tabs.filter((tab) => tab.selected).sort((a, b) => a.z - b.z)[0];
let tabsBusy: Promise<void> | null = null;
function refreshTabs(): Promise<void> {
  tabsBusy ??= ask("list").then((reply) => {
    if (!reply.tabs) return;
    tabs = reply.tabs;
    for (const tab of tabs) if (tab.marker) markers.set(tab.id, tab.marker);
    // The key was let go because another window came to the front, or the tab changed.
    if (dictation?.id && (!reply.holding || frontTab()?.id !== dictation.id)) void stopDictation();
  }).finally(() => { tabsBusy = null; });
  return tabsBusy;
}

let slots = new Map<string, Tab>(); // key context -> tab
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

async function sendSources(context: string, error?: string) {
  const found = await findEnvironments();
  send("sendToPropertyInspector", context, {
    sources: found.map(({ env, state }) => ({ id: env.id, label: env.label, state })), error,
  });
}

let sourceBusy = false;
async function changeSource(context: string, { command, id }: { command?: string; id?: string }) {
  if (sourceBusy || (command !== "connect" && command !== "disconnect")) return;
  sourceBusy = true;
  let problem: string | undefined;
  try {
    const source = (await findEnvironments()).find(({ env }) => env.id === id);
    if (source) await (command === "connect" ? connect : disconnect)(source.env);
  } catch (error) {
    problem = messageOf(error);
  } finally {
    sourceBusy = false;
  }
  usage.reset();
  sourcesDue = 0;
  await sendSources(context, problem);
}

// --- Keys --------------------------------------------------------------

let calls: Calls = new Map(); // see calls.js; kept in the global plugin settings
function setCalls(next: Calls) {
  calls = next;
  send("setGlobalSettings", arg("-pluginUUID"), { calls: [...calls] });
}
// The call key belongs to the tab in front, so that every tab can have its own call.
// The other voice keys fall back to the latest call.
const targetOf = (key: Key) =>
  key.kind === "call" && !key.settings.tab ? frontTab() : voiceTarget(calls, tabs, frontTab(), key.settings.tab, same);

const USAGE_KINDS: ReadonlySet<Kind> = new Set<Kind>(["usage", "session", "weekly"]);
let typing = false;

function fail(context: string, key: Key, error: string) {
  log(`${key.kind}: ${error}`);
  key.errorUntil = Date.now() + 2500;
  key.error = ERRORS[error] ?? ["Helper", "error"];
  send("showAlert", context);
  draw();
  setTimeout(draw, 2600);
}

async function press(context: string) {
  const key = keys.get(context);
  if (!key) return;
  if (USAGE_KINDS.has(key.kind)) {
    usage.reset();
    send("showOk", context);
    return;
  }
  if (key.kind === "dictate") return startDictation(context, key);
  let reply: Reply | null;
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
  if (reply.error) fail(context, key, reply.error);
  await refreshTabs();
  draw();
}

const CONFIRM_TIME = 3000;

// Returns null when a second press is needed first.
async function type(key: Key): Promise<Reply | null> {
  const name = key.settings.tab || undefined;
  if (key.kind === "command") {
    const command = commandFor(key.settings);
    if (!command) return { error: "not-set" };
    if (command.confirm && key.confirmUntil <= Date.now()) {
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
  if (key.kind === "shortcut") return ask("shortcut", { shortcut: shortcutFor(key.settings).name, name });
  const { kind } = key;
  if (kind === "call" || kind === "hangup" || kind === "mute") return voice({ ...key, kind });
  return { error: "not-set" };
}

async function voice(key: Key & { kind: "call" | "hangup" | "mute" }): Promise<Reply> {
  await refreshTabs();
  const tab = targetOf(key);
  if (!tab) return { error: "no-tab" };
  const word = voiceWord(key.kind, calls.get(tab.id));
  const reply = await ask("type", { text: `/voice ${word}`, id: tab.id, wait: true });
  if (reply.error) return reply;
  const { calls: next, error } = applyResult(calls, tab.id, word, reply.result);
  if (error) log(`${word}: ${reply.result}`);
  setCalls(next);
  return error ? { error } : reply;
}

// The space bar is held in the terminal for as long as the key is. The helper handles requests in
// order, so a release sent while the hold is still starting arrives after it.
let dictation: { context: string; id?: string; tab?: string; listening: boolean; stopping: boolean } | null = null;

async function startDictation(context: string, key: Key) {
  if (typing) return;
  typing = true;
  const current: NonNullable<typeof dictation> = { context, listening: false, stopping: false };
  dictation = current;
  draw();
  const reply = await ask("hold", key.settings.tab ? { name: key.settings.tab } : {});
  if (reply.error || !reply.id) {
    dictation = null;
    typing = false;
    fail(context, key, reply.error ?? "helper");
    return;
  }
  current.id = reply.id;
  current.listening = reply.listening === true;
  await refreshTabs();
  const tab = tabs.find(({ id }) => id === reply.id);
  if (tab) current.tab = tab.name;
  draw();
}

// Without a context it stops any dictation.
async function stopDictation(context?: string) {
  const current = dictation;
  if (!current || current.stopping || (context && context !== current.context)) return;
  current.stopping = true;
  await ask("release");
  if (dictation !== current) return; // it had not started
  dictation = null;
  typing = false;
  const key = keys.get(current.context);
  if (key && !current.listening) fail(current.context, key, "no-voice");
  draw();
}

function draw() {
  updateSlots();
  const front = frontTab();
  const states = sessions.all();
  for (const [context, key] of keys) {
    let svg: string;
    if (key.errorUntil > Date.now()) svg = messageKey(key.error);
    else if (key.kind === "usage") svg = usageKey(usage.get(), key.settings.view);
    else if (key.kind === "terminal") {
      const tab = slots.get(context);
      svg = terminalKey(tab?.name ?? key.settings.tab, {
        missing: !tab, active: !!tab && tab.id === front?.id, ...(tab ? tabStatus(tab, markers.get(tab.id), states) : null),
      });
    } else if (key.kind === "session" || key.kind === "weekly") svg = usageKey(usage.get(), key.kind);
    else if (key.kind === "dictate") {
      const active = dictation?.context === context ? dictation : null;
      svg = dictateKey(active?.listening ? "listening" : active ? "starting" : "ready", active?.tab ?? key.settings.tab);
    } else if (key.kind === "call" || key.kind === "hangup") {
      const tab = targetOf(key);
      svg = phoneKey(key.kind === "hangup" || (tab && calls.has(tab.id)) ? "hangup" : "call", key.settings.tab || (tab && calls.has(tab.id) ? tab.name : ""));
    } else if (key.kind === "mute") {
      const tab = targetOf(key);
      svg = micKey(tab && calls.get(tab.id), tab?.name);
    } else if (key.kind === "shortcut") svg = shortcutKey(shortcutFor(key.settings));
    else if (key.confirmUntil > Date.now()) svg = messageKey(["Press", "again"]);
    else if (key.kind === "command") {
      svg = iconKey(key.settings.command ?? DEFAULT_COMMAND, commandFor(key.settings)?.label);
    } else svg = iconKey("prompt", key.settings.label?.trim() || key.settings.text?.trim());
    if (svg === key.image) continue;
    key.image = svg;
    send("setImage", context, { image: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, target: 0 });
  }
}

function tick() {
  const kinds = new Set([...keys.values()].map((key) => key.kind));
  if ([...USAGE_KINDS].some((kind) => kinds.has(kind))) usage.read();
  if (kinds.has("terminal")) {
    sessions.poll();
    followSources().catch((error: unknown) => log(`sessions: ${messageOf(error)}`));
  }
  if (dictation || (["terminal", "call", "mute", "hangup"] as const).some((kind) => kinds.has(kind))) refreshTabs().then(draw);
  else draw();
}
setInterval(tick, TABS_INTERVAL);
refreshTabs(); // start the helper now, so that the first key press does not wait for it
