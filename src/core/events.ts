// The core never prints, prompts or exits. Everything it has to say is one of
// the events below, handed to an EventSink. The CLI turns events into text or
// JSON lines; the desktop app and plug-ins will read the same events.
//
// Rules for events:
// - Plain JSON data only, so an event survives JSON.stringify and JSON.parse.
// - Field names use snake_case, like the project file.
// - Paths inside events use `/` on every system.
// - An event never carries a resolved secret.
//
// Phase 1 defined the events of the project file and of the first commands.
// Phase 2 adds the events of a crawl: docs/spec/engine.md, sections 4.4 and 4.5.

import type { DecisionCode, JsonValue, Kind, RequestCode, Source } from "./types.ts";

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

/** The commands that run on a site and have a row in the store's `runs` table. */
export type RunCommand = "mirror" | "get" | "localize";

/** Sent once, when a run starts. */
export interface CrawlEvent {
  type: "crawl";
  /** The site's name. */
  site: string;
  command: RunCommand;
  /** The run number in the site's database. */
  run: number;
  /** The start URLs, normalised. */
  start_urls: string[];
  /** The mirror folder, as an absolute path with `/`. */
  mirror_dir: string;
  /** True when the database had rows before this run. */
  resumed: boolean;
}

/**
 * What was decided about a URL (urls-and-rules.md, section 7, "The record").
 * Sent when the URL's row is created and when its result changes, not for a
 * repeat of the same result. In `--dry-run`, once per distinct discovery.
 */
export interface DecisionEvent {
  type: "decision";
  /** The normalised URL. */
  url: string;
  /** The kind of the discovery. `sitemap` for a sitemap file, which no place in a page can give. */
  kind: Kind | "sitemap";
  allowed: boolean;
  code: DecisionCode;
  /** The detail kept with the code, for example `{"rule":1,"text":"exclude regex /logout\\b"}`. Null when the code has none. */
  detail: JsonValue;
  depth: number;
  source: Source;
  /** The URL of the file the discovery was in. Null for a start URL. */
  found_on: string | null;
}

/** Sent when a fetch job ends. */
export interface FetchEvent {
  type: "fetch";
  url: string;
  code: RequestCode;
  /** The last HTTP status. Null when there was no answer. */
  status: number | null;
  /** In the usual spelling of naming.md, section 4. Null when the answer had none or there was no answer. */
  media_type: string | null;
  /** Decoded bytes received for this URL in this job. */
  bytes: number;
  /** The path in the mirror, relative to the mirror folder, with `/`. Only when the URL was saved. */
  path?: string;
  /** Requests made in this job, counting the first. */
  attempts: number;
  /** From the moment the URL was taken to its recorded outcome. */
  ms: number;
}

/** Sent when a host is made to wait longer than its gap. */
export interface WaitEvent {
  type: "wait";
  /** The bare host. */
  host: string;
  ms: number;
  cause: "retry-after" | "retry" | "crawl-delay";
}

/** Sent when a host or origin is closed for the rest of the run (urls-and-rules.md, section 11). */
export interface HostEvent {
  type: "host";
  /** The bare host. */
  host: string;
  /** Set when only one origin of the host is closed. */
  origin?: string;
  /** For example `robots-unreachable`. */
  reason: string;
  /** True when the host is an anchor host, so its URLs stay in the queue. */
  anchor: boolean;
}

/** The codes of `note`, with their severity. docs/spec/engine.md, section 4.5. */
export const NOTE_SEVERITY = {
  "run-died": "notice",
  "files-missing": "notice",
  "naming-changed": "notice",
  "robots-ignored": "notice",
  "prefix-never-matches": "warning",
  "slow-rule": "warning",
  "directory-is-parent": "notice",
  "start-moved": "notice",
  "long-crawl-delay": "notice",
  "no-sitemap": "warning",
  "sitemap-failed": "warning",
  "sitemap-truncated": "warning",
  "sitemap-other-host": "warning",
  "sitemap-is-saved-file": "warning",
  "cookies-file-line": "warning",
  "scheme-content-differs": "warning",
  "rejected-link": "notice",
  "localize-serialised": "notice",
  "localize-failed": "warning",
  "not-localized": "notice",
} as const satisfies Record<string, "warning" | "notice">;

export type NoteCode = keyof typeof NOTE_SEVERITY;

/** A warning or notice that one of the specifications names. */
export interface NoteEvent {
  type: "note";
  /** As `NOTE_SEVERITY` gives it for the code. */
  severity: "warning" | "notice";
  code: NoteCode;
  message: string;
  /** The URL the note is about, where it has one. */
  url?: string;
  /** The bare host the note is about, where it has one. */
  host?: string;
  /** The number of the rule, from 1, where the note is about a rule. */
  rule?: number;
  /** The number the message gives, where the note counts something: files missing, links rejected, URLs fetched again. */
  count?: number;
}

/** Sent at most once a second, and only when a number changed. */
export interface ProgressEvent {
  type: "progress";
  site: string;
  stage: "crawl" | "localize";
  /** URLs that got a copy in this run. */
  saved: number;
  waiting: number;
  in_flight: number;
  /** URLs that failed in this run. */
  failed: number;
  /** Decoded bytes received in this run. */
  bytes: number;
  /** In the localize pass: documents worked on so far. */
  done?: number;
  /** In the localize pass: documents in all. */
  total?: number;
}

/**
 * Sent when the engine stops taking URLs because the WAL file is over its hard
 * limit, when it goes on, and when it gives up (state-store.md, section 14).
 */
export interface StoreEvent {
  type: "store";
  site: string;
  action: "waiting" | "resumed" | "gave-up";
  cause: "wal-over-limit";
  wal_bytes: number;
  limit_bytes: number;
  /** 0 with `waiting`. */
  waited_ms: number;
}

/** The end-of-run summary. docs/spec/engine.md, section 4.4. */
export interface SummaryEvent {
  type: "summary";
  site: string;
  command: RunCommand;
  run: number;
  /** How the run ended. `localized` is the end of `slurpo localize`. */
  ended: "finished" | "stopped-short" | "stopped" | "login" | "no-start" | "localized";
  /** Of this run. */
  seconds: number;
  requests: number;
  /** Decoded bytes received in this run. */
  bytes: number;
  /** URLs that got a copy in this run. */
  saved: number;
  /** The whole database. */
  totals: {
    copies: number;
    waiting: number;
    redirected: number;
    failed_retry: number;
    failed_final: number;
    blocked: number;
    skipped: number;
  };
  /** Decision codes of this run's new blocks and skips. */
  blocked_by: Record<string, number>;
  /** Request codes of this run's failures. */
  failed_by: Record<string, number>;
  /** Links that did not normalise, per code (urls-and-rules.md, section 7). */
  rejected: Record<string, number>;
  /** URLs blocked with `rule-timeout` (urls-and-rules.md, section 12). */
  rule_timeouts: number;
  hosts_closed: { host: string; reason: string; anchor: boolean }[];
  resumed: { died: boolean; refetched: number; files_missing: number };
  /** Null when the localize pass did not run. */
  localized: { written: number; unchanged: number; removed: number; serialised: number; failed: number } | null;
  /** The mirror folder, as an absolute path with `/`. */
  mirror_dir: string;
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
  | ResultEvent
  | CrawlEvent
  | DecisionEvent
  | FetchEvent
  | WaitEvent
  | HostEvent
  | NoteEvent
  | ProgressEvent
  | StoreEvent
  | SummaryEvent;

export type EventSink = (event: SlurpoEvent) => void;

/** What a core operation needs from the outside world. Nothing is read from `process` directly. */
export interface Context {
  emit: EventSink;
  /** The folder the command was started in, as an absolute path. */
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
}
