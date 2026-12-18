const ANY_TAB = "Without a chosen tab, it goes to the tab that is in front. The prompt there must be empty.";
interface Settings { [name: string]: string | undefined }
interface Source { id: string; label: string; state: "connected" | "available" | "stopped" | "missing" }
interface Fields {
  tabs: string[];
  commands: { name: string; description: string }[];
  shortcuts: { name: string; label: string; keys: string }[];
}
interface AppMessage {
  event: string;
  payload: { settings?: Settings; sources?: Source[]; error?: string } & Partial<Fields>;
}

const HINTS: Record<string, string> = {
  usage: "", session: "", weekly: "",
  terminal: "Automatic keys show the open tabs in order. Choose a name to pin this key to one tab. To see what Claude Code is doing in every tab, press Connect on a usage key and open each tab once.",
  command: `Runs the command in a tab with Claude Code. ${ANY_TAB}`,
  prompt: `Sends one line of up to 300 characters. ${ANY_TAB}`,
  shortcut: "Presses the shortcut in a tab with Claude Code. Without a chosen tab, it goes to the tab that is in front.",
  dictate: "Hold the key and speak, then let go. It holds the space bar in a tab with Claude Code, so turn on dictation there once with /voice hold. The text stays in the prompt for you to check and send. Without a chosen tab, it goes to the tab that is in front.",
  call: "Starts a call, and hangs up when the tab has one. Without a chosen tab, it follows the tab that is in front. A call that you start or end in the terminal is noticed at the next press.",
  hangup: "Hangs up the call in the tab in front, or the latest call when that tab has none.",
  mute: "Every tab has its own microphone. The key shows and changes the call in the tab in front, or the latest call when that tab has none. Changes made in the terminal are not shown here.",
};
const STATES = { connected: "Disconnect", available: "Connect", stopped: "Connect" };
const $ = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} is missing`);
  return element;
};

// Called by the Stream Deck app.
function connectElgatoStreamDeckSocket(port: string, uuid: string, registerEvent: string, _info: string, actionInfo: string) {
  const { action, payload } = JSON.parse(actionInfo) as { action: string; payload: { settings: Settings } };
  const kind = action.split(".").pop() ?? "";
  const isUsage = ["usage", "session", "weekly"].includes(kind);
  let settings = payload.settings;
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  const send = (event: string, payload: object) => socket.send(JSON.stringify({ event, action, context: uuid, payload }));

  // Settings are saved as soon as a field changes.
  const addField = <T extends HTMLInputElement | HTMLSelectElement>(setting: string, label: string, element: T): T => {
    const caption = document.createElement("label");
    caption.htmlFor = element.id = setting;
    caption.textContent = label;
    element.onchange = () => {
      settings = { ...settings, [setting]: element.value };
      send("setSettings", settings);
      refreshCustom();
    };
    $("fields").append(caption, element);
    return element;
  };
  const addSelect = (setting: string, label: string, options: [value: string, text: string][]) => {
    const select = addField(setting, label, document.createElement("select"));
    select.append(...options.map(([value, text]) => new Option(text, value)));
    select.value = settings[setting] ?? options[0]?.[0] ?? "";
  };
  const addInput = (setting: string, label: string, maxLength: number, placeholder: string) => {
    const input = addField(setting, label, document.createElement("input"));
    Object.assign(input, { value: settings[setting] ?? "", maxLength, placeholder });
  };
  const refreshCustom = () => {
    const command = document.querySelector<HTMLSelectElement>("#command");
    for (const element of document.querySelectorAll<HTMLElement>('#custom, label[for="custom"]')) {
      element.hidden = command?.value !== "custom";
    }
  };
  const showFields = ({ tabs, commands, shortcuts }: Fields) => {
    $("fields").replaceChildren();
    if (kind === "command") {
      addSelect("command", "Command", [...commands.map(({ name, description }): [string, string] => [name, `/${name}: ${description}`]), ["custom", "Other command…"]]);
      addInput("custom", "Other command", 299, "/my-skill with arguments");
      refreshCustom();
    }
    if (kind === "prompt") {
      addInput("label", "Key label", 40, "Run tests");
      addInput("text", "Prompt", 300, "Run the tests and fix what fails");
    }
    if (kind === "shortcut") addSelect("shortcut", "Shortcut", shortcuts.map(({ name, label, keys }): [string, string] => [name, `${label} (${keys})`]));
    const names = new Set(tabs);
    if (settings.tab) names.add(settings.tab);
    addSelect("tab", "Terminal tab", [["", kind === "terminal" ? "Automatic" : "Tab in front"], ...[...names].map((name): [string, string] => [name, name])]);
  };
  const showSources = (sources: Source[], error?: string) => {
    $("sources").replaceChildren(...sources.map(({ id, label, state }) => {
      const row = document.createElement("div");
      row.className = "source";
      const name = document.createElement("span");
      name.textContent = label + (state === "connected" ? " (connected)" : state === "stopped" ? " (not running)" : "");
      row.append(name);
      if (state === "missing") row.append("Claude Code not found");
      else {
        const button = document.createElement("button");
        button.textContent = STATES[state];
        button.onclick = () => {
          for (const other of document.querySelectorAll("button")) other.disabled = true;
          button.textContent = "Working…";
          send("sendToPlugin", { command: state === "connected" ? "disconnect" : "connect", id });
        };
        row.append(button);
      }
      return row;
    }));
    $("error").hidden = !error;
    $("error").textContent = error ?? "";
  };

  $("hint").textContent = HINTS[kind] ?? "";
  $("usage").hidden = !isUsage;
  if (kind === "usage") addSelect("view", "View", [["both", "Both limits"], ["session", "5-hour limit"], ["weekly", "Weekly limit"]]);

  socket.onopen = () => socket.send(JSON.stringify({ event: registerEvent, uuid }));
  socket.onmessage = (message) => {
    const { event, payload } = JSON.parse(String(message.data)) as AppMessage;
    if (event === "didReceiveSettings") settings = payload.settings ?? {};
    if (event !== "sendToPropertyInspector") return;
    const { tabs, commands = [], shortcuts = [] } = payload;
    if (tabs) showFields({ tabs, commands, shortcuts });
    if (payload.sources) showSources(payload.sources, payload.error);
  };
}
