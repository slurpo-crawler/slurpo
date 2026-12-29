# State store, version 1

This is the specification of what Slurpo remembers about one site between runs: the SQLite database `crawl.db`, the store of original HTML and CSS, and the order in which files and database rows are written. "How a mirror is built" and "Where things are kept" in section 3 of `docs/plan.md` are the outline; where this document differs from the plan, see "Departures from the plan" at the end.

Everything here is built in phase 2 unless a later phase is named. The code will live in `src/core/store/`. Schema version 1 is the schema of section 4. `docs/spec/engine.md` has the module map and the crawl loop, with the store call and the transaction of every step.

Experiment E5 (`docs/experiments/e5.md`) measured this design on 29 December 2026, on 500,000 URLs and 5 million links. Its verdicts are applied throughout, and section 14 lists them in one table, with the marks the built store must meet and what E5 did not measure. Three things were added after E5 and are measured only by small checks: the index behind the file index (section 13), the kept counts (section 11) and the rule that keeps the WAL small (section 14).

## Contents

1. The idea
2. Where things are kept
3. The module boundary
4. Tables
5. URL states
6. Paths
7. Redirects and aliases
8. The raw store
9. What is written when
10. Starting and ending a run
11. One writer, many readers
12. Memory and the frontier
13. The file index
14. Database settings, transactions and checkpoints
15. Schema version and migration
16. What later phases add

Then: departures from the plan, what was settled with the sibling specifications, decisions made here, what this specification assumes about the others, and open questions.

## 1. The idea

Three rules shape everything else.

- **A row describes what is on disk, never what is about to be.** Bytes are first made complete under a temporary name, then renamed into place, and only then does a transaction say that the URL holds them. A `kill -9` at any moment leaves rows that are true, plus at most a few files that no row mentions yet.
- **What Slurpo holds and what it still has to do are separate facts.** `state` says what the last answer for a URL was. `due` says whether a fetch is waiting or in flight. The columns that describe the copy (hash, size, path and so on) change only when a new copy is in place. Phase 3 can therefore check a saved page again without the page leaving the file index for a moment.
- **The database is the queue.** The frontier keeps no list of URLs in memory. It asks the database for the next URL, one row at a time.

| Word | Meaning |
|---|---|
| Copy | The bytes Slurpo holds for a URL: a file in the mirror, or a blob in the raw store. |
| Document | An answer that Slurpo parses and rewrites: HTML and CSS. Its original bytes go into the raw store, and the localizer writes the mirror file from them. |
| Direct file | Any other saved answer (image, font, script, PDF). Its bytes go straight into the mirror. |
| Blob | One file in the raw store, named by the SHA-256 of its content. |
| Part file | A file that is still being written, under a temporary name. |
| Holder | The URL row that a path belongs to (section 6). |
| Position | The three counters `depth`, `chain` and `hops` of `urls-and-rules.md`, section 3. The number of a link inside its document is its `seq`, never its position. |
| Open host | A host in the frontier's set (section 12). It is not the opposite of a closed host: `urls-and-rules.md`, section 11, closes a host for the rest of a run after repeated failures. |
| Anchor host | The bare host of an anchor (`urls-and-rules.md`, section 1). |
| Run | One execution of `slurpo mirror`, `slurpo get` or `slurpo localize` on the site. Each has a row in `runs`. |
| Engine | The rest of `src/core/`: frontier, fetcher, extractors, localizer. |

## 2. Where things are kept

```
<state folder>/                          .slurpo/ unless moved
  locks/site.<site>.lock                 the writer lock (section 11)
  sites/<site>/
    crawl.db                             the database
    crawl.db-wal, crawl.db-shm           SQLite's own files, present while the database is in use
    raw/ab/cdef…                         original HTML and CSS (section 8)
    raw/tmp/<n>.part                     documents being received
<output folder>/                         the mirror of the site
  <host folder>/…                        files named by docs/spec/naming.md
  _slurpo/_tmp/<n>.part                  files being written; the folder is removed when a run ends
```

- `<n>` is a counter that starts at 1 in each run. Part files never survive the start of the next run, so the names cannot clash.
- `naming.md` keeps `_slurpo` free: no URL gets a path under it. The part files are in the output folder, not in the state folder, because a rename is only atomic inside one file system, and `output` and `state_dir` can be on different volumes.
- **The state folder must be on a local disk.** SQLite's WAL mode does not work on a network share. For the same reason a state folder must not be written inside a container and read from the host at the same time.
- To copy or cache a site's state, copy the whole `sites/<site>/` folder while no run is writing. `crawl.db` without its `-wal` file can be missing the latest work.

## 3. The module boundary

**No other module runs SQL, opens `crawl.db`, or creates, renames or deletes a file under `sites/<site>/` or in the mirror.** The engine hands bytes to the store and asks it questions. This is what makes the write order of section 9 a property of one module, and what makes the swap in decision D5 local.

| File in `src/core/store/` | Holds |
|---|---|
| `db.ts` | The only import of `node:sqlite`. A small adapter: open, `exec`, prepared statements with `run`, `get` and `all`, and `transaction(fn)`. Swapping to `better-sqlite3` changes this file only. |
| `schema.ts` | The SQL of section 4 and the migrations of section 15. |
| `site-store.ts` | The operations below. |
| `files.ts` | Part files, the raw store, and putting a file in place (section 9). |
| `lock.ts` | The writer lock (section 11). |

The store imports three pure functions and nothing else from the engine: `fold` and the check that a path is well formed (`isWellFormedPath`) from `src/core/naming/fold.ts`, and the bare host of a URL (`bareHostOf`) from `src/core/urls/normalise.ts`. Like every module it may also use the shared types and constants of `src/core/types.ts`.

Every type and interface of this section, of section 6 and of section 13 is in `src/core/store/api.ts`, which holds no behaviour. Other modules import the store's types from that file. `Source` and the three `KIND_` constants are defined once in `src/core/types.ts`, and `api.ts` hands them on.

All operations are synchronous except those that read, write or delete a file, which return promises. `node:sqlite` is synchronous, and one process writes, so two calls made without an `await` between them see the same database.

### Types

```ts
type UrlId = number;
type HostId = number;
type RunNo = number;
type Millis = number;                 // milliseconds since 1970-01-01 UTC
type Sha256 = string;                 // 64 lower-case hex characters
type Json = string;                   // JSON text

/** Bits. A URL can be allowed as a page, as a needed file, or as both. */
const KIND_PAGE = 1, KIND_NEEDED = 2, KIND_SITEMAP = 4;

type UrlState =
  | "new" | "saved" | "done" | "redirected" | "alias"
  | "failed_retry" | "failed_final" | "blocked" | "skipped";
type Due = "waiting" | "fetching" | null;

/** One row of `urls`, as plain data. Field names are the column names in camelCase. */
interface UrlRow {
  id: UrlId; url: string; hostId: HostId; kinds: number;
  state: UrlState; due: Due; redo: boolean;
  depth: number | null; chain: number | null; hops: number | null;
  viaId: UrlId | null; source: Source | null;
  reason: string | null; detail: Json | null; rule: number | null;
  outcome: string | null; status: number | null; attempts: number; marks: number;
  targetId: UrlId | null;
  etag: string | null; lastModified: string | null;
  sitemapLastmod: string | null; sitemapTime: Millis | null;
  mediaType: string | null; charset: string | null;
  store: "mirror" | "raw" | null; hash: Sha256 | null; size: number | null; path: string | null;
  linksKey: string | null; outHash: Sha256 | null; outSize: number | null;
  discoveredAt: Millis; fetchedAt: Millis | null; localizedAt: Millis | null; run: RunNo | null;
}
type Source = "start" | "link" | "redirect" | "refresh" | "sitemap";

interface HostRow { id: HostId; host: string; delayMs: number | null; notBefore: Millis | null; backoffs: number }

/** What the engine decided about one discovery. Codes and details belong to urls-and-rules.md. */
type Decision =
  | { verdict: "fetch"; reason: string; detail?: Json }
  | { verdict: "blocked" | "skipped"; reason: string; detail?: Json; replaceReason?: boolean };

/** One finding of a URL in one place. */
interface Discovery {
  url: string;                        // normalised
  kinds: number;                      // the kinds this discovery gives the URL
  depth: number; chain: number; hops: number;
  via: UrlId | null;                  // where it was found; null for a start URL
  source: Source;
  decision: Decision;
  rule?: number;                      // first matching rule, 0 for none; stored once
  sitemapLastmod?: { text: string; time: Millis | null };
}
interface Discovered {
  row: UrlRow;                        // as it is after the call
  created: boolean;
  queued: boolean;                    // this call put it in the queue
  changed: boolean;                   // a counter got smaller or a kind was added
}

/** The position and kinds a file had when the engine decided its links or its redirect target. */
interface Basis { kinds: number; depth: number; chain: number; hops: number }

/** `code` is the kind code of localize.md, section 6. */
interface LinkInput { seq: number; code: number; flags: number; target: Discovery }
interface DocLinks { linksKey: string; basis: Basis; links: LinkInput[] }

/** What the server said, for an answer that is kept or read. */
interface Answer {
  status: number;
  mediaType: string | null;           // in the normal form of naming.md, section 4
  charset: string | null;
  etag: string | null; lastModified: string | null;
  attempts: number;                   // requests made in this fetch job
  marks?: number;                     // robots marks seen on the page (section 4)
}

interface BodyWriter {
  write(chunk: Uint8Array): Promise<void>;
  end(): Promise<Body>;               // closes the part file; for a document, also publishes the blob
  abort(): Promise<void>;             // deletes the part file
}
/** A complete body under a temporary name. Opaque to the engine apart from these fields. */
interface Body { sink: "mirror" | "raw"; hash: Sha256; size: number }
```

### Opening and closing

```ts
function openSiteStore(o: {
  stateDir: string; site: string;     // absolute folder, site name
  mirrorDir: string;                  // absolute output folder of the site
  version: string;                    // Slurpo's version, for the run record
  fresh?: boolean;                    // --fresh: delete sites/<site>/ first, under the lock
  waitMs?: number;                    // how long to wait for the lock; default 0
  now?: () => Millis;                 // clock, for tests
}): SiteStore;                        // throws StoreBusyError, StoreVersionError, StoreCorruptError

function openSiteReader(o: { stateDir: string; site: string }): SiteReader | null;   // null: no database
```

Both functions are in `site-store.ts`. Their options and signatures are also types in `api.ts` (`OpenSiteStoreOptions`, `OpenSiteReaderOptions`, `OpenSiteStore`, `OpenSiteReader`), so that code and tests can be written against them before the store exists.

The errors are classes in `api.ts`. Each extends `StoreError`, which adds a `code` to `Error`: `store-busy`, `store-version`, `store-corrupt`, `store-state`, `wal-over-limit` and `write-failed`, in the order of the table. A caller tells them apart with `instanceof`.

| Error | When | Exit code the command should use |
|---|---|---|
| `StoreBusyError` | Another process holds the writer lock. | 4 |
| `StoreVersionError` | The database was written by a newer Slurpo (section 15). | 1 |
| `StoreCorruptError` | SQLite reports damage (section 10). The message names `--fresh`. | 1 |
| `StoreStateError` | A call that the tables of section 5 do not allow. Always a bug in the caller. | 1 |
| `StoreWalError` | The WAL file stayed above its hard limit for ten minutes, because another program holds a read transaction on `crawl.db` (section 14, "Keeping the WAL small"). The message names the size and says to close that program. The run ends in order; rows are true and the next run continues. | 1 |
| `StoreFileError` | A file could not be written, renamed or deleted: the disk is full, a permission is missing, or a folder stands where a file should go (code `write-failed`). The run ends; nothing false has been recorded. | 1 |

### The writer

```ts
interface SiteStore extends SiteReader {
  // Runs (section 10)
  startRun(o: { command: "mirror" | "get" | "localize"; runId?: string }): RunStart;
  endRun(o: { outcome: "completed" | "stopped" | "failed"; crawlFinished: boolean }): void;
  close(): void;

  // Finding and deciding URLs (section 5)
  lookup(urls: string[]): (UrlRow | null)[];
  discover(items: Discovery[]): Discovered[];
  redecide(id: UrlId, decision: Decision): void;
  requeueFailed(): number;
  requeueBlocked(host: HostId, origin: string | null, reason: string): number;
  failWaiting(host: HostId, origin: string | null, outcome: string): number;
  resetPositions(): void;
  nextRedo(after: UrlId, limit: number): UrlRow[];
  storedLinks(id: UrlId): StoredLink[];
  redone(id: UrlId, again: Discovery[]): Discovered[];
  decideAgain(id: UrlId): number;

  // The frontier (section 12)
  nextHosts(after: HostId, limit: number): HostRow[];
  claimNext(ready: HostId[]): UrlRow | null;
  claim(id: UrlId): UrlRow | null;
  release(id: UrlId): void;
  hasWork(): boolean;

  // Outcomes of a fetch (section 9)
  openBody(id: UrlId, sink: "mirror" | "raw"): BodyWriter;
  claimPaths<T>(fn: (claims: PathClaims) => T): T;
  save(id: UrlId, body: Body, answer: Answer, doc?: DocLinks): Promise<Discovered[]>;
  done(id: UrlId, answer: Answer, o: { outcome: string; hash?: Sha256; size?: number; doc?: DocLinks }): Promise<Ended & { discovered: Discovered[] }>;
  redirected(id: UrlId, answer: { status: number; attempts: number }, target: Discovery, basis: Basis): Promise<Ended & { target: Discovered }>;
  alias(id: UrlId, target: UrlId, reason: string, body?: Body): Promise<Ended>;
  failed(id: UrlId, f: { retry: boolean; outcome: string; status: number | null; attempts: number }, body?: Body): Promise<Ended>;
  blocked(id: UrlId, why: Late, body?: Body): Promise<Ended>;
  skipped(id: UrlId, why: Late, body?: Body): Promise<Ended>;
  discard(body: Body): Promise<void>;

  // Hosts
  host(bareHost: string): HostRow;
  getRobots(origin: string): RobotsRow | null;
  putRobots(origin: string, r: Omit<RobotsRow, "fetchedAt">): void;
  setPace(host: HostId, p: { delayMs: number | null; notBefore: Millis | null; backoffs: number }): void;   // phase 3

  // Documents and localizing
  recordLinks(doc: UrlId, links: DocLinks): Discovered[];
  documentsToExtract(linksKey: string, after: UrlId, limit: number): UrlRow[];
  documents(after: UrlId, limit: number): Doc[];
  readRaw(hash: Sha256): Promise<Uint8Array>;
  linksOf(doc: UrlId): ResolvedLink[];
  writeLocalized(doc: UrlId, bytes: Uint8Array): Promise<"written" | "unchanged">;
  removeLocalized(doc: UrlId): Promise<void>;

  // Housekeeping
  runMoves(): Promise<number>;
  verifyCopies(scope: "sample" | "all"): Promise<{ checked: number; missing: number }>;
  collectRaw(): Promise<{ removed: number; bytes: number }>;
  checkIntegrity(): string[];
  setMeta(key: string, value: string): void;
  walCheck(): { bytes: number; level: "ok" | "soft" | "hard" };
}

interface RunStart {
  run: RunNo;
  /** The run that never ended, if the last one died. */
  died: { run: RunNo; command: string; startedAt: Millis; pid: number; hostname: string } | null;
  recovered: { fetchingReset: number; movesDone: number; partFilesRemoved: number; copiesMissing: number };
}

/** A block or skip that was decided late: before the request (`reason`) or from the answer (`outcome`). */
type Late =
  | { reason: string; detail?: Json }
  | { outcome: string; status: number | null; attempts: number };

/** What an outcome other than a save did to paths (section 6). */
interface Ended { reclaim: UrlId[] }

/** One row of `runs`. */
interface RunRow {
  run: RunNo; command: string; runId: string | null;
  startedAt: Millis; endedAt: Millis | null;
  outcome: "completed" | "stopped" | "failed" | "died" | null; finished: boolean;
  pid: number; hostname: string; version: string;
}

interface RobotsRow {
  status: number | null; body: Uint8Array | null; finalUrl: string | null;
  fetchedAt: Millis; etag: string | null; lastModified: string | null;
}

interface StoredLink { seq: number; code: number; flags: number; to: UrlRow }

/** The holder of the path a URL wanted and lost, for the twin rule of naming.md, section 8. */
interface Rival { id: UrlId; url: string; path: string; page: boolean; mediaType: string | null; hash: Sha256 | null }

interface Target {
  id: UrlId; url: string; state: UrlState;
  path: string | null;                // its assigned path
  held: boolean;                      // true when the row has a path and a copy; for a twin the file is its rival's
  page: boolean; mediaType: string | null; hash: Sha256 | null;
  rival: Rival | null;
}
/** A document for the localize pass: its row, and its own rival, so the pass can tell that the document is a twin. */
interface Doc { row: UrlRow; rival: Rival | null }

interface ResolvedLink {
  seq: number; code: number; flags: number; to: UrlId;
  /** The row at the end of the redirects and aliases. Null when they loop or pass 10. */
  final: Target | null;
}
```

| Operation | In words |
|---|---|
| `lookup` | Finds rows by normalised URL. Read only. |
| `discover` | Records discoveries that are not links in a file: start URLs and anything the engine decides again. One transaction. The merge rules are in section 5. |
| `redecide` | Applies a new verdict to a known URL: transitions 16 and 17. |
| `requeueFailed` | Puts every `failed_retry` row that has a position back in the queue: transition 15. `slurpo mirror` calls it once after `startRun`, and once more after a walk that followed `resetPositions`. `slurpo localize` does not. |
| `requeueBlocked` | Puts the never-answered `blocked` rows of one host that carry this reason back in the queue. With an `origin`, only the URLs that start with that origin and `/`. Used when `robots.txt` changed. |
| `failWaiting` | Ends every waiting URL of a host, or of one origin of it: transition 14. Used when a host that is not an anchor host is closed. |
| `decideAgain` | For a URL whose decision must be made afresh, such as one blocked by `rule-timeout`: clears its `rule` and sets `redo` on every file that links to it and every URL that redirects to it. Returns how many. |
| `resetPositions` | Clears every position and undoes every decision that never led to a request: transition 18. Used when the decision settings changed. A `StoreStateError` while any row is `fetching`. |
| `nextRedo`, `storedLinks`, `redone` | The work list of URLs whose stored links must be decided again (section 5, "Deciding again"). |
| `nextHosts`, `claimNext`, `release`, `hasWork` | Section 12. |
| `claim` | Takes one waiting URL by id: transition 5. Null if it is not waiting. The engine uses it for start URLs and sitemaps, which `urls-and-rules.md` reads before the queue. |
| `openBody` | Starts a part file for a URL that is `fetching`. |
| `claimPaths` | Runs `fn` in one transaction, with the path primitives of section 6, then carries out pending moves. |
| `save` | Puts the body in place and records the copy, and for a document its links and their targets, in one transaction: steps A7 and A8, or B8. |
| `done` | Records an answer with nothing to keep: a sitemap that was read, with its entries as `doc`, or a 204 or 205. One transaction. |
| `redirected`, `alias`, `failed`, `blocked`, `skipped` | Record the other outcomes (section 5), each in one transaction. A `body` that is passed is dropped: a part file is deleted, and for a blob that was already published `meta.raw_garbage` is set (section 8). |
| `discard` | Drops a complete body that no outcome call will take, for example when the row stopped being `fetching` while the body arrived (section 7, "Both in flight at once"). A part file is deleted; for a published blob `meta.raw_garbage` is set. |
| `host` | Finds or creates the row for a bare host. |
| `getRobots`, `putRobots` | The `robots.txt` cache, by origin. |
| `setPace` | Stores a host's pace after a back-off. Phase 3. |
| `recordLinks` | Replaces the link rows of a document that is already saved, in one transaction. Used when the extractor changed. |
| `documentsToExtract` | Documents that hold a copy and whose `links_key` is not the given one, by `id`. |
| `documents` | Documents that hold a copy, by `id`, each with its own rival: the holder of the path named by its `paths.wanted`, or null. The localize pass pages through them. |
| `readRaw` | The bytes of a blob. |
| `linksOf` | The link rows of one document in `seq` order, each with its target followed to the end (section 7). |
| `writeLocalized`, `removeLocalized` | Write or delete a document's file in the mirror (section 9, step B9). |
| `runMoves` | Carries out pending moves (section 6). |
| `verifyCopies` | Checks that files and blobs exist (section 10). |
| `collectRaw` | Deletes blobs that no row uses (section 8). |
| `checkIntegrity` | For tests: returns one line per broken invariant of section 4, and SQLite's `integrity_check`. |
| `walCheck` | Looks at the size of the WAL file, at most once a second, and checkpoints if it is over a limit (section 14, "Keeping the WAL small"). The engine calls it after every unit of work that writes, and stops taking URLs while the answer is `hard`. |

### Readers

```ts
interface SiteReader {
  readonly schemaVersion: number;
  getMeta(key: string): string | null;
  counts(): { byState: Record<UrlState, number>; waiting: number; fetching: number; copies: number };
  url(url: string): UrlRow | null;
  byId(ids: UrlId[]): (UrlRow | null)[];
  urls(q: { state?: UrlState; reason?: string; outcome?: string; after: UrlId; limit: number }): UrlRow[];
  files(q: { after: UrlId; limit: number; mediaTypes?: string[] }): FileRow[];      // section 13
  runs(limit: number): RunRow[];                                                    // newest first
  writerActive(): boolean;                                                          // section 11
  close(): void;
}
```

`counts().copies` is the number of URLs that hold a copy. It is what `limits.max_files` is measured against, across all runs.

`counts()` does not scan `urls`. `byState` and `copies` are read from the table `counts`, which every state change keeps up in its own transaction (section 11, "Counts"). `waiting` and `fetching` are counted in the index `urls_due`.

`byId` finds rows by `id`, at most 1,000 at a time. The engine needs it to turn `via_id` into the `Referer` header and into "found on", and `target_id` into the target of a redirect that is decided again.

Every list is paged: the caller passes the last `id` it saw and a `limit` of at most 1,000. No call returns a whole table.

## 4. Tables

Rules for all tables:

- Tables are `STRICT`, so a value of the wrong type is an error and not a silent conversion.
- Times are whole milliseconds since 1970-01-01 UTC.
- A SHA-256 is stored as a 32-byte `BLOB`.
- There are no foreign-key constraints and `PRAGMA foreign_keys` is off. One module writes; `checkIntegrity` verifies the references in tests. This keeps the 5 million link inserts free of extra lookups.
- Rows of `urls`, `hosts`, `robots` and `runs` are never deleted. A `paths` row is replaced when a URL changes its path. `--fresh` deletes the whole folder.

```sql
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE runs (
  id         INTEGER PRIMARY KEY,
  command    TEXT    NOT NULL,
  run_id     TEXT,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER,
  outcome    TEXT,
  finished   INTEGER NOT NULL DEFAULT 0,
  pid        INTEGER NOT NULL,
  hostname   TEXT    NOT NULL,
  version    TEXT    NOT NULL
) STRICT;

CREATE TABLE hosts (
  id         INTEGER PRIMARY KEY,
  host       TEXT    NOT NULL UNIQUE,
  delay_ms   INTEGER,
  not_before INTEGER,
  backoffs   INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE robots (
  origin        TEXT    PRIMARY KEY,
  status        INTEGER,
  body          BLOB,
  final_url     TEXT,
  fetched_at    INTEGER NOT NULL,
  etag          TEXT,
  last_modified TEXT
) STRICT, WITHOUT ROWID;

CREATE TABLE urls (
  id              INTEGER PRIMARY KEY,
  url             TEXT    NOT NULL UNIQUE,
  host_id         INTEGER NOT NULL,
  kinds           INTEGER NOT NULL DEFAULT 0,
  state           INTEGER NOT NULL,
  due             INTEGER,
  redo            INTEGER NOT NULL DEFAULT 0,
  depth           INTEGER,
  chain           INTEGER,
  hops            INTEGER,
  via_id          INTEGER,
  source          INTEGER,
  reason          TEXT,
  detail          TEXT,
  rule            INTEGER,
  outcome         TEXT,
  status          INTEGER,
  attempts        INTEGER NOT NULL DEFAULT 0,
  marks           INTEGER NOT NULL DEFAULT 0,
  target_id       INTEGER,
  etag            TEXT,
  last_modified   TEXT,
  sitemap_lastmod TEXT,
  sitemap_time    INTEGER,
  media_type      TEXT,
  charset         TEXT,
  store           INTEGER,
  hash            BLOB,
  size            INTEGER,
  path            TEXT,
  links_key       TEXT,
  out_hash        BLOB,
  out_size        INTEGER,
  discovered_at   INTEGER NOT NULL,
  fetched_at      INTEGER,
  localized_at    INTEGER,
  run             INTEGER
) STRICT;
CREATE INDEX urls_due    ON urls(due, host_id, ((kinds & 2) = 0), depth, id) WHERE due IS NOT NULL;
CREATE INDEX urls_redo   ON urls(id) WHERE redo = 1;
CREATE INDEX urls_target ON urls(target_id) WHERE target_id IS NOT NULL;

CREATE TABLE links (
  from_id INTEGER NOT NULL,
  seq     INTEGER NOT NULL,
  to_id   INTEGER NOT NULL,
  code    INTEGER NOT NULL,
  flags   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (from_id, seq)
) STRICT, WITHOUT ROWID;
CREATE INDEX links_to ON links(to_id);

CREATE TABLE paths (
  key        TEXT    PRIMARY KEY,
  path       TEXT    NOT NULL,
  url_id     INTEGER NOT NULL,
  candidate  INTEGER NOT NULL,
  media_type TEXT,
  page       INTEGER NOT NULL,
  run        INTEGER NOT NULL,
  wanted     TEXT
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX paths_url    ON paths(url_id);
CREATE INDEX        paths_wanted ON paths(wanted) WHERE wanted IS NOT NULL;

CREATE TABLE moves (
  id       INTEGER PRIMARY KEY,
  url_id   INTEGER NOT NULL,
  old_path TEXT    NOT NULL,
  new_path TEXT,
  hash     BLOB
) STRICT;

CREATE TABLE counts (
  name TEXT    PRIMARY KEY,
  n    INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX urls_files ON urls(id, media_type) WHERE store = 1 OR out_hash IS NOT NULL;

CREATE VIEW files AS
SELECT u.id           AS url_id,
       u.url          AS url,
       u.kinds        AS kinds,
       u.media_type   AS media_type,
       u.charset      AS charset,
       u.path         AS path,
       CASE u.store WHEN 2 THEN u.out_hash ELSE u.hash END AS hash,
       CASE u.store WHEN 2 THEN u.out_size ELSE u.size END AS size,
       u.store        AS store,
       u.hash         AS source_hash,
       u.size         AS source_size,
       u.fetched_at   AS fetched_at,
       u.localized_at AS localized_at
FROM urls u INDEXED BY urls_files
WHERE (u.store = 1 OR u.out_hash IS NOT NULL)
  AND u.id NOT IN (SELECT url_id FROM moves);
```

### `meta`

One row per fact about the whole site. Values are text.

| Key | Written by | Meaning |
|---|---|---|
| `schema_version` | the store | `1`. Section 15. |
| `created_at`, `created_by` | the store | When the database was made, and by which Slurpo version. |
| `fixed_through` | the store | A run number. Every path claimed in a run up to this one is fixed (section 6). Starts at `0`. |
| `raw_garbage` | the store | `1` when the raw store may hold blobs that no row uses (section 8). |
| `naming.version`, `naming.settings` | the engine, for `naming.md` | The naming version and settings the paths were made with. |
| `rules.key` | the engine, for `urls-and-rules.md` | The fingerprint of the decision settings. |
| `rules.anchors` | the engine, for `urls-and-rules.md` | The anchors, each with the start URL it came from, as JSON. |

Other modules may add keys of the form `<module>.<name>` through `setMeta`. The store does not read them.

### `runs`

Run history is the JSON files under `<state folder>/runs/` (phase 3 and 5). This table holds only what the database itself needs: a number to stamp rows with, whether the last run ended, and whether a crawl finished by itself.

| Column | Meaning |
|---|---|
| `id` | The run number. Counts up from 1 within this database. |
| `command` | `mirror`, `get` or `localize`. |
| `run_id` | The name of the run's folder under `runs/`, when it has one. Null in phase 2. |
| `started_at`, `ended_at` | `ended_at` is null while the run is going, and stays null if the process died. |
| `outcome` | `completed`, `stopped` (by the user, a signal or a timeout), `failed`, or `died` (set by the next `startRun`). Null while running. |
| `finished` | 1 when a crawl finished: its queue ran empty, or `limits.max_files` ended it. A crawl that stopped because an anchor host was closed is not finished. This is the fact `naming.md` needs to fix paths. Always 0 for `localize`. |
| `pid`, `hostname`, `version` | Who ran it. Shown by `slurpo status` and in the message about a run that died. |

### `hosts` and `robots`

`hosts` has one row per **bare host**, as `urls-and-rules.md` defines it: the host name without one leading `www.`, whatever the scheme or port. That is the unit of pacing there, so it is the unit of the queue here.

| Column of `hosts` | Meaning | Written in |
|---|---|---|
| `host` | The bare host. | 2 |
| `delay_ms` | The pace this host needs after a back-off. Null means the configured `per_host.delay`. The engine uses the larger of the two. | 3 |
| `not_before` | No request to this host before this time (`Retry-After`). | 3 |
| `backoffs` | How many times the host has made Slurpo slow down. | 3 |

The three phase 3 columns exist from version 1 and stay null or 0 in phase 2. This is the "pace after back-off" memory of decision D17. A host that is closed for the rest of a run is not stored; it is open again in the next run.

`robots.txt` belongs to an origin: scheme, host and port. Its cache is keyed by the origin as text, for example `https://www.example.com` or `http://example.com:8080`. It is never a row of `urls` and never a file in the mirror.

| Column of `robots` | Meaning |
|---|---|
| `origin` | Which `robots.txt`. |
| `status` | The HTTP status of the final answer. Null when there was no answer. |
| `body` | The body after `Content-Encoding` is undone. The caller caps its length. Null when there was none. |
| `final_url` | Where the answer came from after redirects. |
| `fetched_at` | When. `urls-and-rules.md` uses a copy for 24 hours, and for up to 30 days when the origin cannot be reached. The store keeps the row until it is replaced. |
| `etag`, `last_modified` | Validators, as sent. |

### `urls`

One row per normalised URL that Slurpo has seen, whether or not it was fetched. Rows are never removed, so an `id` is stable and can be kept by other tables.

| Column | Meaning |
|---|---|
| `id` | Row number. Order of discovery. |
| `url` | The normalised URL (`urls-and-rules.md`). This is the key. |
| `host_id` | The row of its bare host. |
| `kinds` | Bits for the kinds the URL was allowed as: 1 page, 2 needed. 0 while no discovery of it is allowed. Bit 4 marks a sitemap file. |
| `state` | What the last answer for this URL was. Codes in section 5. |
| `due` | Null: nothing to do. 1: waiting to be fetched. 2: a fetch is in flight. |
| `redo` | 1: the position or kinds changed after the URL's links were read, and its stored links must be decided again. |
| `depth`, `chain`, `hops` | The position: each the smallest value of any allowed discovery. Null while none is allowed. |
| `via_id` | The file in which the URL was first allowed. For a URL that no discovery has allowed yet: the file of the discovery whose `reason` is kept. Used for the `Referer` header and for "found on" in reports. Null for start URLs and for sitemap files named by `robots.txt` or found at a well-known place. For the target of a redirect it is the redirecting URL. |
| `source` | How that discovery came about: 1 start, 2 link, 3 redirect, 4 refresh, 5 sitemap. A sitemap file itself has 5 as well. |
| `reason`, `detail` | The decision code and its detail as JSON. |
| `rule` | The number of the first matching rule, 0 for none. Null until the rules were run for this URL, so each regex runs once per URL. |
| `outcome` | The request code of the last fetch job: `saved`, `redirect`, `timeout` and so on. Null while the URL was never requested. |
| `status` | The last HTTP status. Null while the URL was never answered. |
| `attempts` | Requests made in the last fetch job, counting the first. |
| `marks` | Bits for robots marks seen on the page: 1 `noindex`, 2 `noarchive`, 4 `nofollow`, 8 `nofollow` addressed to Slurpo by name. The store keeps them and does not read them. |
| `target_id` | For `redirected` and `alias`: the row this URL stands for (section 7). |
| `etag`, `last_modified` | Validators of the copy held, as sent. |
| `sitemap_lastmod`, `sitemap_time` | The `<lastmod>` a sitemap gave for this URL, as written and as a time. Recorded in phase 2, used in phase 3. |
| `media_type` | The media type of the copy held, in the normal form of `naming.md`, section 4. |
| `charset` | The character set a document was read with. Null for other files. |
| `store` | Where the copy is: 1 in the mirror (a direct file), 2 in the raw store (a document). Null when no copy is held. |
| `hash`, `size` | SHA-256 and length of the bytes the server sent (section 8). For a document this is also the name of its blob. A sitemap that was read keeps them too, with `store` null. |
| `path` | The path assigned to this URL, relative to the output folder, with `/`. The same text as in `paths`. Null when the URL holds no path. |
| `links_key` | The key the engine gave when this URL's link rows were last written. Null when it has none. |
| `out_hash`, `out_size` | For a document: SHA-256 and length of the localized file now in the mirror. Null when there is none. |
| `discovered_at` | When the row was made. |
| `fetched_at` | When the copy held was received, or when a sitemap was read in full. |
| `localized_at` | When the localized file was last written. |
| `run` | The run in which the last fetch job for this URL ended. |

Indexes besides the one on `url`:

- `urls_due` holds only rows with work to do, in the order of the queue (section 12). Its size follows the queue, not the table.
- `urls_redo` is the work list for deciding again. It is nearly always empty.
- `urls_target` finds the rows that redirect to, or are aliases of, a given row.
- `urls_files` holds exactly the rows that the view `files` lists: a direct file, or a document that the localizer has written. Its condition is the view's condition, written the same way, which is what lets SQLite use it. Section 13 has the reason and the measurements.

There is no index on `state`. An index cost a quarter of the insert rate in a small check. Without one, counting by state is a pass over the whole table: E5 measured 91 ms at the median and 129 ms at the 99th percentile on 500,000 rows, and close to 2 s in its worst run beside a writer at full speed. So the counts are kept in a table of their own.

### `counts`

Ten rows, made with the database and never deleted: one for each state, named `new`, `saved`, `done`, `redirected`, `alias`, `failed_retry`, `failed_final`, `blocked` and `skipped`, and one named `copies`.

| Column | Meaning |
|---|---|
| `name` | Which count. |
| `n` | For a state: the number of rows of `urls` in it. For `copies`: the number of rows whose `store` is not null. |

Section 11 ("Counts") says who writes it and why it exists.

### `links`

One row per place where a URL appears in a file that was read: a link in a document, or a line in a sitemap.

| Column | Meaning |
|---|---|
| `from_id` | The document or sitemap. |
| `seq` | The sequence number of the link (`localize.md`, section 6): its number, counting from 0, among all the link places the extractor reports for the document, in source order. Places that give no row still use up a number, so there can be gaps. For a sitemap it is the number of the entry. |
| `to_id` | The URL the link names, after normalising. Links to blocked URLs are stored like any other. |
| `code` | The kind code: what sort of place it is (anchor, image, stylesheet, `url()` and so on). The codes belong to `localize.md`, section 6. The store does not read them. 0 for a sitemap entry. |
| `flags` | Bits: 1 the discovery is of kind needed (not set: page); 2 the link carries `rel="nofollow"`; 4 it is a meta refresh; 8 it is a sitemap entry. These are what `urls-and-rules.md` needs to decide the link again. |

A link whose text does not normalise has no URL and so no row. The engine counts those per run.

The localizer runs the same extractor over the same bytes, counts the places the same way, and looks up `(from_id, seq)` to learn where each link should point. `links_key` guards this: when the extractor or the settings that steer it change, the engine passes a new key, `documentsToExtract` returns every document, and the rows are written again from the raw store without any request.

`links_to` answers "which files link to this URL". Reports use it, and phase 3 uses it to rebuild only the pages that a change touches.

### `paths` and `moves`

`paths` is the register of names in the mirror. `moves` lists file renames that the database has decided and the disk has not yet seen. Section 6 explains both.

| Column of `paths` | Meaning |
|---|---|
| `key` | `fold(path)`, with `fold` from `naming.md`. Being the primary key, it makes two paths that differ only by letter case or Unicode form impossible. |
| `path` | The path as written to disk. |
| `url_id` | The holder. One URL holds at most one path (`paths_url`). |
| `candidate` | Which entry of the holder's candidate list this is: 0, 1 or 2. |
| `media_type`, `page` | The media type and page flag the claim was made with, so that naming can rebuild the candidates. |
| `run` | The run in which the claim was made. The path is **fixed** when `run` is at most `meta.fixed_through`, and **provisional** otherwise. |
| `wanted` | The collision record: the key of the first path this URL tried and did not get. Null when it got its first candidate. The row with that key says who holds it now. |

| Column of `moves` | Meaning |
|---|---|
| `id` | The order in which the moves were decided. |
| `url_id` | The URL whose file it is. |
| `old_path` | Where the file is. |
| `new_path` | Where it goes. Null: delete the file at `old_path`. |
| `hash` | SHA-256 of the file that is meant. Null: whatever is at `old_path`. |

### Invariants

`checkIntegrity` reports any row that breaks one of these. They hold after every transaction.

1. `due` is null on rows in state `blocked`, `skipped` and `alias`.
2. A row with `due` set has a position (`depth`, `chain` and `hops` not null) and `kinds` other than 0.
3. In phase 2, `state = saved` exactly when `store` is not null.
4. `store` not null means `hash`, `size` and `path` are not null.
5. `path` is not null exactly when one row of `paths` has this `url_id`; that row has the same `path`, and its `key` is `fold(path)`.
6. `target_id` is not null exactly when `state` is `redirected` or `alias`, and it names an existing row.
7. `out_hash` not null means `store = 2`.
8. `links` has rows only for `from_id` values whose `links_key` is not null, and every `to_id` exists.
9. Every `host_id` exists in `hosts`.
10. At most one row of `runs` has `ended_at` null and `outcome` null.
11. Every row of `counts` equals what a scan of `urls` gives: `SELECT state, count(*) FROM urls GROUP BY state`, and `SELECT count(*) FROM urls WHERE store IS NOT NULL`.
12. A row is in the index `urls_files` exactly when the view `files`, read without the test on `moves`, lists it. With invariants 4 and 7 that is: `store = 1`, or `out_hash` is not null.

## 5. URL states

### `state` and `due`

| Code | `state` | Meaning |
|---|---|---|
| 0 | `new` | No answer yet, or the copy went missing (section 10). |
| 1 | `saved` | The last answer was a success and its copy is held. |
| 2 | `done` | The server answered and there is nothing to keep: a sitemap that was read, or a 204 or 205. |
| 3 | `redirected` | The server answered with a redirect. `target_id` and `status` say where and how. |
| 4 | `alias` | Slurpo treats this URL as the same file as `target_id`. No request is needed. In phase 2 only the two schemes of one URL use it (section 7). |
| 5 | `failed_retry` | The last fetch job failed in a way that may pass. |
| 6 | `failed_final` | The server gave a final error. |
| 7 | `blocked` | Slurpo may not have this URL: a rule, the scope, `robots.txt`, a robots mark or `nofollow` says so. |
| 8 | `skipped` | A limit keeps it out: depth, a chain of needed files, the redirect limit, the trap guard, file size. |

| `due` | Meaning |
|---|---|
| null | Nothing to do. |
| 1 `waiting` | The URL is in the queue. |
| 2 `fetching` | The frontier has handed it to the fetcher. A URL that waits for a retry inside a run stays `fetching`. |

**The plan's words.** `slurpo status` and reports print one word per URL, worked out like this: `fetching` when `due = 2`; `queued` when `due = 1`; otherwise the state, with `failed` for both failed states. So "queued" and "fetching" in the plan are the two values of `due`, and a row can be saved and queued at once. That happens in phase 3, when a saved page is due for another look.

### Which code gives which state

`urls-and-rules.md`, section 7, owns the codes and asks this document to class them. The engine passes the verdict; the store does not read codes.

| Decision code | Verdict | Row |
|---|---|---|
| `start`, `start-redirect`, `rule-include`, `in-scope`, `needed-file`, `sitemap-file` | `fetch` | `new`, waiting |
| `rule-exclude`, `rule-timeout`, `out-of-scope`, `nofollow` | `blocked` | `blocked` |
| `repeated-segments`, `too-deep`, `needed-chain`, `redirect-limit` | `skipped` | `skipped` |
| `robots`, decided when the host is opened | `blocked`, late | `blocked` |
| `bad-url`, `bad-scheme`, `credentials`, `too-long` | – | No row. There is no normalised URL. |
| `max-files`; `host-closed` on an anchor host | – | Nothing is written. The row stays waiting. |

| Request code | Call | Row | Asked again by a later phase 2 run |
|---|---|---|---|
| `saved` | `save` | `saved` | No |
| `redirect` | `redirected` | `redirected` | No |
| `empty` | `done` | `done` | No |
| `sitemap-read` | `done`, with the entries as `doc` | `done` | No |
| `robots-tag` | `blocked`, with the body | `blocked` | No |
| `too-large` | `skipped`, with the body | `skipped` | Only when `limits.max_file_size` changed. The engine then calls `redecide`. |
| `auth-required` | `failed`, `retry: true` | `failed_retry` | Yes |
| `http-error` with a 4xx status other than 401 and 429 | `failed`, `retry: false` | `failed_final` | No |
| `http-error` with 429, 5xx or anything else | `failed`, `retry: true` | `failed_retry` | Yes |
| `bad-redirect` | `failed`, `retry: false` | `failed_final` | No |
| `timeout`, `network-error`, `tls-error` | `failed`, `retry: true` | `failed_retry` | Yes |
| `host-closed` on a host or origin that is not an anchor's | `failWaiting` for all that wait, or `failed` with `retry: true` for one URL that was taken | `failed_retry` | Yes |

### Merging a discovery

A URL can be found many times, and `urls-and-rules.md` decides each discovery, not each URL. `discover`, `save`, `done`, `recordLinks`, `redirected` and `redone` all pass discoveries through the same merge:

| The URL | The discovery is allowed | The discovery is not |
|---|---|---|
| Is unknown | Insert it as `new`, waiting, with the discovery's kinds, position, `via_id`, `source`, `reason`, `detail` and `rule`. Transition 1. | Insert it as `blocked` or `skipped`, with `kinds` 0, no position, and the `via_id`, `reason`, `detail`, `source` and `rule`. Transition 2. |
| Is known | Each counter becomes the smaller of the stored and the new value, where null counts as larger than any number. The new kinds are added. If a counter got smaller or a kind was added, the row has **changed**. If the row had no position before (no discovery had allowed it, or `resetPositions` cleared it), this discovery's `via_id`, `source`, `reason` and `detail` are stored. Then transitions 3 and 4 apply. | Nothing, unless `replaceReason` is set and the row is `blocked` or `skipped`: then `reason`, `detail`, `source` and `via_id` are replaced. The engine sets it when the new block "got further" by the rule of `urls-and-rules.md`, section 7. |

A `sitemapLastmod` on the discovery replaces the stored one when its time is later, or when the stored one has no time. `rule` is stored when the column is still null.

### Transitions

"Copy columns" are `store`, `hash`, `size`, `media_type`, `charset`, `etag`, `last_modified` and `fetched_at`.

| # | Trigger | From | To | Also written |
|---|---|---|---|---|
| 1 | A discovery of an unknown URL, allowed | no row | `new`, waiting | See "Merging a discovery". |
| 2 | The same, not allowed | no row | `blocked` or `skipped` | The same. |
| 3 | An allowed discovery changes a row that is `blocked` or `skipped` and was never answered (`status` is null), or a row that is `new`, holds no copy and is not due (which `resetPositions` leaves) | `blocked`, `skipped` or `new` | `new`, waiting | `reason`, `detail`, `source` and `via_id` of this discovery. |
| 4 | An allowed discovery changes a row that has link rows or a `target_id` | any | the same | `redo = 1` |
| 5 | `claimNext`, `claim` | any state, waiting | same state, fetching | – |
| 6 | `release` (pause, stop, shutdown) | any state, fetching | same state, waiting | – |
| 7 | `save` | fetching | `saved`, null | Copy columns, `outcome = saved`, `status`, `attempts`, `marks`, `run`. For a document also its link rows and `links_key`, and `redo = 1` if the row no longer has the position and kinds of `basis`. |
| 8 | `done` | fetching | `done`, null | `outcome`, `status`, `attempts`, `run`, `fetched_at`; `hash` and `size` if given; link rows and `links_key` if given, with the same check of `basis`. |
| 9 | `redirected` | fetching | `redirected`, null | `target_id`, `outcome = redirect`, `status`, `attempts`, `run`. The target is merged as a discovery in the same transaction. `redo = 1` if the row no longer has the position and kinds of `basis`. |
| 10 | `alias` | waiting or fetching | `alias`, null | `target_id`, `reason`, `run` |
| 11 | `failed` with `retry: true` | fetching | `failed_retry`, null | `outcome`, `status`, `attempts`, `run` |
| 12 | `failed` with `retry: false` | fetching | `failed_final`, null | The same. If the row holds no copy, every `alias` of it goes back to `new`, waiting. |
| 13 | `blocked`, `skipped`, decided late | waiting or fetching | `blocked` or `skipped`, null | `reason` and `detail`, or `outcome`, `status` and `attempts`; `run` |
| 14 | `failWaiting` (a host was closed) | any state, waiting, on that host | `failed_retry`, null | `outcome` |
| 15 | `requeueFailed` at the start of a mirror run | `failed_retry`, null, with a position | `failed_retry`, waiting | – |
| 16 | `redecide` with `fetch`; `requeueBlocked` | `blocked` or `skipped` | `new`, waiting | `reason`, `detail` |
| 17 | `redecide` with `blocked` or `skipped` | `new` or `failed_retry`, waiting | `blocked` or `skipped`, null | `reason`, `detail` |
| 18 | `resetPositions` (the decision settings changed) | every row | see below | see below |
| 19 | `startRun` after a run that died | any state, fetching | same state, waiting | – |
| 20 | A check finds the copy gone (section 10) | `saved`, null | `new`, waiting | Copy columns, `out_hash`, `out_size`, `localized_at` and `links_key` cleared, link rows deleted. `path` is kept. |

- Any other call is a `StoreStateError`. In particular an outcome (7 to 13) needs the row to be `fetching`, except where the table says waiting.
- **Counts.** Every transition that changes `state`, or that sets or clears `store`, adds to and takes from the rows of `counts` in the same transaction (section 11).
- **Why `basis`.** `save`, `done` and `redirected` wait for file work before their transaction, and another fetch job can lower this row's position in that time. Transition 4 does not see it, because the row has no link rows and no target yet. So the engine passes the position and kinds it decided with, and the store compares them with the row inside the transaction. Without this, links decided with the old depth would stay, and the set of fetched URLs would depend on timing. `recordLinks` and `redone` are synchronous, but take the same check.
- In phase 2 a row with a copy is never fetched again, so transitions 9 to 14 only meet rows without a copy. Phase 3 defines them for rows that hold one (section 16); the copy columns then stay as they are.
- Transitions 16 and 17 on a row that holds a copy change nothing in phase 2. Transition 16 needs a row that has a position; `redecide` with `fetch` on a row without one is a `StoreStateError`, because such a row can only be allowed by a discovery.
- Transitions 8 to 13 on a row that holds a path but no copy give the path up. Section 6, "Outcomes that are not a save".

### Deciding again

`urls-and-rules.md` makes the set of fetched URLs independent of the order of the crawl. For that, a file whose position got smaller, or that gained a kind, after its links were read must have those links decided again. The store keeps the work list, so a kill in the middle loses nothing.

1. Transition 4 sets `redo` in the same transaction that changed the row.
2. The engine reads `nextRedo`, and for each row `storedLinks(id)`: the link rows with their `code`, `flags` and target rows. For a `redirected` row it reads the `target_id` instead, with `byId`. An `alias` row has nothing to decide again. The entries of a sitemap (flag 8) are decided as sitemap URLs, at depth 1, whatever the position of the sitemap file.
3. It decides each again with the row's new position and kinds, and calls `redone(id, again)`. One transaction merges those discoveries and clears `redo`. A target that changes gets `redo` in turn.
4. This repeats until `nextRedo` is empty.

**When the decision settings change.** The engine compares `meta` key `rules.key` with the current fingerprint at the start of a run, once the anchors are known. If they differ it calls `resetPositions`, discovers the start URLs again, works through the `redo` list, stores the new key, and calls `requeueFailed` once more. `resetPositions` is one transaction, and the engine calls it only while nothing is in flight:

- Every row: `depth`, `chain`, `hops`, `rule`, `reason`, `detail`, `via_id` and `source` become null, `kinds` keeps only the sitemap bit, `redo` becomes 0 and `due` becomes null. No row may wait without a position (invariant 2).
- Every row that is `new`, `blocked`, `skipped` or `failed_retry`, was never answered (`status` is null) and holds no copy: `state = blocked`.
- Rows that were answered keep their state, and so do `alias` rows. A saved file stays saved, also when the new settings would block it.

The walk then reaches every URL that the new settings allow, through the stored links, without a request. Each row it reaches gets its position, its `reason` and its `via_id` from the discovery that reaches it first, and is put back in the queue by transition 3 if it has nothing yet. A row in the state `failed_retry` that was answered before waits for the second `requeueFailed`. A kill during the walk leaves the old key in place, and the next run starts the walk again.

### A second run

Phase 2 builds `refetch: never` only. A run started on a database that an earlier run left, finished or not, does this:

| Row at the start | What the run does | Request made? |
|---|---|---|
| `new`, waiting | Fetches it. This includes URLs that `max_files` or a closed anchor host kept waiting. | Yes |
| Any state, fetching (the last run died) | Transition 19, then fetches it. | Yes. If the first request had been answered, this is the one case where a URL is asked twice. |
| `saved` | Nothing. | No |
| `saved`, but its file or blob is gone | Transition 20, then fetches it. | Yes |
| `done`, `redirected`, `alias` | Nothing. A redirect's target has a row of its own. | No |
| `failed_retry` | Transition 15, then fetches it. | Yes |
| `failed_final` | Nothing. | No |
| `blocked`, `skipped` | Nothing, while the settings are unchanged. For `rule-timeout` rows the engine calls `decideAgain`. | No |
| Any row with `redo = 1` | Its stored links are decided again. | No |

So a second run asks only for what is missing: URLs never answered, URLs in flight when the last run died, and URLs that failed in a passing way.

## 6. Paths

`naming.md` decides which path a URL gets. This is how each thing it asks of the store is met.

| `naming.md` needs | Here |
|---|---|
| The assigned path, its folded form, which candidate it is, the media type and page flag of the claim, the collision record | The columns of `paths`. |
| Provisional or fixed | `paths.run` against `meta.fixed_through`. |
| One transaction that changes several paths and adds pending moves | `claimPaths`. |
| The fact that a crawl finished | `runs.finished`, set by `endRun` in the same transaction that raises `fixed_through`. |
| A claim only when the download is complete | Step A5 of section 9 comes after A4. |
| The naming version and settings | The `meta` keys `naming.version` and `naming.settings`. |
| An `http` and an `https` row with one path | Section 7, "Two schemes, one file". |

`naming.md` keys its facts by naming id, the URL without its scheme. Here they are keyed by the holder's row. The two agree because at most one row of a scheme pair holds a path, and the naming id is the holder's `url` without `http://` or `https://`.

### `claimPaths`

```ts
interface PathHolder {
  id: UrlId; url: string;             // naming derives the naming id and the rank from the URL
  path: string; key: string;
  candidate: number; mediaType: string | null; page: boolean;
  fixed: boolean;
  wanted: string | null;
}
interface PathClaims {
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
```

`claimPaths(fn)` opens a transaction, calls `fn`, and commits. Inside it:

- Reads see the writes made earlier in the same call.
- `take` computes the key with `fold` and checks that the path is well formed: a relative path with `/`, at least two parts, none of them empty, `.` or `..`, no backslash, no NUL, and not under `_slurpo`, which means that its first part does not fold to `_slurpo`. This is `isWellFormedPath` of `src/core/naming/fold.ts`. A bad path is a `StoreStateError`. Names come from the web, so the store checks them even though naming already has.
- `take` on a key that another URL holds is a `StoreStateError`. To displace a holder, naming's claim first calls `vacate` on it, then `take` for the winner, then `take` for the old holder with its next candidate.
- Each `take` writes the `paths` row with the current run number, and `urls.path`.
- If `fn` throws, for example naming's "no free path", nothing is written.

When the transaction ends, the store compares each touched URL's path before and after, in the order of the `take` and `vacate` calls, and adds rows to `moves` in that same transaction. "A file is on disk" means the row has `store = 1` with a `hash`, or has `out_hash`; that hash is the file's.

| The URL | Added to `moves` |
|---|---|
| Has another path now, and its row says a file is on disk | Move `old_path` to `new_path`, with the file's hash. |
| Has another path now, or none, and its row records no file | If no URL holds `old_path` when the transaction ends: delete at `old_path`, with `hash` null. If another URL holds it now, nothing: that URL's own file will replace what is there. |
| Had no path before | Nothing. |

A row that holds a copy must hold a path. A transaction that would end with a copy and no path is a `StoreStateError`.

After the commit, `claimPaths` calls `runMoves` before it returns. The caller's file is therefore written only when every earlier file has left its place.

### Carrying out moves

`runMoves` takes the rows of `moves` from the highest `id` to the lowest. For each one:

1. Look at `old_path`. If nothing is there, go to step 4.
2. If the row has a `hash`, compute the SHA-256 of the file. If it differs, go to step 4: the file there is not the one that was meant.
3. If `new_path` is null, delete the file. Otherwise put it in place at `new_path` (section 9), replacing anything there.
4. Delete the row, in a transaction of its own.

A step repeated after a kill does nothing the second time, so the list can be replayed from any point. `startRun` calls `runMoves` first of all, and the localize pass calls it before it reads any path.

A URL with a row in `moves` is left out of the file index until the move is done.

### Fixed and provisional

A path is provisional when claimed. `endRun({ crawlFinished: true })` sets `runs.finished = 1` and `meta.fixed_through` to the run's number in one transaction, and with that every path claimed so far is fixed. No row of `paths` is touched. A run that was stopped, failed or died leaves `fixed_through` alone, and so does `slurpo localize`.

### Outcomes that are not a save

`naming.md` says that redirects, errors and skipped URLs claim nothing. A URL can still be found holding a path without a copy: it claimed, the process was killed before its `save`, and on the next try the server answered differently. So `redirected`, `alias`, `failed`, `blocked`, `skipped` and `done`, when called on a row that holds a path and no copy, also vacate that path in their transaction, with a pending delete for whatever file is there. They return the ids of `losers(key)` as `reclaim`. The engine lets naming claim again for those.

A row that holds a copy keeps its path through any outcome.

## 7. Redirects and aliases

Both are a row that has no file of its own and points at another row with `target_id`. `urls-and-rules.md` calls the first a redirect record. "Alias" is used for the second only.

| | `redirected` | `alias` |
|---|---|---|
| Who decided | The server: status 301, 302, 303, 307 or 308, kept in `status`. | Slurpo. `reason` says why. |
| Requests | One, which got the redirect. | None needed. |
| The target | Merged as a discovery in the same transaction. The record is stored also when the target is then blocked. | An existing row. |
| Later runs | Phase 2: left alone. Phase 3 may ask again. | Left alone. |

**One hop per row.** A chain A → B → C is three rows. A's `target_id` is B, and B's is C. The HTTP client never follows a redirect by itself; each target is a discovery that takes its place in the queue.

**Following.** `urls-and-rules.md` defines `resolve`: start at a URL and follow redirect records and aliases, at most 10 times, stopping if a URL comes up twice. `linksOf` does this from each link's `to_id` over rows that are `redirected` or `alias`, and returns the last row as `final`, or null for a loop or a longer chain. `final.held` is true when that row has a path and a copy. A link whose `final` is null or not held is written as an absolute URL by the localizer.

A meta refresh is not a redirect. It is a link row with flag 4.

### Two schemes, one file

`naming.md` gives the `http` and `https` versions of a URL one path and one file, and prefers the `https` content. `urls-and-rules.md` keeps them as two URLs, so they are two rows. They share the path like this: **only one of the two rows holds the path; the other is an alias of it.** `paths.key` and `paths_url` stay unique, and every link to either URL ends at the same file.

| Situation when an answer is complete | What is written |
|---|---|
| Neither row holds a copy | The row being saved claims the path as any URL does. |
| `https` holds the copy; an `http` answer arrives | `alias(http, https, "scheme", body)`. The body is dropped. Nothing is claimed or written to the mirror. |
| `http` holds the copy; an `https` answer arrives | In `claimPaths`, `handOver(http, https)`: the `paths` row and `urls.path` pass to the `https` row; the `http` row becomes `alias` of it, its copy columns, `out_hash`, `out_size` and `links_key` are cleared and its link rows are deleted. Then `save(https, …)` writes the new content over the same path. If naming finds that the `https` media type leads to other candidates, it vacates and claims again in the same `claimPaths` call. |

- The engine compares the two hashes before it calls, and logs the warning `naming.md` asks for when they differ.
- **Both in flight at once.** The engine lets only one fetch job at a time work on a naming id between `end()` and its last store call. Inside that section a job first reads its own row again: a row that is no longer `fetching`, because the other scheme's job has made it an alias, drops its body and records nothing. `engine.md`, section 3, has the full table of cases, including an `http` answer that arrives while the `https` row holds the path and no copy yet: it becomes an alias of the `https` row, and transition 12 puts it back in the queue if the `https` fetch then fails for good.
- A kill between `handOver` and `save` leaves the `https` row fetching, with the path and no copy. It is fetched again. If that fetch then fails for good, transition 12 puts the `http` alias back in the queue.
- `handOver` on a `from` row that holds a path but no copy (it was itself interrupted) only passes the path.
- In the usual case `http` redirects to `https`. That is an ordinary redirect and needs none of this.

**Twins.** The twin rule of `naming.md` (two colliding pages with identical bytes are shown as one) is not stored. The localizer decides it in every pass from a `Rival`, which the store fills in from `paths.wanted`: `Target.rival` for the target of a link (`linksOf`), and `Doc.rival` for the document that is about to be written (`documents`). The second is what tells the pass that a document is itself a twin and gets no file, also when no page links to it. A rival is always on its first candidate, so it has no rival of its own, and twins never form a chain. A twin keeps its own path; `removeLocalized` deletes a file written for it in an earlier pass.

## 8. The raw store

### What is in it

Decision D4: the bytes of every **document** are kept in the state folder, and the mirror file is made from them. A document is an answer that Slurpo parses for links and rewrites. In phase 2 that is HTML and CSS: `text/html`, `application/xhtml+xml` and `text/css`. `localize.md` owns the exact test; the engine tells the store by choosing the sink in `openBody`.

| Answer | Bytes go to | Kept for |
|---|---|---|
| A document | `raw/` (`store = 2`). The mirror file is written later by the localizer. | Change detection, repeatable localizing, reading links again without a request. |
| Any other saved file | Straight into the mirror (`store = 1`). Nothing in `raw/`. | – |
| A sitemap | Nowhere. Its entries become link rows, and its hash and size are recorded. | Phase 3 can tell an unchanged sitemap by its hash. |
| `robots.txt` | The `robots` table. | The cache. |
| A redirect or an error | Nowhere. | – |

### Which bytes

The bytes that are hashed and stored are **the body after `Transfer-Encoding` and `Content-Encoding` are undone, and nothing else done to it.** No character-set conversion, no removal of a byte-order mark, no change of line endings.

| Why after `Content-Encoding` | |
|---|---|
| The hash must not change when the content has not. | A server or a CDN can send the same page as gzip today and Brotli tomorrow, or compress it at another level. Hashing the compressed bytes would call that a change, and exact change detection is the reason for D4. |
| These are the bytes a browser's parser gets. | The extractor and the localizer need them in this form on every pass. |
| Direct files work the same way. | The file in the mirror is the decoded body, so `hash` and `size` describe the file on disk, and a tool or a person can check them with `shasum -a 256`. |

A body whose coding cannot be undone, or that ends early, is a failed fetch. It is never stored.

`size` is the number of these bytes. For a direct file it is the size of the file in the mirror. For a document it is the size of the blob.

### Layout

`raw/<first 2 hex characters>/<the other 62>`, lower case, no extension. So 256 folders, each a few hundred files for a site of 100,000 documents.

### Writing a blob

`BodyWriter.end()` for the sink `raw`:

1. Close the part file `raw/tmp/<n>.part`. The hash and size were computed while the bytes passed.
2. If the blob exists and has that size, delete the part file. The content is already stored.
3. Otherwise create the two-character folder if needed and rename the part file to the blob's name.

A blob that exists with another size is left over from a power cut; step 3 replaces it.

### One blob, many URLs

Two URLs that send identical documents share one blob. Nothing counts the users: a blob is in use when any row with `store = 2` has its hash. Direct files are not shared. Each URL has its own file in the mirror, because the mirror is a folder of ordinary files.

### Garbage

A blob can lose its last user in four ways: the process died between writing the blob and the `save` that records it; `handOver` cleared a document row; an outcome other than a save dropped a `Body` whose blob was already published (a page that tells Slurpo by name not to keep it, or an `http` answer whose `https` twin holds the file); and from phase 3, a page changed and its row took a new hash.

`collectRaw()` deletes blobs that no row uses:

1. Run `SELECT DISTINCT hash FROM urls WHERE store = 2 ORDER BY hash` and read it one row at a time.
2. Walk the 256 folders in order, each listing sorted, and step through both lists together. A file that has the shape of a blob name and is not in the query result is deleted.
3. A file with any other name is left alone.

Memory stays at one folder listing. The store refuses to run it while any `BodyWriter` or `Body` is outstanding, since a blob is written before its row.

When it runs: the store sets `meta.raw_garbage` to `1` in `startRun` after a run that died, in `handOver` when it clears a document, in `alias`, `failed`, `blocked`, `skipped` and `discard` when they drop a `Body` of the sink `raw`, and in phase 3 whenever a document's hash is replaced. A dropped blob is never deleted on the spot, because another URL may use the same one. `slurpo mirror` and `slurpo localize` call `collectRaw` as their last step before `endRun` when the flag is set, and the store clears the flag when the pass completes.

### Compression, later

Not in phase 2. D4 names it as the first answer if the doubled disk use becomes a problem. The layout allows it without a change of model: a blob may be stored as `<62 hex>.zst`, still named by the hash of the uncompressed bytes, and `readRaw` would look for both names. Until then `collectRaw` leaves such names alone like any name it does not know.

## 9. What is written when

Every step below is either one file operation or one transaction. The right-hand column says what is on disk if the process is killed just after the step, and what the next start does about it.

### Putting a file in place

Used for direct files, localized pages and moves.

1. Create the parent folders.
2. If something is already at the path: a folder there is an error (`write-failed`). A file whose name on disk is spelled differently from the wanted name (found with `realpath`) is deleted first; `naming.md`, section 9, explains why.
3. Rename the part file to the path. A rename replaces an existing file in one step, so a reader sees the old file or the new one, never a part of either.
4. On Windows a rename can fail with `EPERM`, `EBUSY` or `EACCES` while another program has the file open. Try again up to 10 times with waits that grow from 10 ms to 500 ms. After that it is an error.

### A. A direct file

| Step | What happens | If killed after it |
|---|---|---|
| A1 | `claimNext` commits `due = fetching`. | The row is `fetching`. The next start makes it waiting again. |
| A2 | The request is sent and the headers arrive. The engine chooses the sink `mirror` and calls `openBody`. | As A1. The request is made again. |
| A3 | The decoded body is written to `_slurpo/_tmp/<n>.part`. The store hashes and counts the bytes as they pass. | As A1. The part file is deleted at the next start. |
| A4 | `end()` closes the part file. The HTTP client has checked that the body is complete. | As A3. |
| A5 | `claimPaths`: if the URL holds no path, naming's claim writes `paths`, `urls.path` and any `moves`. One transaction. | The row is `fetching` and holds a path and no copy. It is fetched again and uses the same path. Moves left over are carried out at the next start. |
| A6 | `runMoves` (inside `claimPaths`). | As A5. |
| A7 | `save` puts the part file in place at the path. | The file is complete at its path. The row holds no copy, so nothing lists it. The URL is fetched again and writes the same path again. |
| A8 | `save` commits `state = saved`, `due = NULL`, the copy columns, `outcome`, `status`, `attempts`, `run`. | Done. |

### B. A document

| Step | What happens | If killed after it |
|---|---|---|
| B1 to B4 | As A1 to A4, with the sink `raw` and the part file in `raw/tmp/`. | As A1 to A4. |
| B5 | `end()` publishes the blob (section 8). | A blob without a row. The URL is fetched again; if the content is the same the blob is reused, and if not `collectRaw` removes it. |
| B6 | The engine reads the bytes back with `readRaw`, detects the character set, extracts the links and decides each discovery. It notes the position and kinds of the row it decided with (`basis`). Nothing is written. | As B5. |
| B7 | `claimPaths`, as A5 and A6. The path is where the localizer will write the page. | As A5. |
| B8 | `save` commits, in **one transaction**: everything of A8 with `store = 2`; every target merged as a discovery (section 5); the document's link rows, replacing any old ones; `links_key`. No file is written. | Done. The page, its links and what they led to are all recorded, or none of them is. |
| B9 | Later, in the localize pass, `writeLocalized`: if the SHA-256 of the new bytes equals `out_hash` and the file is there with `out_size`, nothing is written. Otherwise the bytes go to a part file, the part file is put in place, and one transaction sets `out_hash`, `out_size` and `localized_at`. | Between the rename and the transaction: the file is newer than the row. The next pass makes the same bytes, sees another `out_hash`, writes them again and records them. |

- B8 is what `urls-and-rules.md` asks for: an answer, its links and its discoveries in one transaction. A page is never recorded as saved while its links are missing, so no link is lost when the page is not fetched again.
- Step B9 leaves an unchanged page untouched, modification time included.
- `recordLinks` does the link part of B8 alone, for a document that is already saved. It is only needed when `links_key` changes. The bytes come from the raw store.

### C. Other outcomes

| Outcome | Call | One transaction writes |
|---|---|---|
| Redirect | `redirected` | The target, merged as a discovery, and transition 9 on the source. |
| A sitemap was read | `done`, with its entries as `doc` | Every entry merged as a discovery, the link rows from the sitemap to them, and transition 8. |
| 204 or 205 | `done` | Transition 8. |
| Failure | `failed` | Transition 11 or 12. |
| Decided late | `blocked`, `skipped` | Transition 13. |
| The other scheme holds the file | `alias` | Transition 10. |
| `robots.txt` was read | `putRobots` | The `robots` row. |

Killed before the transaction: the row is still `fetching` and the URL is asked again.

### The argument

- **Nothing is recorded early.** The only steps that say "a copy is held" are A8, B8 and the transaction of B9. Each comes after the rename that put the bytes at their final name. There is no step after which a row describes a file that is absent or partial.
- **Nothing partial is visible.** Bytes reach a final name only by rename. Part files live in two folders that are emptied at every start.
- **Nothing is half recorded.** An answer and all that follows from it are one transaction.
- **What a kill costs.** The URLs that were `fetching`: those in flight, at most `connections` of them (4 by default), and those waiting for a retry. Their requests are made again.
- **What a kill leaves behind.** Part files, blobs without rows, and files at a held path without a copy. The first are deleted at start, the second by `collectRaw`, the third are overwritten when the URL is fetched again or deleted when it ends another way (section 6).

### `fsync`

Slurpo does not call `fsync` on the files it writes, and the database runs with `synchronous = NORMAL`. The two cases differ:

| Event | What holds |
|---|---|
| The process dies (`kill -9`, a crash, the out-of-memory killer) | Everything above, in full. The operating system still has every written byte, every rename and every committed transaction, and brings them to disk. |
| The machine loses power or the operating system crashes | The database is not damaged: that is what WAL mode guarantees at this setting. It may have lost its last commits, and the disk may have lost the last files. The check in section 10 finds rows that claim more than the disk has, and puts those URLs back in the queue. |

The reason is cost. On the development Mac, writing and renaming a 20 KB file took 0.1 ms without `fsync` and 5 ms with it, because Node's `fsync` on macOS is a full flush of the drive. A mirror is tens of thousands of small files, and every byte in it can be fetched again. Paying 50 times more per file to protect a few minutes of work against a power cut is the wrong trade.

## 10. Starting and ending a run

### `openSiteStore`

1. Take the writer lock (section 11). If it is held, wait up to `waitMs`, then throw `StoreBusyError`.
2. With `fresh`, delete `sites/<site>/`.
3. If `crawl.db` does not exist, delete any `crawl.db-wal` and `crawl.db-shm` left beside it, create the folders, create the database with the settings of section 14 and the schema of section 4, and write the `meta` rows.
4. If it exists, check `application_id` and `schema_version`, and migrate if needed (section 15).

### `startRun`

In this order:

1. **Did the last run die?** It did if a row of `runs` has no `ended_at` and no `outcome`. Mark it `died`, set `meta.raw_garbage`, and remember it for the result.
2. If it died, run `PRAGMA quick_check`. Anything but `ok` is a `StoreCorruptError`. E5 measured 0.84 to 0.99 s on the full database of 472 to 492 MB, with the file in the operating system's cache.
3. Delete everything in `raw/tmp/` and `<output>/_slurpo/_tmp/`.
4. `runMoves`.
5. Transition 19: `UPDATE urls SET due = 1 WHERE due = 2`.
6. If the last run died, **check recent copies** (below).
7. **Check that the copies are there** (below), with the scope `sample`.
8. Insert the new row of `runs`.

The result tells the engine what was found, so it can say so: "the last run (pid 4711, started 02:17) did not end; 4 URLs are fetched again".

### Checking recent copies

After a run that died, some rows may describe more than the disk holds. That takes a power cut in phase 2. From phase 3 a plain kill can do it too, when a file is replaced and the process dies before the row is updated.

1. Let T be the latest `fetched_at` or `localized_at` in the database.
2. For every row with a copy whose `fetched_at` is within 10 minutes before T, and for every row that was `fetching` in step 5 and holds a copy: compute the SHA-256 of its file (`store = 1`) or blob (`store = 2`) and compare it with `hash`. Missing or different: transition 20.
3. For every document whose `localized_at` is within 10 minutes before T: compare the file in the mirror with `out_hash`. Missing or different: clear `out_hash`, `out_size` and `localized_at`. The next localize pass writes it again.

Operating systems write changed data to disk within about half a minute. Ten minutes is a wide margin, and at a polite pace it is a few hundred files.

### Checking that the copies are there

The database and the mirror can part ways without any crash: the state folder is restored from a cache into an empty workspace, or someone deletes the mirror.

| Scope | What it does |
|---|---|
| `sample` | If the output folder is missing or has no host folder: every direct file is missing, so transition 20 for every row with `store = 1`, and `out_hash`, `out_size`, `localized_at` cleared for every document. No file is looked at. Otherwise look at 32 rows that hold a copy, spread evenly over the `id` range: the file for a direct file, the blob and, if `out_hash` is set, the page for a document. If all are there, stop. If any is missing, go on with `all`. |
| `all` | Page through every row that holds a copy and look for its file or blob and its size, without hashing. Missing or another size: transition 20 for a direct file or a blob; cleared `out_hash` for a page. |

`startRun` uses `sample`. A command may call `verifyCopies("all")` when asked to; which command offers that is not decided here. The engine reports the count: "1,204 files are missing from the mirror and are fetched again".

Transition 20 clears the validators. A conditional request for a file Slurpo no longer has could be answered with 304 and no bytes.

### When the two folders disagree

| State folder | Mirror | What a mirror run does |
|---|---|---|
| No database | Empty | An ordinary first run. |
| No database | Has files from an earlier mirror | An ordinary first run. Existing files are not read and not trusted. Each is replaced, by rename, when its URL is saved again. Naming is a function of the URLs, so the same content gives the same paths. A file whose URL is no longer saved stays where it is; Slurpo never deletes a file it has no row for, except at a path it is itself giving up. |
| Database | Missing or empty | Direct files are fetched again. Documents are written again from the raw store without a request. |
| Database | Some files gone | Found by `sample` if many are gone, by `all` in any case. Those URLs are fetched again. |
| Database, but `raw/` is gone | Any | The same checks find the missing blobs. Those documents are fetched again. |
| Database damaged | Any | `StoreCorruptError`. Nothing is changed. `--fresh` starts over. |
| Database from a newer Slurpo | Any | `StoreVersionError`. Nothing is changed. |

This is the sense in which "a crawl must also be correct when the state folder is empty": the result is a complete, correct mirror, at the price of fetching again. Slurpo does not adopt files it finds, because a page in the mirror is a rewritten page and says nothing certain about what the server sent.

### `endRun` and `close`

`endRun` sets `ended_at`, `outcome` and `finished` in one transaction, and with `crawlFinished` also `meta.fixed_through`. Then it removes `_slurpo/_tmp/`, and `_slurpo/` too if that is now empty, and runs a truncating checkpoint (section 14).

The engine passes `crawlFinished: true` when the queue ran empty or `limits.max_files` ended the crawl, and false when an anchor host was closed, the user stopped the run, or a login or a block ended it. `engine.md`, section 3, has the exact test.

`close` closes the database and releases the lock. A process that exits without `endRun` leaves a run that the next `startRun` marks `died`. Exit codes 130 and 143 of the plan are orderly ends: the engine calls `release` for what is in flight and then `endRun({ outcome: "stopped", crawlFinished: false })`.

## 11. One writer, many readers

### The writer lock

Only one process may write a site's state. The lock is the file `locks/site.<site>.lock` in the state folder. It is an empty SQLite database, opened in the default rollback mode, on which the writer runs `BEGIN EXCLUSIVE` and never commits. The connection stays open for the life of the store.

- SQLite takes an operating-system lock on the file. A second process that tries `BEGIN EXCLUSIVE` with a busy timeout of 0 gets `SQLITE_BUSY` at once.
- The operating system drops the lock when the process ends, however it ends. **The lock cannot go stale.** There is no process id to check, no host name to compare and no timeout to guess. A small check on the development Mac confirmed both halves: the second process was refused, and got the lock right after the first was killed with `kill -9`.
- It needs no native add-on and works the same on Windows, macOS and Linux.
- It lives outside `sites/<site>/` so that `--fresh` can delete that folder while holding it.

Who holds the lock is not written in the lock file. It is the row of `runs` that has not ended: its `pid`, `hostname` and `started_at`.

`slurpo mirror`, `slurpo get` and `slurpo localize` are writers. Named locks for routines, and waiting with `lock_wait`, are phase 5; `waitMs` is the hook for the wait.

### Readers

`slurpo status`, `slurpo report`, tools that only list files, and later the desktop app open the database through `openSiteReader`: a read-only connection with `PRAGMA query_only = ON` and a busy timeout of 5 seconds. They do not take the lock.

| Rule | Why |
|---|---|
| A reader never blocks the writer, and the writer never blocks a reader. | WAL mode: readers see the last committed state while a write goes on. In E5 no read and no write failed with a busy error in any run. |
| A reader must not expect two pages to be from the same moment. | The writer commits between them. For a report that is fine. |

`writerActive()` tells a reader whether a run is going: it tries the lock with no wait and lets go at once. Busy means a writer is alive. If the lock is free and a row of `runs` has not ended, the last run died.

`slurpo serve` reads files from the mirror and needs no database.

### Rules for every reader

A reader cannot block the writer, but it can hurt it in one way: while a read transaction is open, SQLite cannot reuse the WAL file, and the file grows. E5 saw it reach 4 to 12 GB within minutes beside a writer at full speed, on a disk that was 99% full. No setting prevents that (section 14). So these rules bind every reader: `slurpo status`, `slurpo report`, the file index for tools, the desktop app later, and any code that opens `crawl.db` read-only. `SiteReader` obeys them by its construction, and nothing reads the database around it.

| # | Rule | Number | From E5 |
|---|---|---|---|
| 1 | **No read transaction outlives one call.** A call is one statement in autocommit, or a few statements in one read transaction that ends before the call returns. Nothing is open across two pages, across an `await`, or while the caller waits for a person or a tool. | – | One read transaction held for 20 s let the WAL grow to 4,070 to 5,448 MB, whatever the checkpoint settings. |
| 2 | **No iterator leaves the store.** Every call returns its rows as an array (`all()`), never a statement that is still stepping (`iterate()`). An open iterator is an open read transaction. | – | The same. |
| 3 | **Lists are read in pages by key.** Each page asks for `id > ?` (or the next key of the index it reads) with a `LIMIT`. `OFFSET` is never used: its cost grows with the page number. | At most **1,000 rows** a page | A page of 1,000 files: 1.4 ms at the median, 1.9 ms at the 99th percentile. The first 1,000 pages that link to the most linked target: 0.13 ms. Reading all 470,000 of them at once took 260 ms idle, 4,558 ms in the worst run beside a writer, and 1,287 MB of memory. |
| 4 | **A statement is one of three kinds**, and nothing else is allowed: a lookup by key (`url`, `id`, folded path); a page of an index, as in rule 3; or a page with a filter that no index serves, which may read on to the end of the table it pages through. No statement sorts, joins `links` without a key on it, or groups a whole table. | The third kind is at most one pass over `urls`: **150 ms on an idle database of 500,000 URLs**, and **1 s beside a writer at a crawl's pace** | A pass over `urls`: 91 ms at the median and 129 ms at the 99th percentile, idle. Beside a writer at 20 URLs a second the longest read of any kind was 549 ms. Lookups: at most 0.142 ms at the 99th percentile. |
| 5 | **A reader that asks in a loop rests.** After each page or each lookup of a loop it yields for at least 10 ms before the next. | **10 ms** | With 10 ms rests the WAL stayed at or below 62 MB beside a writer at full speed and 8.5 MB at a crawl's pace. Without rests it reached 590 MB and 101 MB. |
| 6 | **Counts are read from `counts`**, never by counting rows of `urls` by state. | One read of ten rows | See "Counts" below. |

Calls of the third kind in rule 4 are `urls` with a `state`, `reason` or `outcome` filter, and `files` with `mediaTypes`. A filter that matches little makes one page read far, but reading a whole list this way is still one pass in total, because each page starts where the last one stopped. If a site ten times larger makes one such page too slow, the cure is to bound the range of `id` a single call may read and to return the place it stopped at. That is not built.

### Counts

`counts()` is the one question a program asks again and again while a run writes: a status line, a progress bar, the desktop app. Answered by a scan, it is the slowest reader call there is, it grows with the site, and it is the call E5 saw take close to 2 s. So the numbers are kept.

- **Who writes.** The store, in the same transaction as the change. A save moves one from `new` to `saved`, adds one to `copies`, and adds one to `new`, `blocked` or `skipped` for each URL the page made known. The store gathers these during the transaction and writes each row of `counts` that changed once, just before the commit: at most ten small updates, on one page of the database.
- **Statements that change many rows at once.** `resetPositions`, `failWaiting`, `requeueBlocked`, and transition 20 when a whole mirror is missing. They set the counts from the numbers their statements report, or, where those do not say enough, from one scan inside their transaction (91 ms on 500,000 rows).
- **They cannot drift.** A count and the rows it counts change in one transaction, so a kill leaves both or neither. Invariant 11 says they agree, and `checkIntegrity` compares them with a scan after every test.
- **What it costs.** In a small check on the development Mac (300,000 rows, three transactions a URL as in E5's final pattern, 30,000 saves, run twice): 1,615 and 1,644 saves a second without the counts, 1,533 and 1,555 with them, about 5%. Reading the ten rows took 0.004 ms. The same numbers by a scan took 43 ms at the median and 58 ms at most on those 336,000 rows.
- **`waiting` and `fetching`** are not kept. They are counted in the index `urls_due`, which holds only rows with work to do: 2.5 ms at the median and 4.1 ms at the 99th percentile for 100,000 waiting URLs (E5). Keeping them would add two updates to every claim, the smallest and most frequent transaction.

The alternative was to leave the counts as a scan with a stated cost. That is simpler and costs the writer nothing, and it would meet the mark of 1 s at a crawl's pace on 500,000 URLs. It was not chosen because the cost falls on the wrong side: a scan charges every reader, every time, more on a larger site and most when the writer is busy, while the kept counts charge the writer 5% of a rate that is already 50 times what a crawl of 20 hosts needs.

### One process, one connection

Inside the writer there is one connection and no worker thread. Every store call runs to its end before the next starts. Transactions begin with `BEGIN IMMEDIATE`.

## 12. Memory and the frontier

Nothing in the store or the frontier grows with the size of the site.

| Held in memory | Bound |
|---|---|
| SQLite's page cache | 64 MiB. The writer's peak memory in E5 was 312 MB, with its synthetic data included. |
| Prepared statements | A fixed set |
| Open hosts in the frontier | 256 |
| Hosts and origins closed in this run | One short entry each. A host is closed only after repeated failures (`urls-and-rules.md`, section 11). |
| Fetch jobs in flight | `connections`, 4 by default |
| Fetch jobs waiting for a retry | Small: a host is closed after five URLs in a row run out of attempts |
| One file being extracted or localized, and its links | One at a time per job |
| A page of any list | 1,000 rows |

### How the frontier reads the queue

The frontier holds **hosts**, not URLs. For each open host it keeps: the host row, how many fetches are in flight, the time of the next allowed request, and what it needs of `robots.txt`.

1. **Opening hosts.** `nextHosts(after, limit)` returns hosts that have waiting URLs, with `id` greater than `after`, in `id` order. The frontier calls it to fill its set up to 256 hosts, moving `after` forward and starting again from 0 at the end, so every host gets its turn. Each host found costs one seek in `urls_due`:

   ```sql
   SELECT min(host_id) FROM urls WHERE due = 1 AND host_id > ?;
   ```

2. **Pacing is a clock, not a query.** A host is **ready** when it has fewer than `per_host.connections` fetches in flight (1 by default) and its next-request time has come: the delay of `urls-and-rules.md` after the start of its last request, or later after a `Retry-After` or a stored `not_before`. The frontier keeps one timer for the earliest such time.

3. **Taking a URL.** When the site has a free connection, the frontier calls `claimNext(ready)` with the ids of the hosts that are ready. For each of them the store reads the head of its queue:

   ```sql
   SELECT id, ((kinds & 2) = 0) AS page_only, depth
   FROM urls
   WHERE due = 1 AND host_id = ?
   ORDER BY ((kinds & 2) = 0), depth, id
   LIMIT 1;
   ```

   It takes the smallest head by (`page_only`, `depth`, `id`) and marks it in the same transaction:

   ```sql
   UPDATE urls SET due = 2 WHERE id = ? AND due = 1 RETURNING *;
   ```

   Each head is one seek in `urls_due`, whose columns are in exactly this order. There is no time in the condition and nothing to sort. The cost depends on the number of ready hosts, not on the length of the queue. E5 measured it on 100,000 waiting URLs: 0.0021 ms for a head at the median, 0.024 ms for a claim with one ready host and 0.045 ms with twenty (0.24 ms at the 99th percentile).

4. **Order.** This gives the order of `urls-and-rules.md`, section 3: needed files first, then by depth, then in the order of discovery, among the open hosts that may be asked now. Within a host the order is exact. A host that is not open waits for a place, so with more than 256 hosts waiting, a needed file on such a host can wait behind pages of open hosts. Every host gets a place in the end, because step 5 frees one whenever an open host runs dry, and `nextHosts` goes round all hosts in `id` order. That is all `urls-and-rules.md` needs for its claim that the set of fetched URLs does not depend on the order.

5. **Dropping hosts.** When a host has nothing waiting and nothing in flight, the frontier drops it from its set. If URLs for it appear later, `nextHosts` finds it again. This is not the "closed host" of `urls-and-rules.md`, section 11, which the engine remembers for the run. A closed host is never given a place: `nextHosts` still returns it while its URLs wait, and the frontier passes over it. For a closed host that is not an anchor host, `failWaiting` ends its waiting URLs, so it stops being returned.

6. **The end.** The crawl is over and finished when `hasWork()` is false and `nextRedo` and `documentsToExtract` return nothing, or when `limits.max_files` is reached and nothing is in flight. It is over and not finished when the only URLs still waiting are on closed anchor hosts.

A URL whose request failed in a way that is retried inside the run stays `fetching` while it waits. The fetch job holds it and gives the host's connection back, so other URLs of the host go on.

`robots.txt` is read when the first URL of an origin comes up. A URL that `robots.txt` forbids is taken with `claimNext` and ended with `blocked`, without a request.

Start URLs and sitemaps do not go through this order. `urls-and-rules.md` reads them first, and the engine takes each with `claim(id)`.

## 13. The file index

`slurpo report --files` (phase 3), tools (phase 6) and `attach` (phase 7) read one thing: the view `files`. Each row is one file that is in the mirror now. Readers obey the rules of section 11.

```sql
SELECT url_id, url, kinds, media_type, charset, path, hash, size,
       store, source_hash, source_size, fetched_at, localized_at
FROM files
WHERE url_id > ?
ORDER BY url_id
LIMIT ?;
```

```ts
interface FileRow {
  urlId: UrlId; url: string; kinds: number;
  mediaType: string | null; charset: string | null;
  path: string;                       // relative to the output folder, with `/`
  hash: Sha256; size: number;         // of the file in the mirror
  document: boolean;                  // store = 2
  sourceHash: Sha256; sourceSize: number;   // of the bytes the server sent
  fetchedAt: Millis; localizedAt: Millis | null;
}
```

| Column | For a direct file | For a document |
|---|---|---|
| `hash`, `size` | The file in the mirror, which is what the server sent. | The localized file in the mirror. |
| `source_hash`, `source_size` | The same values. | The original bytes in the raw store. |

- A document is listed only once the localizer has written it. A twin that is shown as another page has no file and is not listed.
- A URL whose file is waiting to be moved is not listed until the move is done.
- The view does not look at `state`. From phase 3 a URL whose last check failed still has its file, and is still listed.
- `files({ mediaTypes })` adds `AND media_type IN (…)`. Path patterns such as `**/_generated/**` are matched by the caller on the rows it gets. The view is read in `id` order, a page at a time; reading all of it is one pass over the index `urls_files`.
- A tool that should run again when a page's content changes, but not when only its links were rewritten, keys its skip rule on `source_hash`. One that works on the page as it looks offline, such as a screenshot, keys on `hash`. The tool contract of phase 6 chooses.
- Other indexes must key on `url_id`, not on `path`. A provisional path can still move (section 6).

Later phases that put other files into the mirror (section 16) replace this view in a migration, so readers keep one query.

### The index behind the view

**What was wrong.** The view used to read `urls` in `id` order and test each row. Before the localizer has written anything, no document passes the test, so one page read on to the end of the table. E5 measured 42 ms at the median for such a page on an idle database, and 3.9 s beside a writer at full speed. It was the long statement that let the WAL grow to gigabytes in E5's reader runs.

**The fix.** The partial index `urls_files` (section 4) holds exactly the rows the view lists, in `id` order. The view names it with `INDEXED BY`, so the plan cannot change without an error. A page now reads 1,000 entries of the index and their rows, whatever share of the site is localised. `media_type` is in the index so that a media-type filter is tested there, without a visit to the row.

The view's condition is `store = 1 OR out_hash IS NOT NULL`. The older condition also tested `path` and `hash`; invariants 4 and 7 make those tests always true. The condition must stay word for word the one of the index.

**The plan**, from `EXPLAIN QUERY PLAN` on the query at the top of this section, and the same with a media-type filter:

```
SEARCH u USING INDEX urls_files (id>?)
LIST SUBQUERY 3
SCAN moves
CREATE BLOOM FILTER
```

Before the fix the first line was `SEARCH u USING INTEGER PRIMARY KEY (rowid>?)`. The other three lines are the test on `moves`, a table that is nearly always empty.

**Measured** with a `node:sqlite` script on the development Mac (Node 24.24, SQLite 3.55): 500,000 rows of `urls` with URLs, paths and hashes of realistic length, 400,000 of them fetched and 100,000 waiting, a 64 MiB cache, 200 pages of 1,000 rows spread over the table for each line. Times are in milliseconds for one page. "Localised" is the share of documents that have `out_hash`.

| Data | Localised | Old view: median, 99th, longest | New view: median, 99th, longest |
|---|---|---|---|
| Every fetched URL is a document (the case E5 found) | 0% | 19.2, 65.1, 65.3 | 0.00, 0.00, 0.01 (nothing to list) |
| | 50% | 1.64, 20.7, 31.7 | 1.30, 1.90, 2.14 |
| | 100% | 1.38, 2.16, 2.49 | 1.42, 2.04, 3.24 |
| One fetched URL in five is a direct file (E5's mix) | 0% | 1.61, 3.98, 5.62 | 1.49, 1.99, 2.28 |
| | 50% | 1.59, 2.06, 2.36 | 1.50, 2.04, 2.11 |
| | 100% | 1.37, 2.36, 2.82 | 1.37, 1.87, 1.93 |

| With `mediaTypes`, new view, E5's mix, 100% localised | Median, 99th, longest |
|---|---|
| A type that most files have (`text/html`) | 1.47, 2.00, 2.04 |
| A type that no file has, so the page reads the whole index of 400,000 entries | 12.2, 24.9, 26.9 |

So a page of the file index costs 1.3 to 1.5 ms at the median and at most 3.3 ms in every case that has rows to list, and the slow case is gone. The old view's 19 ms for the first line is lower than E5's 42 ms: E5's database also held 5 million links, and its machine had other work. The shape is the same.

**What it costs.** The index was 9.6 to 10.1 MB for 400,000 files, beside 147 to 152 MB for `urls`. Building it on the full table took 0.1 s. A save gets one more index entry for a direct file, and `writeLocalized` one for a document. In the check described in section 11 ("Counts") the save rate did not change within the noise (1,623 and 1,328 saves a second without the index, 1,644 and 1,615 with it). Setting `out_hash` alone, one transaction a document, fell from about 34,000 to about 19,500 documents a second, which is still more than a hundred times what the localize pass can parse.

These checks ran on one idle machine, with `urls` alone. The marks of section 14 repeat them in the nightly benchmark on the full schema and beside a writer.

## 14. Database settings, transactions and checkpoints

### Settings

Set on every connection unless marked "once", which is stored in the file.

| Setting | Value | Why |
|---|---|---|
| `application_id` (once) | `0x534C5550`, the letters `SLUP` | So that a wrong file is refused. |
| `page_size` (once) | 4096, SQLite's default | – |
| `journal_mode` (once) | `WAL` | Decision D5. Readers and the writer do not block each other. |
| `synchronous` | `NORMAL` | No `fsync` per commit. Safe against a process kill; see `fsync` in section 9. E5: 40 kills on this setting, no damage and no acknowledged save lost. `FULL` would cut the save rate by a third (1,187 to 810 a second at a fifth of the size). Power loss was not tested. |
| `checkpoint_fullfsync` | `ON` | On macOS a checkpoint then flushes the drive for real, so the database file itself survives a power cut. No effect elsewhere. It is not rare: a saved URL writes about 30 WAL frames, so at 20 saves a second SQLite checkpoints about every 2 s. E5 measured 9 to 36 ms a checkpoint with it and 0.5 to 28 ms without, which is 1 to 2% of the time at that pace. At full speed it is the largest single cost (1,077 saves a second with it, 2,006 without). It stays on, because a crawl never runs at full speed. |
| `busy_timeout` | 5000 ms | For the rare moments a connection must wait. No call failed with a busy error in any E5 run. The checkpoints of "Keeping the WAL small" set a shorter one for their own call. |
| `cache_size` | `-65536`, 64 MiB | Lookups by URL jump around a large index. E5: lookups at most 0.142 ms at the 99th percentile; writer peak 312 MB, inside the 500 MB limit of the nightly test. E5 did not show a gain over the default 2 MiB in this write pattern, and did in batches. |
| `wal_autocheckpoint` | 1000 pages, about 4 MB | SQLite's default. E5: the WAL stayed at or below 20.3 MB with the writer alone. Larger values only gave a larger WAL. |
| `journal_size_limit` | 67108864, 64 MiB | Shrinks the WAL file after it grew: E5 saw it bring 4 to 5 GB back to 67.1 MB. It acts only after the fact and bounds nothing while a reader holds on. |
| `foreign_keys` | `OFF` | Section 4. |
| `query_only` | `ON` for readers | A reader cannot write by mistake. |

### Transactions

- **One step, one transaction.** Each row of the tables in section 9 that names a transaction is exactly one. A saved URL costs three small transactions: the claim of the URL, the claim of the path, and the save.
- **Nothing is batched across URLs.** After a kill, every URL in an open batch would have to be fetched again, and "at most the URLs in flight" would no longer hold. E5 measured the price: 1,077 saved URLs a second in this pattern (1,346 URL inserts a second), where batches of 1,000 rows on the same schema gave 2,956 inserts. An earlier small check here had suggested 13,000 claim-and-save pairs a second; that was wrong by a factor of twelve, because its saves wrote no link rows. The price is accepted: see "Decision D5 after E5" below. If bulk work without a network ever needs more, such as reading the links of every document again, it may batch at least 1,000 rows, because nothing there has to be fetched again after a kill.
- **A transaction is as large as one answer.** A page with 150 links writes about 300 rows. The largest case is a sitemap of 50,000 entries, the limit `urls-and-rules.md` sets per file: about 100,000 rows in one transaction, during which the process does nothing else. E5 measured 1.30 to 1.42 s when every URL is new and 0.60 to 0.63 s when all are known, with a WAL of 73.9 MB and 23.2 MB. It only makes pacing gaps longer, never shorter.
- Every write transaction starts with `BEGIN IMMEDIATE`.

### Checkpoints

A checkpoint copies the WAL file into `crawl.db` and is the moment the database flushes to disk.

| When | Kind | Notes |
|---|---|---|
| Every 1,000 WAL pages | SQLite's own, passive | Never waits for a reader. About every 2 s at 20 saves a second, 9 to 36 ms each (E5). With the writer alone it keeps the WAL at or below 20.3 MB. |
| Every 60 seconds of a run, if anything was written since the last one | `PRAGMA wal_checkpoint(PASSIVE)` | For a slow crawl only. Site A saves one URL every 3 s, about 10 frames a second, so SQLite's own checkpoint would come every 100 s or so. This bounds what a power cut can lose to about a minute. **It does not bound the WAL.** E5 showed that: with this timer as the only rule the file reached 590 MB beside a reader that never rests, and 4 to 12 GB beside long read statements. |
| When the WAL file is over a limit | `PRAGMA wal_checkpoint(TRUNCATE)` | The next subsection. |
| `endRun` | `PRAGMA wal_checkpoint(TRUNCATE)` | Leaves one tidy file. If a reader is in the way for 5 seconds, it is skipped; the next run does it. |

### Keeping the WAL small

**The problem.** SQLite can only start the WAL file again from its beginning at a moment when no reader is using it. A reader that asks without a rest leaves few such moments, and a read transaction that stays open leaves none. Until then every write makes the file longer. No setting bounds this: E5 tried `wal_autocheckpoint` from 1,000 to 10,000 and `journal_size_limit` on and off, and one read transaction held for 20 s gave 4,070 to 5,448 MB every time. With long read statements back to back the file reached 12,256 MB, on a disk with 11 to 15 GB free.

Two things keep it small. Readers obey the rules of section 11, so a moment without a reader comes many times a second. And the writer obeys the rule below, so that a reader that breaks those rules, or a program that Slurpo does not know, can slow a run down or stop it, but can never fill the disk.

**The measure** is the size of the file `crawl.db-wal`, read with one `stat` call. `walCheck()` reads it at most once a second, and between two readings answers what it answered last. The engine calls `walCheck()` after every unit of work that writes: each answer in the crawl loop, each row of the work list when links are decided again, each document whose links are read again, and each document of the localize pass.

| The file is | `level` | What the store does in `walCheck` | What the engine does |
|---|---|---|---|
| At most 128 MiB (134,217,728 bytes) | `ok` | Nothing. | Goes on. |
| Above 128 MiB, at most 512 MiB | `soft` | `wal_checkpoint(TRUNCATE)` with a busy timeout of 100 ms. If no reader is in the way the file is cut to nothing. If one is, the call gives up after 100 ms and is tried again at the next reading, a second later. | Goes on. The writer loses at most a tenth of its time to these tries. |
| Above 512 MiB (536,870,912 bytes) | `hard` | `wal_checkpoint(TRUNCATE)` with a busy timeout of 1 s, at every reading. | **Takes no new URL** and starts no new document. Fetch jobs in flight finish and are recorded. It sends one `store` event that says why it is waiting (`engine.md`, section 4.5), sleeps a second, and asks again. |
| Back at or below 128 MiB | `ok` | – | Goes on, and sends a `store` event that says how long it waited. |
| Still above 512 MiB after 10 minutes of waiting | `hard` | – | Gives up with `StoreWalError`: the fetch jobs are given back with `release`, the run ends with `endRun({ outcome: "failed", crawlFinished: false })`, and the command exits with 1. The message gives the size and says that another program holds `crawl.db` open. |

After a truncating checkpoint that succeeds the file is empty, so "back under the limit" is seen at the next reading. `level` is judged from the size after the try.

**Why these numbers.** All figures are E5's.

| Number | Reason |
|---|---|
| 128 MiB | It must lie above every size a healthy run reaches, or the writer would checkpoint for nothing. Those sizes are: 20.3 MB with the writer alone; 67.1 MB, the size `journal_size_limit` leaves the file at after it once grew; 73.9 MB after one sitemap of 50,000 new URLs, the largest single transaction; and 101 MB, the most seen at a crawl's pace beside a reader that never rests. E5's own trial used 70 MB, just above the resting size of 67.1 MB, and so fired 103 times in 150 s. |
| 512 MiB | Four times the soft limit. At 20 saves a second the WAL grows by about 2.4 MB a second (30 frames of 4 KiB a save), so the way from 128 to 512 MiB takes about 160 s and 160 tries; at 256 saves a second, the most the frontier can ask for, 12 s. With a size rule looked at after every URL, E5 held the file to 108 to 199 MB even at full speed beside a reader that never rests. So 512 MiB is reached only when something truly holds a read transaction open. |
| What the disk can lose | 512 MiB (537 MB), plus what is written between two readings a second apart (2.4 MB at 20 saves a second, 31 MB at 256), plus what the jobs in flight still write: about 0.12 MB for a page, 73.9 MB for the largest sitemap. About 650 MB in all, where E5 saw 4 to 12 GB without the rule. |
| 100 ms at `soft` | A try that waits blocks the whole process. In a check on the development Mac, a truncating checkpoint with a 1 s timeout beside a held read transaction came back busy after 1.1 s every time, so with a try each second the writer barely moved. E5 saw the same as writer stalls of up to 1.19 s and a save rate of 96 to 352 a second. At `soft` the crawl should go on, so the wait is a tenth of that. |
| 1 s at `hard` | The engine is waiting anyway, and a longer wait catches a short gap between two reads. One second is the timeout E5 measured; a longer one would keep the process deaf to a stop signal. |
| 10 minutes | A reader that obeys section 11 holds nothing for longer than a second. Copying a database of 500 MB with a backup tool takes seconds. Ten minutes is 600 tries. Waiting longer would only hide a stuck program from a run that nobody is watching. Nothing is lost by giving up: every row is true, and the next run continues. |

In the same check, the first try after the reader let go succeeded and left a file of 0 bytes.

This rule was chosen from E5's tables and from that one check of its mechanics. It was not run as a whole. Mark 11 below makes the nightly benchmark do that.

### Decision D5 after E5

Decision D5 of the plan stands: Slurpo keeps `node:sqlite` and does not switch to `better-sqlite3`. Decided by the lead architect on 29 December 2026.

- E5's pass mark of 5,000 URL inserts a second was a stand-in for "the binding is fast enough", set with batched writes in mind. In batches the baseline passes it (5,960).
- This design writes one transaction per answer, for crash safety, and reaches 1,346 URL inserts and 1,077 saves a second.
- A crawl needs about 20 saves a second for 20 hosts, and 256 for the most hosts the frontier holds open.
- The costs E5 isolated are the transactions and `checkpoint_fullfsync`. Another binding to the same SQLite would pay both. `better-sqlite3` was not measured.
- **It is looked at again if a real crawl is bound by the store:** when the number of hosts with work times `connections` comes near 500 saves a second.

### What E5 confirmed

The ten values this document chose before E5 had numbers for them. `docs/experiments/e5.md` has the full tables.

| # | Value or change | Verdict | Measured |
|---|---|---|---|
| 1 | `synchronous = NORMAL` | Confirmed for a killed process. | 20 kills on this schema: 0 of 19,101 saved URLs lost, `integrity_check` and `quick_check` `ok` every time. |
| 2 | `cache_size` 64 MiB | Confirmed. | Lookups at most 0.142 ms at the 99th percentile. Writer peak 312 MB. |
| 3 | `wal_autocheckpoint` 1000, `journal_size_limit` 64 MiB | Confirmed. They do not bound the WAL while a reader holds on. | WAL at most 20.3 MB over the full build. |
| 4 | `checkpoint_fullfsync = ON` | Confirmed for a polite crawl. "A few checkpoints a minute" was wrong and is corrected above. | 9 to 36 ms a checkpoint; one about every 2 s at 20 saves a second. |
| 5 | `busy_timeout` 5000 ms | Confirmed. | No busy error in any run. |
| 6 | One transaction per answer, three per URL, none across URLs | Kept. It does not reach E5's mark of 5,000 inserts, which no longer applies: see "Decision D5 after E5" and mark 7 below. | 1,346 URL inserts and 1,077 saves a second. |
| 7 | One transaction of 50,000 discoveries and 50,000 link rows | Confirmed. | 1.30 to 1.42 s all new, 0.60 to 0.63 s all known. WAL 73.9 MB. |
| 8 | The 60-second checkpoint and `RESTART` over 64 MiB | Confirmed at a crawl's pace, not as a bound. Replaced by "Keeping the WAL small". The old text said `RESTART` makes readers wait; it is the writer that waits, up to about 1.15 s. | At 20 saves a second: WAL at most 20 MB, longest read 549 ms. At full speed: 590 MB, and up to 12,256 MB with long reads. |
| 9 | `quick_check` after a run that died | Confirmed. | 0.84 to 0.99 s on the full database. |
| 10 | The schema of section 4 | Confirmed, with a lower insert rate than the baseline. | Head query 0.0021 ms, claim with 20 ready hosts 0.045 ms (medians). File 472 MB against 396 MB. |

### Marks the store must meet

These replace the pass marks of E5 in the plan, which were set before the design. They are a **nightly benchmark** of work package 4 (`engine.md`, section 5), not unit tests: they need E5's data (500,000 URLs on 20 hosts, 5 million links, 100,000 URLs waiting) and minutes to run. `experiments/e5/` has the scripts to start from. A mark that fails on the nightly runner is a finding to look at, with the machine's load in mind, not a broken build.

| # | Mark | Value | E5, or the check named |
|---|---|---|---|
| 1 | A lookup by `url`, by `id` and by folded path, 99th percentile | Under 1 ms | 0.054, 0.0093 and 0.142 ms |
| 2 | The head of one host's queue, median | Under 0.02 ms | 0.0021 ms |
| 3 | A claim with 20 ready hosts, median and 99th percentile | Under 0.25 ms and under 2 ms | 0.045 and 0.24 ms |
| 4 | A page of 1,000 rows of the file index, with nothing localised, with half, and with everything; median and 99th percentile in each | Under 10 ms and under 50 ms | 1.3 to 1.5 ms and at most 2.0 ms (section 13). Before the fix: 42 ms at the median with nothing localised. |
| 5 | `counts()`, with 100,000 URLs waiting; median | Under 10 ms | 0.004 ms for the ten rows (section 11), and 2.5 ms to count the waiting URLs in `urls_due` (4.1 ms at the 99th percentile). By a scan it was 91 ms. |
| 6 | Any reader call while the writer saves 20 URLs a second: lookups, links out of a page, pages of files, `counts()`, and pages of `urls` with a filter, by a reader that never rests | None over 1 s | Longest read 549 ms |
| 7 | The save rate of the store alone, in the full pattern: claim, path, and save with links and their targets | At least 512 saves a second | 1,077. The floor is twice the 256 saves a second that the fullest frontier can ask for, and E5's figure is twice the floor. |
| 8 | One transaction for a sitemap of 50,000 new URLs | Under 3 s | 1.30 to 1.42 s |
| 9 | `quick_check` on the full database | Under 3 s | 0.84 to 0.99 s |
| 10 | Peak memory of the writer | Under 400 MB | 312 to 333 MB |
| 11 | The WAL rule, beside a reader that holds a read transaction for 60 s while the writer runs at full speed | The file never passes 768 MiB: the hard limit, and one second of writing at full speed, which is about 130 MB. The engine stops taking URLs, sends the event, and goes on within 5 s of the reader letting go. With a reader that never lets go and a give-up time shortened for the test, the run ends with `StoreWalError` and `checkIntegrity` finds nothing. | Not measured as a rule. Without it: 4,070 to 5,448 MB after 20 s. |
| 12 | `kill -9` at a random moment, 40 times | `integrity_check` is `ok`, no recorded save is lost, `counts` equal a scan | 80 kills, nothing lost |

### What E5 did not measure

Package 4's tests and this benchmark should not take these as covered.

| Not measured | What it means |
|---|---|
| The `basis` check in `save` | One more read of the row inside the save. E5's saves did not make it. |
| Reads of the raw store, link extraction, and files on disk | E5's writer made its data in memory. A real save also writes a part file, renames it, and for a document reads the blob back and parses it. Mark 7 is the store's share alone. |
| `moves` and `claimPaths` with a collision | Every path in E5 was free. |
| Deciding again: `redo`, `resetPositions`, `recordLinks` | The walk after a change of settings touches every row. Its time on 500,000 URLs is not known. |
| The three additions made after E5 | `urls_files`, `counts` and the WAL rule. Each has a small check on the development Mac, described in sections 11, 13 and here. None ran inside E5's full pattern or beside its readers. |
| More than one fetch job | E5's writer did one URL at a time. Jobs do not write at the same moment, but their transactions interleave. |
| Power loss, and a crash of the operating system | `kill -9` leaves the operating system running. Section 10's check of recent copies is untested against a real power cut. |
| Windows and Linux | One machine, macOS on APFS, a disk that was 99% full. `checkpoint_fullfsync` does nothing outside macOS, so rates there will differ, most likely upwards. |
| A cold file cache | Every file was in the operating system's cache. Opening, `quick_check` and the first lookups on a cold database of 500 MB are not known. |
| `better-sqlite3` | Not installed, not measured. |
| Spread between runs | Most configurations ran once, on a machine with other work. Figures can differ by tens of per cent. |

## 15. Schema version and migration

`meta.schema_version` is a whole number. This document describes version 1.

| The database is | A writer | A reader |
|---|---|---|
| The version the code expects | Opens it. | Opens it. |
| Older | Migrates it, then opens it. | Tries the writer lock without waiting. If it gets it, migrates, releases and opens. If not, stops with a message that another Slurpo is writing this site. |
| Newer | `StoreVersionError`. Nothing is changed. | The same. |
| Not a Slurpo database (`application_id` differs) | `StoreCorruptError`. | The same. |

Rules for migrations:

1. A migration is a function from version n to n + 1. They run in order.
2. Each runs in one transaction that also sets `schema_version`. SQLite rolls schema changes back with the transaction, so a kill leaves version n or n + 1 and nothing between.
3. A migration only adds where it can: a column with a default, a table, an index, a new view. Phase 3 is planned that way (section 16).
4. A migration never needs the network and never reads the mirror.
5. A released migration is never edited. A mistake is fixed by the next one.
6. From the first commit of phase 2 code, every change to the schema comes with a migration, also before the public release. Fetching site A again takes two days.
7. Tests keep one small database file per released version and check that it migrates to the current one and passes `checkIntegrity`.

`naming.version` and `rules.key` are not schema versions. They describe how the content was made, and their owners decide what a change means.

## 16. What later phases add

Each line is an added column, value, table or view. None changes a column of section 4.

### Phase 3: update, prune, back-off

| Addition | For |
|---|---|
| State 9, `gone` | A URL that held a copy and now answers 404 or 410. The copy and the path stay until `prune` removes the file. The migration adds a row `gone` to `counts`. |
| `urls.checked_at` | When the server last answered for this URL, a 304 included. `revisit` ages count from it. |
| `urls.checked_run`, `urls.changed_run`, `urls.first_run` | The run that last got an answer, the run that last replaced the copy, and the run that made the first copy. |
| `urls.gone_runs` | Runs in a row that answered 404 or 410. `prune` deletes at 2. |
| `hosts.delay_ms`, `not_before`, `backoffs` | Already in the table. Written through `setPace`. |
| Counters on `runs` | New, changed, unchanged, gone and failed, for `changed(<step>)`. |
| `urls.localize_key` | A fingerprint of everything a page's output depends on, so that an unchanged page is not even parsed. |
| The update rules | Phase 3, task 1: one table with a row for each combination of policy, previous state and server answer. It replaces the "asked again" column of section 5. |

**"Unchanged", "changed" and "new" are not states.** They say what one run found, and they are read from the stamps: a URL is new in run R when `first_run = R`, changed when `changed_run = R` and `first_run < R`, unchanged when `checked_run = R` and `changed_run < R`. A URL that changed last night is simply `saved` tonight. Storing these as states would mean resetting 40,000 rows at the start of every run.

What phase 3 can rely on from version 1:

- A saved URL is checked again by setting `due = 1` (a new transition from `saved`, null to `saved`, waiting). Its copy, its path and its place in the file index are untouched while it waits and while it is fetched.
- An outcome that is not a new copy (304, a failure, a redirect) leaves the copy columns as they are. `state` then says what the last answer was, and the copy columns still say what is on disk.
- A new copy replaces the file by rename (section 9). The row that was `fetching` is hashed again after a kill (section 10), so a file that was replaced just before the kill is not mistaken for the old one.
- **`revisit.pages` and `revisit.assets`.** `docs/spec/project-file.md` leaves it to this document whether stylesheets count as pages. They do not. `revisit.pages` covers URLs whose copy is HTML (`text/html`, `application/xhtml+xml`). `revisit.assets` covers every other saved file, stylesheets included. E1 found that stylesheets carry validators and answer 304, like images and unlike pages.

### Later

| Phase | Addition |
|---|---|
| 4 | Rendered pages are documents whose raw bytes are the page after scripts ran; a column says so. Files made from canvases and blobs get rows of their own and join the `files` view. |
| 6 | A table from `url_id`, tool and input hash to the derived file. |
| 7 | Files copied into `_slurpo/` are registered so that they join the `files` view and are cleaned up. |
| 9 | `save_error_pages`: a failed row may hold a copy; the view already allows it. `modify: none`: a document is saved as a direct file. `external_depth`: one more counter beside `depth`. |

## Departures from the plan

| Plan | Here | Why |
|---|---|---|
| Phase 2 acceptance: after `kill -9` and a second run, "the test website's request log shows no URL fetched twice". | No URL whose answer was recorded is requested again. The URLs in flight at the kill, at most `connections` of them, are requested twice. | A request that was sent but whose answer was not yet recorded cannot be told from one that was never answered. The test should allow that many repeats. |
| "Every file write is temp-file-then-rename. One lock per site." are phase 3 scope. | Both are built in phase 2. | Phase 2's own `kill -9` check cannot pass without the first, and two mirror runs on one site would corrupt each other without the second. |
| Phase 5: "A lock records process ID, start time and host name, and a stale lock is detected." | The site lock is an operating-system lock that cannot go stale. Process id, host name and start time are in `runs`, and the next run reports a run that died. | Stale-lock detection by process id fails in containers, where every run has a new host name and the same low process ids. Phase 5's check ("after `kill -9` of a lock holder, the next run reports a stale lock and proceeds") is met by the report of the dead run. |
| Phase 5 risk: locks on a network drive, with the host name as the safeguard. | The state folder must be on a local disk. | Decision D5 chose WAL mode, which does not work on a network share. |
| `raw/` holds HTML and CSS "exactly as the server sent them". | The body after `Content-Encoding` is undone, otherwise untouched. | Section 8. Compressed bytes can differ while the content is the same. |
| "The choice is recorded in the database so it never changes." | A path can change until a crawl has finished, as `naming.md` decided. The store supplies the pending moves that make such a change safe. | See `naming.md`, "Departures from the plan". |
| E5 measures the baseline schema. | The schema differs (decision 1 below). | E5 was run on both. Its figures for this schema are in section 14. |
| E5's pass: at least 5,000 URL inserts a second, or else use `better-sqlite3`. | 1,346 a second in this design. `node:sqlite` stays. The marks of section 14 take the place of E5's. | Section 14, "Decision D5 after E5". The plan records it. |

The first two rows were accepted in the review of the four specifications, and `docs/plan.md` now says the same. They stay here as the record of why.

## Settled with the sibling specifications

Nothing is in dispute. These points were settled in the review of the four specifications.

| With | Point | Outcome |
|---|---|---|
| `naming.md` | Its section 6 said: rename "if there is a file at the old path and none at the new one". Here: rename if the file at the old path has the recorded hash, replacing whatever is at the new path. | The rule here wins, and `naming.md` now states it. When the state folder was lost and the mirror kept, the new path can hold the previous mirror's file for the same URL. The old wording would have kept that file under the new hash, and let the winner overwrite the fresh one. The hash check gives the protection the "none at the new one" test was for: a replayed move does not carry off another URL's file. |
| `naming.md` | It keys its facts by naming id. Here the holder's row carries them and the other scheme is an alias (section 7). | The results are the same. `naming.md` names the mechanism. |
| `naming.md` | Its section 7 says the path is stored "before the file is written". | That is step A5 before A7. The URL is recorded as saved only in A8. |
| `urls-and-rules.md` | Its section 3 wanted the queue order among all hosts that may be asked now. Here it holds among the open hosts, at most 256 at a time. | Bounded memory wins. Keeping every host with work in memory would let memory grow with the site when `scope: any` or `assets: anywhere` meets thousands of hosts. `urls-and-rules.md` now states the order as section 12 delivers it. Its claim that the set of fetched URLs does not depend on the order needs only that every host gets its turn, which section 12 gives. |
| `urls-and-rules.md` | Its codes `too-deep`, `needed-chain`, `redirect-limit` and `repeated-segments` are "blocked" there and `skipped` here. | Both stand, because the plan tells a limit from a rule. Nothing depends on the difference except the word a report prints. |
| `urls-and-rules.md` | "Only this URL waits" for a retry. | Met by keeping the row `fetching` while the fetch job waits. A kill then costs that URL one more request. |
| `urls-and-rules.md` | Counts of links that did not normalise. | Not stored in phase 2. They are in the run's summary. |
| `urls-and-rules.md` | "Alias record" for a redirect. | It says redirect record now. Here that is a row in the state `redirected`; `alias` is the two-scheme pointer only. |
| `urls-and-rules.md` | The page of a blocked discovery, which its tie rule and "found on" need. | `via_id` is now kept for rows that were never allowed, and replaced with the reason. |
| `localize.md` | The localizer needs the rival of the document it is about to write, not only of link targets. | `documents` returns `Doc` rows that carry `rival` (sections 3 and 7). |
| `localize.md` | The column `links.kind` held a kind code, while "kind" means `page` or `needed` everywhere else. | The column and the fields are called `code`. `seq` is the sequence number of `localize.md`. |
| All | A position that is lowered while its file is being saved. | `basis` on `save`, `done` and `redirected` (section 5). |

Provisional paths and file moves were weighed as the costly part. They cost the store one column (`paths.run`), one key in `meta`, a table that is nearly always empty, and the replay step in `startRun`. That is a fair price for the same tree on every system and after every interruption.

## Decisions made here

1. **The schema differs from the E5 baseline** in these ways:
   - `host TEXT` became `host_id`, with a `hosts` table keyed by bare host.
   - `kind` became `kinds`, a set of bits.
   - `state` no longer has `queued` and `fetching`; the new column `due` has them. `state` gained `new`, `done`, `alias`, and two failed states.
   - The index `urls_queue(state, host, id)` became the partial index `urls_due(due, host_id, needed first, depth, id) WHERE due IS NOT NULL`, which has an expression in it.
   - The unique index `urls_path` is gone. Uniqueness is in the new table `paths`, on the folded path. `urls.path` is a plain column.
   - New columns on `urls`: `due`, `redo`, `chain`, `hops`, `via_id`, `source`, `detail`, `rule`, `outcome`, `marks`, `target_id`, `sitemap_time`, `store`, `links_key`, `out_hash`, `out_size`, `localized_at`, `run`. `depth` may be null. `discovered_at` is `NOT NULL`.
   - New partial indexes `urls_redo` and `urls_target`.
   - `links` gained `flags`, and its `kind` column is named `code`.
   - New tables `meta`, `runs`, `hosts`, `robots`, `paths`, `moves`, and the view `files`.
   - All tables are `STRICT`.
   - Added after E5, and so not in its runs: the table `counts`, the index `urls_files`, and the view `files` reading through that index.
2. **`state` and `due` are two columns** (section 5), and the copy columns change only when a new copy is in place.
3. **Hashes are of the content-decoded body** (section 8).
4. **One transaction per answer, with its links and discoveries, and none across URLs** (sections 9 and 14).
5. **Work that must survive a kill is a column, not a list in memory**: `due` for fetches, `redo` for deciding again, `links_key` for extracting again, `moves` for renames.
6. **No `fsync` on files, `synchronous = NORMAL`, and a check of recent copies after a run that died** (sections 9 and 10).
7. **The frontier takes one row at a time with `claimNext`** and holds hosts, not URLs (section 12).
8. **A settings change never un-decides a URL that was answered** (section 5, transition 18).
9. **The writer lock is a held SQLite transaction on a separate file** (section 11).
10. **Two schemes share a path through an alias row** (section 7).
11. **Fixed paths are a watermark** (`meta.fixed_through`), not a flag per row.
12. **Part files for the mirror live in `<output>/_slurpo/_tmp/`**, on the mirror's own file system.
13. **Missing files are found by a 32-row sample at every start**, and by a full pass when the sample finds a gap (section 10).
14. **With an empty state folder, everything is fetched again**; files found in the mirror are not adopted.
15. **`robots.txt` is not a URL row.** Sitemaps are URL rows whose bytes are not kept and whose entries are link rows.
16. **The file index is a view**, and it lists what is on disk whatever the URL's last answer was.
17. **No foreign keys and no index on `state`.**
18. **Readers that find an older schema migrate it themselves if no writer is running** (section 15).
19. **Stylesheets count as assets for `revisit`** (section 16).
20. **`node:sqlite` stays after E5** (section 14, "Decision D5 after E5"). One transaction per answer is kept at 1,077 saves a second, because a crawl needs 20 to 256.
21. **The WAL is bounded by a rule of the writer, not by a setting**: a soft limit of 128 MiB, a hard limit of 512 MiB at which the engine takes no new URL, and an end after ten minutes (section 14).
22. **Every reader obeys six rules** (section 11): no read transaction across calls, no iterator, pages of at most 1,000 rows by key, three kinds of statement, a rest of 10 ms in a loop, counts from the table.
23. **Counts by state are kept in a table**, written in the transaction of each change, and not scanned (section 11).
24. **The file index has a partial index of its own**, `urls_files`, so a page costs the same whatever is localised (section 13).

## What this specification assumes about the others

- **`urls-and-rules.md`: the key.** It defines the normalised URL: one ASCII string per URL, at most 2,000 characters, with a scheme of `http` or `https`. The store compares these strings byte for byte. It also defines the bare host and the origin of a URL.
- **`urls-and-rules.md`: decisions.** It decides every discovery without waiting for the network, and gives the store a verdict, a code and a detail. Checks that need `robots.txt` or `max_files` happen just before the request. It sets `replaceReason` by its own rule for blocked discoveries.
- **`urls-and-rules.md`: deciding again.** It works through `nextRedo` until it is empty, and through `resetPositions` and a new walk when its fingerprint changes. It stores `rules.key` only when the walk is complete.
- **`urls-and-rules.md`: late changes.** It calls `requeueBlocked` when a `robots.txt` changed, `redecide` for `too-large` rows when the size limit changed, `decideAgain` for `rule-timeout` rows at the start of a run, and `failWaiting` when it closes a host that is not a start host.
- **`urls-and-rules.md`: limits.** It reads `counts().copies` once at the start, keeps its own count from there, and stops calling `claimNext` at `max_files`.
- **`urls-and-rules.md`: sitemaps and `robots.txt`.** It parses both, caps their size, and hands sitemap entries to `done` as link rows with flag 8 and the request code `sitemap-read`. A sitemap file is a row with the sitemap bit, the code `sitemap-file`, and its level in `depth`.
- **`naming.md`: candidates and claim.** It provides `fold`, the candidate list and rank for a URL, and a claim routine that works through `PathClaims` (section 6), including "giving up a path" for the URLs returned as `reclaim`. It never asks for a path under `_slurpo`. Its media-type normal form is what `media_type` holds.
- **`naming.md`: no file is also a folder.** Its property 3 holds, so putting a file in place never meets a folder of that name.
- **`localize.md`: sequence numbers.** A link's `seq` is its number, from 0, among the link places the extractor reports for a document in source order. The same bytes and the same `links_key` always give the same numbering. The kind codes are its own, and each maps to exactly one of page and needed.
- **`localize.md`: documents.** It says which media types are documents. It decides twins from `Target.rival` and `Doc.rival`, calls `writeLocalized` for every document that should have a file and `removeLocalized` for one that should not, and reads paths only through `linksOf` and `documents`.
- **`localize.md`: the key.** It defines `links_key`: a short string that changes whenever the extractor, or a setting that changes what it reports, changes.
- **The HTTP client (`engine.md`, section 4).** It undoes `Content-Encoding`, refuses a body that ends early, and gives each failure the request code of `urls-and-rules.md`, section 7.
- **The engine (`engine.md`, section 3).** It passes `basis` with every call that takes one, lets one job at a time work on a naming id, calls `resetPositions` only while nothing is in flight, and ends the run on a `StoreFileError`.

## Open questions

None for the owner.
