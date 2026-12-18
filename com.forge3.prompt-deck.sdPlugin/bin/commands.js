// Choices offered by the Slash Command and Shortcut keys. The settings page gets them from here.
// "confirm" commands need a second press, because they end the current conversation.
export const COMMANDS = [
  ["compact", "Compact", "summarize the conversation to free context"],
  ["context", "Context", "show what fills the context window"],
  ["clear", "Clear", "start a new conversation (press twice)", "confirm"],
  ["resume", "Resume", "pick an earlier conversation"],
  ["rewind", "Rewind", "go back to an earlier point"],
  ["recap", "Recap", "one-line summary of the session"],
  ["branch", "Branch", "try another direction, keep this one"],
  ["copy", "Copy", "copy the last answer"],
  ["export", "Export", "save the conversation as text"],
  ["diff", "Diff", "review changes in the working tree"],
  ["code-review", "Code review", "look for bugs in the changes"],
  ["security-review", "Security review", "look for vulnerabilities in the changes"],
  ["simplify", "Simplify", "clean up the changed code"],
  ["verify", "Verify", "run the app and check the change"],
  ["plan", "Plan", "plan before working"],
  ["tasks", "Tasks", "show background work"],
  ["background", "Background", "continue the session in the background"],
  ["model", "Model", "choose the model"],
  ["effort", "Effort", "choose the effort level"],
  ["fast", "Fast mode", "toggle fast mode"],
  ["usage", "Usage", "show cost and plan limits"],
  ["status", "Status", "show version, model and account"],
  ["remote-control", "Remote Control", "continue from claude.ai"],
].map(([name, label, description, confirm]) => ({ name, label, description, confirm: !!confirm }));

// The key combinations themselves are defined in terminal.ps1.
export const SHORTCUTS = [
  { name: "interrupt", label: "Interrupt", keys: "Esc" },
  { name: "mode", label: "Switch mode", keys: "Shift+Tab" },
  { name: "todos", label: "Task list", keys: "Ctrl+T" },
  { name: "background", label: "To background", keys: "Ctrl+B" },
  { name: "stash", label: "Stash prompt", keys: "Ctrl+S" },
  { name: "model", label: "Switch model", keys: "Alt+P" },
];

// What a key types, or null while it is not set up.
export function commandFor(settings) {
  const name = settings.command ?? COMMANDS[0].name;
  if (name !== "custom") {
    const known = COMMANDS.find((command) => command.name === name);
    return known ? { text: `/${name}`, label: known.label, confirm: known.confirm } : null;
  }
  const text = settings.custom?.trim();
  return text ? { text: text.startsWith("/") ? text : `/${text}`, label: text.replace(/^\//, ""), confirm: /^\/?(clear|new|reset)\b/.test(text) } : null;
}
