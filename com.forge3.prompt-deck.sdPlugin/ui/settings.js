const HINTS = {
  usage: "", session: "", weekly: "",
  terminal: "Automatic keys show the open tabs in order. Choose a name to pin this key to one tab.",
  call: "Types /voice call. Without a chosen tab, the call starts in the tab that is in front.",
  hangup: "Hangs up in the tab where the call was started with this plugin.",
  mute: "Mutes the tab where the call was started with this plugin. Changes made in the terminal are not shown here.",
};
const STATES = { connected: "Disconnect", available: "Connect", stopped: "Connect" };
const $ = (id) => document.getElementById(id);

// Called by the Stream Deck app.
function connectElgatoStreamDeckSocket(port, uuid, registerEvent, info, actionInfo) {
  const { action, payload } = JSON.parse(actionInfo);
  const kind = action.split(".").pop();
  const isUsage = ["usage", "session", "weekly"].includes(kind);
  const setting = kind === "usage" ? "view" : "tab";
  let settings = payload.settings;
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  const send = (event, payload) => socket.send(JSON.stringify({ event, action, context: uuid, payload }));

  const fill = (options) => {
    $("field").replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    $("field").value = settings[setting] ?? options[0][0];
  };
  const fillTabs = (names) => {
    const all = new Set(names);
    if (settings.tab) all.add(settings.tab);
    fill([["", kind === "terminal" ? "Automatic" : "Default tab"], ...[...all].map((name) => [name, name])]);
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
  $("choice").hidden = kind === "session" || kind === "weekly";
  $("label").textContent = kind === "usage" ? "View" : "Terminal tab";
  if (kind === "usage") fill([["both", "Both limits"], ["session", "5-hour limit"], ["weekly", "Weekly limit"]]);
  else fillTabs([]);

  socket.onopen = () => socket.send(JSON.stringify({ event: registerEvent, uuid }));
  socket.onmessage = (message) => {
    const { event, payload } = JSON.parse(message.data);
    if (event === "didReceiveSettings") settings = payload.settings;
    if (event !== "sendToPropertyInspector") return;
    if (payload.tabs) fillTabs(payload.tabs);
    if (payload.sources) showSources(payload.sources, payload.error);
  };
  $("field").onchange = () => {
    settings = { ...settings, [setting]: $("field").value };
    send("setSettings", settings);
  };
}
