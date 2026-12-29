// The state store as its callers see it: every type and interface of
// docs/spec/state-store.md, sections 3, 6 and 13, and the errors the store
// throws. There is no behaviour in this file. The store itself is built in
// the files beside it (`site-store.ts` exports `openSiteStore` and
// `openSiteReader`), and every other module imports the store's types from
// here.
//
// Section numbers in the comments are those of state-store.md.
//
// All operations are synchronous except those that read, write or delete a
// file, which return promises. One process writes, so two calls made without
// an `await` between them see the same database.

import type { Source } from "../types.ts";

export { KIND_NEEDED, KIND_PAGE, KIND_SITEMAP } from "../types.ts";
export type { Source };

// --- Types (section 3) ------------------------------------------------------

export type UrlId = number;
export type HostId = number;
export type RunNo = number;
/** Milliseconds since 1970-01-01 UTC. */
export type Millis = number;
/** 64 lower-case hex characters. */
export type Sha256 = string;
/** JSON text. */
export type Json = string;

export type UrlState = "new" | "saved" | "done" | "redirected" | "alias" | "failed_retry" | "failed_final" | "blocked" | "skipped";
export type Due = "waiting" | "fetching" | null;

/** One row of `urls`, as plain data. Field names are the column names in camelCase. Section 4 says what each holds. */
export interface UrlRow {
  id: UrlId;
  /** The normalised URL. */
  url: string;
  hostId: HostId;
  /** Bits: `KIND_PAGE`, `KIND_NEEDED`, `KIND_SITEMAP`. 0 while no discovery of the URL is allowed. */
  kinds: number;
  state: UrlState;
  due: Due;
  redo: boolean;
  depth: number | null;
  chain: number | null;
  hops: number | null;
  viaId: UrlId | null;
  source: Source | null;
  /** The decision code. */
  reason: string | null;
  detail: Json | null;
  /** The number of the first matching rule, 0 for none. Null until the rules were run for this URL. */
  rule: number | null;
  /** The request code of the last fetch job. */
  outcome: string | null;
  status: number | null;
  attempts: number;
  /** Bits for robots marks seen on the page: the `MARK_` constants of types.ts. */
  marks: number;
  targetId: UrlId | null;
  etag: string | null;
  lastModified: string | null;
  sitemapLastmod: string | null;
  sitemapTime: Millis | null;
  mediaType: string | null;
  charset: string | null;
  store: "mirror" | "raw" | null;
  hash: Sha256 | null;
  size: number | null;
  /** Relative to the output folder, with `/`. */
  path: string | null;
  linksKey: string | null;
  outHash: Sha256 | null;
  outSize: number | null;
  discoveredAt: Millis;
  fetchedAt: Millis | null;
  localizedAt: Millis | null;
  run: RunNo | null;
}

export interface HostRow {
  id: HostId;
  /** The bare host. */
  host: string;
  delayMs: number | null;
  notBefore: Millis | null;
  backoffs: number;
}

/** What the engine decided about one discovery. Codes and details belong to urls-and-rules.md. */
export type Decision =
  | { verdict: "fetch"; reason: string; detail?: Json }
  | { verdict: "blocked" | "skipped"; reason: string; detail?: Json; replaceReason?: boolean };

/** One finding of a URL in one place. */
export interface Discovery {
  /** Normalised. */
  url: string;
  /** The kinds this discovery gives the URL. */
  kinds: number;
  depth: number;
  chain: number;
  hops: number;
  /** Where it was found; null for a start URL. */
  via: UrlId | null;
  source: Source;
  decision: Decision;
  /** First matching rule, 0 for none; stored once. */
  rule?: number;
  sitemapLastmod?: { text: string; time: Millis | null };
}

export interface Discovered {
  /** As it is after the call. */
  row: UrlRow;
  created: boolean;
  /** This call put it in the queue. */
  queued: boolean;
  /** A counter got smaller or a kind was added. */
  changed: boolean;
}

/** The position and kinds a file had when the engine decided its links or its redirect target. */
export interface Basis {
  kinds: number;
  depth: number;
  chain: number;
  hops: number;
}

/** `code` is the kind code of localize.md, section 6. `flags` are the `FLAG_` bits of types.ts. */
export interface LinkInput {
  seq: number;
  code: number;
  flags: number;
  target: Discovery;
}

export interface DocLinks {
  linksKey: string;
  basis: Basis;
  links: LinkInput[];
}

/** What the server said, for an answer that is kept or read. */
export interface Answer {
  status: number;
  /** In the normal form of naming.md, section 4. */
  mediaType: string | null;
  charset: string | null;
  etag: string | null;
  lastModified: string | null;
  /** Requests made in this fetch job. */
  attempts: number;
  /** Robots marks seen on the page (section 4). */
  marks?: number;
}

export interface BodyWriter {
  write(chunk: Uint8Array): Promise<void>;
  /** Closes the part file; for a document, also publishes the blob. */
  end(): Promise<Body>;
  /** Deletes the part file. */
  abort(): Promise<void>;
}

/** A complete body under a temporary name. Opaque to the engine apart from these fields. */
export interface Body {
  sink: "mirror" | "raw";
  hash: Sha256;
  size: number;
}

// --- Opening and closing (sections 3 and 10) --------------------------------

export interface OpenSiteStoreOptions {
  /** The state folder, as an absolute path. */
  stateDir: string;
  /** The site's name. */
  site: string;
  /** The output folder of the site, as an absolute path. */
  mirrorDir: string;
  /** Slurpo's version, for the run record. */
  version: string;
  /** `--fresh`: delete `sites/<site>/` first, under the lock. */
  fresh?: boolean;
  /** How long to wait for the lock; default 0. */
  waitMs?: number;
  /** The clock, for tests. */
  now?: () => Millis;
}

export interface OpenSiteReaderOptions {
  stateDir: string;
  site: string;
}

/** `openSiteStore` of site-store.ts. Throws StoreBusyError, StoreVersionError, StoreCorruptError. */
export type OpenSiteStore = (o: OpenSiteStoreOptions) => SiteStore;

/** `openSiteReader` of site-store.ts. Null: the site has no database. */
export type OpenSiteReader = (o: OpenSiteReaderOptions) => SiteReader | null;

/** The base of every error the store throws. `code` is a stable identifier for events and tests. */
export class StoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Another process holds the writer lock. The command exits with 4. */
export class StoreBusyError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("store-busy", message, options);
  }
}

/** The database was written by a newer Slurpo (section 15). The command exits with 1. */
export class StoreVersionError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("store-version", message, options);
  }
}

/** SQLite reports damage, or the file is not a Slurpo database (sections 10 and 15). The message names `--fresh`. Exit code 1. */
export class StoreCorruptError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("store-corrupt", message, options);
  }
}

/** A call that the tables of section 5 do not allow. Always a bug in the caller. Exit code 1. */
export class StoreStateError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("store-state", message, options);
  }
}

/**
 * The WAL file stayed above its hard limit for ten minutes (section 14,
 * "Keeping the WAL small"). The engine's loop throws it; the message names the
 * size and says to close the program that holds `crawl.db` open. Exit code 1.
 */
export class StoreWalError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("wal-over-limit", message, options);
  }
}

/** A file could not be written, renamed or deleted. The run ends; nothing false has been recorded. Exit code 1. */
export class StoreFileError extends StoreError {
  constructor(message: string, options?: ErrorOptions) {
    super("write-failed", message, options);
  }
}

// --- The writer (section 3) -------------------------------------------------

export interface SiteStore extends SiteReader {
  // Runs (section 10)
  startRun(o: { command: "mirror" | "get" | "localize"; runId?: string }): RunStart;
  endRun(o: { outcome: "completed" | "stopped" | "failed"; crawlFinished: boolean }): void;
  /** Closes the database and releases the lock. */
  close(): void;

  // Finding and deciding URLs (section 5)
  /** Finds rows by normalised URL. Read only. */
  lookup(urls: string[]): (UrlRow | null)[];
  /** Records discoveries that are not links in a file. One transaction. */
  discover(items: Discovery[]): Discovered[];
  /** Applies a new verdict to a known URL: transitions 16 and 17. */
  redecide(id: UrlId, decision: Decision): void;
  /** Puts every `failed_retry` row that has a position back in the queue: transition 15. */
  requeueFailed(): number;
  /** Puts the never-answered `blocked` rows of one host that carry this reason back in the queue. With an `origin`, only the URLs that start with that origin and `/`. */
  requeueBlocked(host: HostId, origin: string | null, reason: string): number;
  /** Ends every waiting URL of a host, or of one origin of it: transition 14. */
  failWaiting(host: HostId, origin: string | null, outcome: string): number;
  /** Clears every position and undoes every decision that never led to a request: transition 18. */
  resetPositions(): void;
  /** The work list of URLs whose stored links must be decided again, by `id`. */
  nextRedo(after: UrlId, limit: number): UrlRow[];
  storedLinks(id: UrlId): StoredLink[];
  /** Merges the discoveries and clears `redo`, in one transaction. */
  redone(id: UrlId, again: Discovery[]): Discovered[];
  /** Clears the URL's `rule` and sets `redo` on every file that links to it and every URL that redirects to it. Returns how many. */
  decideAgain(id: UrlId): number;

  // The frontier (section 12)
  /** Hosts that have waiting URLs, with `id` greater than `after`, in `id` order. */
  nextHosts(after: HostId, limit: number): HostRow[];
  /** Takes the head of the queue among the ready hosts: transition 5. */
  claimNext(ready: HostId[]): UrlRow | null;
  /** Takes one waiting URL by id: transition 5. Null if it is not waiting. */
  claim(id: UrlId): UrlRow | null;
  /** Gives a fetching URL back to the queue: transition 6. */
  release(id: UrlId): void;
  hasWork(): boolean;

  // Outcomes of a fetch (section 9)
  /** Starts a part file for a URL that is `fetching`. */
  openBody(id: UrlId, sink: "mirror" | "raw"): BodyWriter;
  /** Runs `fn` in one transaction, with the path primitives of section 6, then carries out pending moves. */
  claimPaths<T>(fn: (claims: PathClaims) => T): T;
  save(id: UrlId, body: Body, answer: Answer, doc?: DocLinks): Promise<Discovered[]>;
  done(id: UrlId, answer: Answer, o: { outcome: string; hash?: Sha256; size?: number; doc?: DocLinks }): Promise<Ended & { discovered: Discovered[] }>;
  redirected(id: UrlId, answer: { status: number; attempts: number }, target: Discovery, basis: Basis): Promise<Ended & { target: Discovered }>;
  alias(id: UrlId, target: UrlId, reason: string, body?: Body): Promise<Ended>;
  failed(id: UrlId, f: { retry: boolean; outcome: string; status: number | null; attempts: number }, body?: Body): Promise<Ended>;
  blocked(id: UrlId, why: Late, body?: Body): Promise<Ended>;
  skipped(id: UrlId, why: Late, body?: Body): Promise<Ended>;
  /** Drops a complete body that no outcome call will take. */
  discard(body: Body): Promise<void>;

  // Hosts
  /** Finds or creates the row for a bare host. */
  host(bareHost: string): HostRow;
  getRobots(origin: string): RobotsRow | null;
  putRobots(origin: string, r: Omit<RobotsRow, "fetchedAt">): void;
  /** Phase 3. */
  setPace(host: HostId, p: { delayMs: number | null; notBefore: Millis | null; backoffs: number }): void;

  // Documents and localizing
  /** Replaces the link rows of a document that is already saved, in one transaction. */
  recordLinks(doc: UrlId, links: DocLinks): Discovered[];
  /** Documents that hold a copy and whose `links_key` is not the given one, by `id`. */
  documentsToExtract(linksKey: string, after: UrlId, limit: number): UrlRow[];
  /** Documents that hold a copy, by `id`, each with its own rival. */
  documents(after: UrlId, limit: number): Doc[];
  readRaw(hash: Sha256): Promise<Uint8Array>;
  /** The link rows of one document in `seq` order, each with its target followed to the end (section 7). */
  linksOf(doc: UrlId): ResolvedLink[];
  writeLocalized(doc: UrlId, bytes: Uint8Array): Promise<"written" | "unchanged">;
  removeLocalized(doc: UrlId): Promise<void>;

  // Housekeeping
  /** Carries out pending moves (section 6). Returns how many. */
  runMoves(): Promise<number>;
  verifyCopies(scope: "sample" | "all"): Promise<{ checked: number; missing: number }>;
  collectRaw(): Promise<{ removed: number; bytes: number }>;
  /** For tests: one line per broken invariant of section 4, and SQLite's `integrity_check`. */
  checkIntegrity(): string[];
  setMeta(key: string, value: string): void;
  /** Looks at the size of the WAL file, at most once a second, and checkpoints if it is over a limit (section 14). */
  walCheck(): { bytes: number; level: "ok" | "soft" | "hard" };
}

export interface RunStart {
  run: RunNo;
  /** The run that never ended, if the last one died. */
  died: { run: RunNo; command: string; startedAt: Millis; pid: number; hostname: string } | null;
  recovered: { fetchingReset: number; movesDone: number; partFilesRemoved: number; copiesMissing: number };
}

/** A block or skip that was decided late: before the request (`reason`) or from the answer (`outcome`). */
export type Late = { reason: string; detail?: Json } | { outcome: string; status: number | null; attempts: number };

/** What an outcome other than a save did to paths (section 6). */
export interface Ended {
  reclaim: UrlId[];
}

/** One row of `runs`. */
export interface RunRow {
  run: RunNo;
  command: string;
  runId: string | null;
  startedAt: Millis;
  endedAt: Millis | null;
  outcome: "completed" | "stopped" | "failed" | "died" | null;
  finished: boolean;
  pid: number;
  hostname: string;
  version: string;
}

export interface RobotsRow {
  status: number | null;
  body: Uint8Array | null;
  finalUrl: string | null;
  fetchedAt: Millis;
  etag: string | null;
  lastModified: string | null;
}

export interface StoredLink {
  seq: number;
  code: number;
  flags: number;
  to: UrlRow;
}

/** The holder of the path a URL wanted and lost, for the twin rule of naming.md, section 8. */
export interface Rival {
  id: UrlId;
  url: string;
  path: string;
  page: boolean;
  mediaType: string | null;
  hash: Sha256 | null;
}

export interface Target {
  id: UrlId;
  url: string;
  state: UrlState;
  /** Its assigned path. */
  path: string | null;
  /** True when the row has a path and a copy; for a twin the file is its rival's. */
  held: boolean;
  page: boolean;
  mediaType: string | null;
  hash: Sha256 | null;
  rival: Rival | null;
}

/** A document for the localize pass: its row, and its own rival, so the pass can tell that the document is a twin. */
export interface Doc {
  row: UrlRow;
  rival: Rival | null;
}

export interface ResolvedLink {
  seq: number;
  code: number;
  flags: number;
  to: UrlId;
  /** The row at the end of the redirects and aliases. Null when they loop or pass 10. */
  final: Target | null;
}

// --- Readers (sections 3 and 11) --------------------------------------------

/** Every list is paged: the caller passes the last `id` it saw and a `limit` of at most 1,000. */
export interface SiteReader {
  readonly schemaVersion: number;
  getMeta(key: string): string | null;
  /** `byState` and `copies` are kept numbers; `waiting` and `fetching` are counted in an index (section 11). */
  counts(): { byState: Record<UrlState, number>; waiting: number; fetching: number; copies: number };
  url(url: string): UrlRow | null;
  /** Finds rows by `id`, at most 1,000 at a time. */
  byId(ids: UrlId[]): (UrlRow | null)[];
  urls(q: { state?: UrlState; reason?: string; outcome?: string; after: UrlId; limit: number }): UrlRow[];
  /** The file index (section 13). */
  files(q: { after: UrlId; limit: number; mediaTypes?: string[] }): FileRow[];
  /** Newest first. */
  runs(limit: number): RunRow[];
  /** True while a writer holds the site's lock (section 11). */
  writerActive(): boolean;
  close(): void;
}

// --- Paths (section 6) ------------------------------------------------------

export interface PathHolder {
  id: UrlId;
  /** Naming derives the naming id and the rank from the URL. */
  url: string;
  path: string;
  /** `fold(path)`. */
  key: string;
  candidate: number;
  mediaType: string | null;
  page: boolean;
  fixed: boolean;
  wanted: string | null;
}

/** The path primitives that `claimPaths` hands to its function. Reads see the writes made earlier in the same call. */
export interface PathClaims {
  /** Who holds this folded path. */
  holder(key: string): PathHolder | null;
  /** The path this URL holds. */
  held(id: UrlId): PathHolder | null;
  /** Give the URL this path. The key must be free. If the URL held another path, it leaves it. */
  take(id: UrlId, c: { path: string; candidate: number; mediaType: string | null; page: boolean; wanted?: string }): void;
  /** The URL leaves its path and holds none. */
  vacate(id: UrlId): void;
  /** Provisional holders whose `wanted` is this key. They may claim again when the key comes free. */
  losers(key: string): PathHolder[];
  /** Two schemes: the path of `from` passes to `to`, and `from` becomes an alias of `to` (section 7). */
  handOver(from: UrlId, to: UrlId): void;
}

// --- The file index (section 13) --------------------------------------------

export interface FileRow {
  urlId: UrlId;
  url: string;
  kinds: number;
  mediaType: string | null;
  charset: string | null;
  /** Relative to the output folder, with `/`. */
  path: string;
  /** Of the file in the mirror. */
  hash: Sha256;
  size: number;
  /** `store = 2`. */
  document: boolean;
  /** Of the bytes the server sent. */
  sourceHash: Sha256;
  sourceSize: number;
  fetchedAt: Millis;
  localizedAt: Millis | null;
}
