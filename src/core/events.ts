// The core never prints, prompts or exits. Everything it has to say is one of
// the events below, handed to an EventSink. The CLI turns events into text or
// JSON lines; the desktop app and plug-ins will read the same events.
//
// Rules for events:
// - Plain JSON data only, so an event survives JSON.stringify and JSON.parse.
// - Field names use snake_case, like the project file.
// - Paths inside events use `/` on every system.
// - An event never carries a resolved secret.

/** A place in a project file. Lines and columns count from 1. */
export interface Place {
  /** The key path as written, for example `sites.docs.rules[0].exclude.regex`. */
  path: string;
  /** The file, relative to the project folder. */
  file: string;
  line: number;
  column: number;
}

/** Which project the command works on. Sent once, before anything about its files. */
export interface ProjectEvent {
  type: "project";
  /** The project folder, as an absolute path with `/`. Places in later events are relative to it. */
  dir: string;
  /** The project's main file, relative to `dir`. */
  file: string;
}

/** Something wrong with the project file or with how the command was used. */
export interface ProblemEvent {
  type: "problem";
  severity: "error" | "warning";
  /** A stable identifier, for example `unknown-key` or `invalid-value`. */
  code: string;
  message: string;
  /** Where in the project file, when the problem has a place. */
  place?: Place;
}

/** A key that is valid in the format but whose feature is not built yet. */
export interface NoticeEvent {
  type: "notice";
  code: "not-available-yet";
  /** The key as the specification names it, for example `sites.<name>.render`. */
  key: string;
  /** Set when only this value of the key is not available yet. */
  value?: string;
  /** The build phase that will make it work. */
  phase: number;
  /** What the key belongs to, for example "browser rendering". */
  feature: string;
  /** Every place the key is used. */
  places: Place[];
}

/** A line for a person. `detail` lines are shown only with --verbose. */
export interface MessageEvent {
  type: "message";
  level: "info" | "detail";
  text: string;
}

/** The project, as written or with every layer merged. */
export interface ConfigEvent {
  type: "config";
  resolved: boolean;
  config: unknown;
  /** The files as written. Present only when `resolved` is false. */
  sources?: { file: string; text: string }[];
}

/** The JSON Schema of the project file. */
export interface SchemaEvent {
  type: "schema";
  schema: unknown;
}

/** One line of `slurpo doctor`. */
export interface CheckEvent {
  type: "check";
  name: string;
  status: "ok" | "warning" | "failed";
  detail: string;
}

/** A file the command wrote, or found already in place. */
export interface FileEvent {
  type: "file";
  action: "created" | "updated" | "unchanged";
  path: string;
}

/** The last event of every command. */
export interface ResultEvent {
  type: "result";
  command: string;
  ok: boolean;
  exit_code: number;
  /** One line that says how it ended. */
  summary?: string;
}

export type SlurpoEvent =
  | ProjectEvent
  | ProblemEvent
  | NoticeEvent
  | MessageEvent
  | ConfigEvent
  | SchemaEvent
  | CheckEvent
  | FileEvent
  | ResultEvent;

export type EventSink = (event: SlurpoEvent) => void;

/** What a core operation needs from the outside world. Nothing is read from `process` directly. */
export interface Context {
  emit: EventSink;
  /** The folder the command was started in, as an absolute path. */
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
}
