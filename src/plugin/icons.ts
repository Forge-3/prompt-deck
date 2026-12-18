// Line icons on a 24x24 grid.
const CIRCLE = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z";
export const ICONS = {
  // Slash commands
  compact: "M12 2v7M8.500 6l3.500 3 3.500-3M12 22v-7M8.500 18l3.500-3 3.500 3M4 12h16",
  context: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  clear: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  resume: "M4 12a8 8 0 1 0 2.500-5.800M4 4v4.500h4.500M12 8v4.500l3 2",
  rewind: "M11 6l-8 6 8 6zM21 6l-8 6 8 6z",
  recap: "M5 6h14M5 12h14M5 18h8",
  branch: "M7 8v8M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 9c0 5-10 2-10 7",
  copy: "M9 9h11v11H9zM6 15H4V4h11v2",
  export: "M12 15V4M8 8l4-4 4 4M5 14v6h14v-6",
  diff: "M12 4v9M7.500 8.500h9M7.500 19h9",
  "code-review": "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15 15l6 6",
  "security-review": "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5",
  simplify: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
  verify: `${CIRCLE}M8 12l3 3 5-6`,
  plan: "M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M12 6h8M12 12h8M12 18h8",
  tasks: "M4 5h16v5H4zM4 14h16v5H4zM7.500 7.500h4M7.500 16.500h7",
  background: "M12 4l9 5-9 5-9-5zM3 14l9 5 9-5",
  model: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  effort: "M5 20v-5M12 20V11M19 20V4",
  fast: "M13 3L5 14h6l-1 7 8-11h-6z",
  usage: "M4 18a9 9 0 1 1 16 0M12 16l4-6",
  status: `${CIRCLE}M12 11v5M12 7.500v.01`,
  "remote-control": "M7 3h10v18H7zM11 18h2",
  custom: "M15.500 4l-7 16",
  // Shortcuts and prompts
  interrupt: `${CIRCLE}M9 9h6v6H9z`,
  mode: "M4 8h15l-4-4M20 16H5l4 4",
  todos: "M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M12 6h8M12 12h8M12 18h8",
  stash: "M12 3v10M8 9l4 4 4-4M4 14v6h16v-6",
  prompt: "M4 4h16v12h-9l-4 4v-4H4z",
  mic: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
  // Terminal states
  terminal: "M5 6l6 6-6 6M13 18h7",
  busy: "M12 3v4M12 17v4M3 12h4M17 12h4M5.600 5.600l2.900 2.900M15.500 15.500l2.900 2.900M5.600 18.400l2.900-2.900M15.500 8.500l2.900-2.900",
  waiting: "M12 3l10 18H2zM12 10v5M12 18v.01",
  idle: `${CIRCLE}M8 12l3 3 5-6`,
};
export type IconName = keyof typeof ICONS;
export const isIcon = (name: string): name is IconName => Object.hasOwn(ICONS, name);
