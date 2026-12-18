// Shapes shared by the modules.
export interface Settings {
  tab?: string;
  view?: "both" | "session" | "weekly";
  command?: string;
  custom?: string;
  label?: string;
  text?: string;
  shortcut?: string;
}

// A tab as the terminal helper reports it. The last three are known only for the open tab of a window.
export interface Tab {
  id: string;
  name: string;
  selected: boolean;
  z: number;
  marker?: string | null;
  claude?: boolean | null;
  busy?: boolean | null;
}

export type Status = "busy" | "waiting" | "idle";
export interface TabStatus { status: Status; waitingFor?: string | undefined }

export interface Call { muted: boolean; at: number }
export type Calls = ReadonlyMap<string, Call>;

export interface Limit { percent: number; resetsAt: number }
export interface Usage { session?: Limit; weekly?: Limit }

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
