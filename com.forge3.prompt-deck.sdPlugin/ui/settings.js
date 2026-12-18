const ANY_TAB = "Without a chosen tab, it goes to the tab that is in front. The prompt there must be empty.";
const HINTS = {
  usage: "", session: "", weekly: "",
  terminal: "Automatic keys show the open tabs in order. Choose a name to pin this key to one tab. To see what Claude Code is doing in every tab, press Connect on a usage key and open each tab once.",
  command: `Runs the command in a tab with Claude Code. ${ANY_TAB}`,
  prompt: `Sends one line of up to 300 characters. ${ANY_TAB}`,
  shortcut: "Presses the shortcut in a tab with Claude Code. Without a chosen tab, it goes to the tab that is in front.",
  call: "Types /voice call. Without a chosen tab, the call starts in the tab that is in front.",
  hangup: "Hangs up the call in the tab in front, or the latest call when that tab has none.",
  mute: "Every tab has its own microphone. The key shows and changes the call in the tab in front, or the latest call when that tab has none. Changes made in the terminal are not shown here.",
};
const STATES = { connected: "Disconnect", available: "Connect", stopped: "Connect" };
const $ = (id) => document.getElementById(id);

// Called by the Stream Deck app.
function connectElgatoStreamDeckSocket(port, uuid, registerEvent, info, actionInfo) {
  const { action, payload } = JSON.parse(actionInfo);
  const kind = action.split(".").pop();
  const isUsage = ["usage", "session", "weekly"].includes(kind);
  let settings = payload.settings;
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  const send = (event, payload) => socket.send(JSON.stringify({ event, action, context: uuid, payload }));

  // Settings are saved as soon as a field changes.
  const addField = (setting, label, element) => {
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
  const addSelect = (setting, label, options) => {
    const select = addField(setting, label, document.createElement("select"));
    select.append(...options.map(([value, text]) => new Option(text, value)));
    select.value = settings[setting] ?? options[0][0];
  };
  const addInput = (setting, label, maxLength, placeholder) => {
    const input = addField(setting, label, document.createElement("input"));
    Object.assign(input, { value: settings[setting] ?? "", maxLength, placeholder });
  };
  const refreshCustom = () => {
    if (!$("custom")) return;
    const hidden = $("command").value !== "custom";
    $("custom").hidden = hidden;
    document.querySelector('label[for="custom"]').hidden = hidden;
  };
  const showFields = ({ tabs, commands, shortcuts }) => {
    $("fields").replaceChildren();
    if (kind === "command") {
      addSelect("command", "Command", [...commands.map(({ name, description }) => [name, `/${name}: ${description}`]), ["custom", "Other command…"]]);
      addInput("custom", "Other command", 299, "/my-skill with arguments");
      refreshCustom();
    }
    if (kind === "prompt") {
      addInput("label", "Key label", 40, "Run tests");
      addInput("text", "Prompt", 300, "Run the tests and fix what fails");
    }
    if (kind === "shortcut") addSelect("shortcut", "Shortcut", shortcuts.map(({ name, label, keys }) => [name, `${label} (${keys})`]));
    const names = new Set(tabs);
    if (settings.tab) names.add(settings.tab);
    addSelect("tab", "Terminal tab", [["", kind === "terminal" ? "Automatic" : "Tab in front"], ...[...names].map((name) => [name, name])]);
  };
  const showSources = (sources, error) => {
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
          document.querySelectorAll("button").forEach((other) => { other.disabled = true; });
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

  $("hint").textContent = HINTS[kind];
  $("usage").hidden = !isUsage;
  if (kind === "usage") addSelect("view", "View", [["both", "Both limits"], ["session", "5-hour limit"], ["weekly", "Weekly limit"]]);

  socket.onopen = () => socket.send(JSON.stringify({ event: registerEvent, uuid }));
  socket.onmessage = (message) => {
    const { event, payload } = JSON.parse(message.data);
    if (event === "didReceiveSettings") settings = payload.settings;
    if (event !== "sendToPropertyInspector") return;
    if (payload.tabs) showFields(payload);
    if (payload.sources) showSources(payload.sources, payload.error);
  };
}
