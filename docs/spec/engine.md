# The crawl engine, version 1

This is the document to read first before building phase 2. It ties the four specifications of the static mirror together: `urls-and-rules.md`, `naming.md`, `state-store.md` and `localize.md`. It does not restate their rules. It says which module does what, in which order, with which call and in which transaction, and it defines what none of the four owns: the HTTP client, the crawl loop, the commands, the events, the summary, the exit codes and logins.

Where this document and one of the four disagree about a rule that the other owns, the owner is right and this document has a mistake. Ownership:

| Specification | Owns |
|---|---|
| `urls-and-rules.md` | Normalising, the decision order, reason codes, redirects, robots, sitemaps, request rules (headers, pacing, retries, closing a host). |
| `naming.md` | URL to path: candidates, rank, claiming, media types and extensions. |
| `state-store.md` | Tables, states, the raw store, what is written when, locks. |
| `localize.md` | The table of places, kinds and kind codes, extraction, character sets, rewriting. |
| This document | Everything in the list above, and the split into work packages. |

Everything here is built in phase 2. Section numbers such as "urls 11" mean section 11 of `urls-and-rules.md`; "naming", "store" and "localize" name the other three.

## Contents

1. Module map
2. Glossary
3. The crawl loop
4. What had no owner
5. Work packages
6. npm packages

Then: decisions made in the review, and open questions.

## 1. Module map

### Modules

All paths are under `src/core/`. "May call" lists the modules a module may import. Nothing imports upwards, and only `store/` touches the database or the files of a site (store 3).

Every module may also import `types.ts`, `clock.ts` and `events.ts`, and the types of `store/api.ts` and `http/api.ts`. The lists do not repeat that. So `urls/normalise.ts` takes the type `Rejection` from `types.ts`, `urls/sitemap.ts` takes `Sha256` and `Millis` from `store/api.ts`, and both still call no other module.

| Module | Its job, in one sentence | Defined in | May call |
|---|---|---|---|
| `types.ts`, `clock.ts`, `events.ts`, `site.ts` | Shared types, the kind and code tables, the clock, the events, and a site's settings in engine units. | This document, sections 1 and 4 | `site.ts`: `config/` (the resolved site and its value parsers). The other three: nothing but `types.ts`. |
| `urls/normalise.ts` | Turns a text into the one string that identifies a URL, and gives its bare host, origin and readable form. | urls 1, 2, 5 | – |
| `urls/rules.ts` | Finds the first matching rule for a batch of URLs, inside a time budget. | urls 5, 12 | `urls/normalise` |
| `urls/scope.ts` | Says whether a URL is in scope of the anchors. | urls 6 | `urls/normalise`, `tldts` |
| `urls/decide.ts` | Decides one discovery (steps 2 to 9), works out positions and the fingerprint. | urls 3, 4, 7 | `urls/rules`, `urls/scope` |
| `urls/robots.ts` | Parses `robots.txt`, picks the groups, matches rules, reads robots marks. | urls 9 | `urls/normalise` |
| `urls/sitemap.ts` | Reads a sitemap stream into entries, and `lastmod` into a time. | urls 10 | `urls/normalise` |
| `naming/` | Turns a URL and a media type into candidate paths, and claims one. | naming 2 to 6 | `store/api.ts` (types only) |
| `store/` | Remembers everything about one site and does all file work. | store, all of it | `naming/fold.ts` (`fold`, `isWellFormedPath`), `urls/normalise` (bare host), `node:sqlite` |
| `http/guard.ts` | Refuses every address that is not this machine when `SLURPO_TEST_OFFLINE=1`. | Section 4 here; built in phase 1 | – |
| `http/api.ts` | The interfaces of the HTTP client and of the logins, and the errors they throw. No behaviour. | Sections 4.1 and 4.2 here | `config/secrets` (the type `Secret` only) |
| `http/client.ts` | Sends one GET and hands back the status, the headers and the decoded body as a stream. | Section 4 here | `http/api.ts`, `http/guard`, `undici`, `node:zlib` |
| `http/media.ts` | Works out the media type of an answer. | urls 11, naming 4 | `naming/` |
| `http/auth.ts` | Builds the login headers and keeps the cookie jar. | urls 11, section 4 here | `http/api.ts`, `urls/normalise`, `tough-cookie`. Not `config/secrets`: it is given resolved values and resolves nothing (4.2). |
| `extract/` | Detects the character set and finds every place in an HTML or CSS document. | localize 2 to 6 | `urls/normalise`, `parse5`, `css-tree` |
| `localize/` | Rewrites one document, and runs the localize pass over a site. | localize 7 to 10 | `extract/`, `store/api.ts`, `parse5`, `css-tree`. The decisions it needs for `recordLinks` are handed in as a function. |
| `crawl/pacer.ts` | Says when a host may be asked, and counts open requests. | urls 11 | `clock` |
| `crawl/retry.ts` | Says whether and when a failed request is tried again, and when a host is closed. | urls 11 | `clock` |
| `crawl/robots-gate.ts` | Gets, caches and applies `robots.txt` for an origin. | urls 9, section 3 here | `urls/robots`, `http/api.ts` (it is handed an `HttpClient` and an `Auth`), `store/api.ts`, `crawl/pacer` |
| `crawl/frontier.ts` | Holds the open hosts and takes the next URL. | store 12 | `store/api.ts`, `crawl/pacer` |
| `crawl/job.ts` | Takes one URL from request to recorded outcome. | Section 3 here | Everything above |
| `crawl/run.ts` | Start-up, seeding, the loop, the end, shutdown. | Section 3 here | Everything above |
| `serve/server.ts` | Serves a mirror folder on a loopback address. | localize 12, section 4 here | `naming/` (media types) |
| `ops/mirror.ts`, `ops/get.ts`, `ops/localize.ts`, `ops/serve.ts` | One function per command: read the project, call the engine, return the exit code. | Section 4 here | Everything above |

`src/cli/` only parses arguments and renders events. It may call `ops/` and nothing else in the core.

### Shared types

```ts
// types.ts. It imports nothing.
type Kind = "page" | "needed";                       // urls 1
type PlaceKind = Kind | "reference";                 // the kind of a place, localize 6
const KIND_PAGE = 1, KIND_NEEDED = 2, KIND_SITEMAP = 4;   // bits of urls.kinds, store 3
type Source = "start" | "link" | "redirect" | "refresh" | "sitemap";
type Rejection = "bad-url" | "bad-scheme" | "credentials" | "too-long";    // urls 2

/** Kind codes, localize 6. Below 20: page. From 20: needed. */
const CODE = { anchor: 1, frame: 2, form: 3, refresh: 4, relPage: 5, dataPage: 6,
  image: 20, imageCandidate: 21, media: 22, script: 23, stylesheet: 24, icon: 25, manifest: 26,
  preload: 27, embed: 28, svgRef: 29, cssUrl: 30, cssImport: 31, dataNeeded: 32 } as const;
type KindCode = (typeof CODE)[keyof typeof CODE];
function kindOfCode(code: number): Kind;             // below 20 page, from 20 needed

/** Bits of links.flags, store 4 and localize 6. */
const FLAG_NEEDED = 1, FLAG_NOFOLLOW = 2, FLAG_REFRESH = 4, FLAG_SITEMAP = 8;
/** Bits of urls.marks, store 4 and urls 9. The last is `nofollow` addressed to Slurpo by name. */
const MARK_NOINDEX = 1, MARK_NOARCHIVE = 2, MARK_NOFOLLOW = 4, MARK_NOFOLLOW_SLURPO = 8;

/** Decision codes, urls 7. `gotFurther` in urls/decide.ts orders the blocked ones by their step in urls 4. */
type DecisionCode =
  | "start" | "start-redirect" | "rule-include" | "in-scope" | "needed-file" | "sitemap-file"
  | Rejection | "repeated-segments" | "rule-exclude" | "rule-timeout" | "out-of-scope"
  | "nofollow" | "too-deep" | "needed-chain" | "redirect-limit" | "robots" | "max-files" | "host-closed";

/** Request codes, urls 7. */
type RequestCode =
  | "saved" | "redirect" | "empty" | "sitemap-read" | "robots-tag" | "too-large" | "auth-required"
  | "http-error" | "bad-redirect" | "timeout" | "network-error" | "tls-error" | "host-closed";

/** Any value that survives JSON.stringify and JSON.parse: the `detail` of a decision event. */
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

// clock.ts. Every wait and every random number goes through it, so tests need not wait (urls 11).
interface Clock {
  now(): number;                                     // milliseconds since 1970, for stored times
  mono(): number;                                    // a clock that never jumps, for pacing
  sleep(ms: number, signal?: AbortSignal): Promise<void>;   // rejects with the signal's reason when it fires
  random(): number;                                  // 0 to 1, for jitter
}
const systemClock: Clock;                            // the clock of the machine; tests use fakeClock() (4.7)

// site.ts. A resolved site in the units the engine works in.
interface SiteRule { action: "include" | "exclude"; prefix?: string; regex?: string }
interface SiteAuth { basic?: { username: string; password: string }; headers?: Record<string, string>; cookiesFile?: string }
interface SiteSettings {
  name: string; startUrls: string[];                 // normalised
  outputDir: string; stateDir: string;               // absolute
  scope: "host" | "subdomains" | "directory" | "any" | "rules-only";
  assets: "in-scope" | "anywhere";
  rules: SiteRule[];
  maxDepth: number | null; maxFiles: number | null; maxFileSize: number | null;
  userAgent: string; connections: number;
  perHost: { connections: number; delayMs: number; jitter: number };   // jitter as 0 to 1
  timeoutMs: number; attempts: number;
  robots: "obey" | "pages-only" | "ignore"; nofollow: "obey" | "ignore";
  sitemaps: boolean; ambiguousAsFolder: boolean;
  auth: SiteAuth | null;                             // secret strings as written, not resolved; cookiesFile absolute.
                                                     // The command resolves them and builds the logins from them (4.2).
}
/** Converts the units and nothing else. The caller has normalised the start URLs (3.1, step 2). */
function siteSettings(site: ResolvedSite, from: { name: string; projectDir: string; stateDir: string; startUrls: string[] }): SiteSettings;
```

The store's types (`UrlId`, `HostId`, `RunNo`, `Millis`, `Sha256`, `Json`, `UrlState`, `Due`, `UrlRow`, `Discovery`, `Discovered`, `Decision`, `Basis`, `DocLinks`, `LinkInput`, `Answer`, `Body`, `BodyWriter`, `PathClaims`, `PathHolder`, `Target`, `Rival`, `Doc`, `ResolvedLink`, `StoredLink`, `HostRow`, `RobotsRow`, `RunStart`, `RunRow`, `Ended`, `Late`, `FileRow`) and the interfaces `SiteStore` and `SiteReader` are in store 3, 6 and 13. They are copied into `store/api.ts` as written there, and every other module imports them from that file. Three more things are in that file, because more than one package needs them before the store is built:

- The store's errors as classes: `StoreBusyError`, `StoreVersionError`, `StoreCorruptError`, `StoreStateError`, `StoreWalError` and `StoreFileError`, each a `StoreError` with a `code`. The crawl loop throws `StoreWalError` itself (3.3), and the commands tell the six apart with `instanceof` (4.6).
- The options and the signatures of `openSiteStore` and `openSiteReader`, as the types `OpenSiteStoreOptions`, `OpenSiteReaderOptions`, `OpenSiteStore` and `OpenSiteReader`. The functions themselves are in `store/site-store.ts`.
- `Source` and the three `KIND_` constants, handed on from `types.ts`, where they are defined once.

### Public interfaces

Each block gathers what the owning specification asks for. The rules behind a function are in the section named beside it.

```ts
// urls/normalise.ts. Built by package 0, except `readable`, which package 2 adds.
const NORMALISE_VERSION = 1, URLS_VERSION = 1;                                       // urls 2
const MAX_URL_LENGTH = 2000;                                                         // urls 2
function normalise(text: string, base?: string): { url: string } | { error: Rejection };   // urls 2
function tidy(part: string): string;                                                 // urls 2
function readable(url: string): string;                                              // urls 5
function bareHost(host: string): string;         // of a host name without a port, in lower case; urls 1
function bareHostOf(url: string): string;        // bare host of a normalised URL, without the port
function originOf(url: string): string;          // "https://www.example.com", urls 1
/** `header` as the HTTP client gives it, each byte one character. urls 8. */
function readLocation(header: string, requestUrl: string): { url: string } | { error: Rejection };

// urls/rules.ts
interface RuleRunner {
  /** For each URL: the number of the first matching rule from 1, 0 for none, or "timeout". urls 12. */
  firstMatch(urls: string[]): (number | "timeout")[];
  /** The start-of-run trial on six made-up URLs. urls 12. */
  trial(): { rule: number; text: string; url: string }[];
  /** Rules that were suspended after 10 timeouts. */
  suspended(): number[];
}
function createRuleRunner(rules: SiteSettings["rules"]): RuleRunner;
function prefixesThatNeverMatch(rules: SiteSettings["rules"]): { rule: number; normalised: string }[];   // urls 5

// urls/scope.ts
interface Anchor { url: string; start: string }                                      // urls 6
function inScope(url: string, scope: SiteSettings["scope"], anchors: Anchor[]): boolean;
function registrableDomain(host: string): string | null;

// urls/decide.ts
interface Found {
  url: string; kind: Kind | "sitemap-entry"; source: Source;
  nofollowLink: boolean;                          // rel="nofollow" on the link
  rule: number | "timeout";                       // from the row, or from RuleRunner
}
interface Parent { basis: Basis; nofollowPage: boolean; onStartChain: boolean }      // the file the link is in
/** Steps 2 to 9 of urls 4, with the position of urls 3. Never waits. */
function decide(found: Found, parent: Parent | null, s: SiteSettings, anchors: Anchor[], startChain: Set<string>):
  { decision: Decision; code: DecisionCode; kinds: number; depth: number; chain: number; hops: number };
function gotFurther(newCode: DecisionCode, oldCode: DecisionCode): -1 | 0 | 1;       // urls 7, for replaceReason
function fingerprint(s: SiteSettings, anchors: Anchor[]): string;                    // urls 4
function repeatedSegment(url: string): string | null;                                // urls 4, step 3

// urls/robots.ts
interface Robots { /* parsed groups */ sitemaps: string[] }
function parseRobots(body: Uint8Array): Robots;                                      // urls 9
function uaToken(userAgent: string): string;
/** The table "The three values of robots" of urls 9, for one URL. With both kinds it is allowed if either kind is. */
function robotsAllows(r: Robots, pathAndQuery: string, o: { kinds: number; mode: SiteSettings["robots"]; token: string; listedSitemap?: boolean }):
  { allowed: true } | { allowed: false; line: string; lineNo: number };
/** False when an unreachable robots.txt blocks nothing for this URL: `ignore`, a needed file under `pages-only`, a listed sitemap. */
function mustBeChecked(kinds: number, mode: SiteSettings["robots"], listedSitemap?: boolean): boolean;
function crawlDelayMs(r: Robots, mode: SiteSettings["robots"], token: string): number | null;
function robotsRuleMatches(rule: string, target: string): boolean;                   // urls 9, code given there
/** Marks from every robots and slurpo meta element and every X-Robots-Tag line. `keep` false is `robots-tag`. */
function readMarks(metas: { name: "robots" | "slurpo"; content: string }[], headerLines: string[]): { marks: number; nofollowPage: boolean; keep: boolean };

// urls/sitemap.ts
interface SitemapEntry { loc: string; lastmod: string | null }
/** Reads a decoded body as it arrives. Stops at the limits of urls 10 and says so. */
function readSitemap(body: AsyncIterable<Uint8Array>, mediaType: string | null):
  Promise<{ kind: "urlset" | "index" | "text" | "none"; entries: SitemapEntry[]; truncated: boolean; hash: Sha256; size: number }>;
function lastmodTime(text: string): Millis | null;                                   // urls 10

// naming/
const NAMING_VERSION = 1;
function fold(s: string): string;                                                    // naming 2; in fold.ts
const EXTENSION: RegExp;                                                             // naming 2; in fold.ts
function usualMediaType(type: string | null): string | null;                         // naming 4, other spellings
function isPage(mediaType: string | null): boolean;                                  // text/html, application/xhtml+xml
function mediaTypeOfExtension(name: string): string;                                 // naming 4 read backwards, for serve
function candidates(i: { url: string; mediaType: string | null; page: boolean; folder: boolean }):
  { id: string; paths: string[]; rank: [boolean, boolean, string] };                 // naming 2, 3, 5
/** naming 5, on the primitives of store 6. Throws NoFreePathError. */
function claim(c: PathClaims, who: { id: UrlId; url: string; mediaType: string | null; page: boolean }, folder: boolean, from?: number): void;
function isWellFormedPath(path: string): boolean;                                    // store 6 (`take`); lives in fold.ts, used by the store

// store/ : openSiteStore, openSiteReader, SiteStore, SiteReader as in store 3

// http/api.ts : types only, sections 4.1 and 4.2. Built by package 0.
//   HttpRequest, HttpAnswer, HttpClient, HttpClientOptions, HttpError (with HttpErrorCode)
//   AuthSettings, Auth, CookiesFileResult, AuthSettingsError
// http/client.ts
function createHttpClient(o: HttpClientOptions): HttpClient;                         // section 4.1
// http/media.ts
/** urls 11 "What counts as a page", then the usual spelling of naming 4. */
function mediaTypeOf(contentType: string | null, first512: Uint8Array, urlPath: string): string | null;
// http/auth.ts
function createAuth(o: AuthSettings): Auth;                                          // section 4.2; throws AuthSettingsError

// extract/
const EXTRACTOR_VERSION = 1;
function linksKey(): string;                                                         // localize 6
function documentKind(mediaType: string | null): "html" | "css" | null;              // localize 2
const MAX_DOCUMENT_BYTES = 33_554_432;                                               // localize 2
function detectCharset(stored: Uint8Array, contentType: string | null, as: "html" | "css"): string;   // localize 3
function workingBytes(stored: Uint8Array, charset: string): { bytes: Uint8Array; charset: string };   // localize 3
function extract(working: Uint8Array, o: { as: "html" | "css"; charset: string; url: string }): Extraction;   // localize 4 to 6

// localize/
const LOCALIZER_VERSION = 1;
function relative(from: string, to: string): string;                                 // localize 7
/** Plan, splice, check, fall back. localize 7 to 9. */
function localizeDocument(doc: Doc, stored: Uint8Array, links: ResolvedLink[]):
  { bytes: Uint8Array; fallback: "unlocatable" | "overlap" | "check-failed" | null; failed: boolean };
function isTwin(row: { url: string; page: boolean; mediaType: string | null; hash: Sha256 | null }, rival: Rival | null): boolean;   // localize 7
/** The pass of localize 10. Stops between two documents when `signal` fires. */
function runLocalizePass(store: SiteStore, o: { decideLinks: DecideLinks; emit: EventSink; signal: AbortSignal }):
  Promise<{ written: number; unchanged: number; removed: number; serialised: number; failed: number; stopped: boolean }>;
/** Given by the engine (crawl/links.ts), so that both the crawl and the pass turn an extraction into DocLinks the same way. */
type DecideLinks = (row: UrlRow, extraction: Extraction, nofollowPage: boolean) => DocLinks;

// crawl/
interface Pacer {
  /** Resolves when the host has a free connection, its gap has passed, and the site has a free connection. urls 11. */
  acquire(bareHost: string, signal: AbortSignal): Promise<{ release(): void }>;
  readyAt(bareHost: string): number;              // on the mono clock
  setCrawlDelay(bareHost: string, ms: number): void;
  holdUntil(bareHost: string, mono: number): void;   // Retry-After: the whole host waits
  forget(bareHost: string): void;                 // only for a host that is ready and has nothing in flight
}
function runCrawl(d: { site: SiteSettings; store: SiteStore; http: HttpClient; auth: Auth; clock: Clock; emit: EventSink; stop: AbortSignal;
  maxFiles: number | null }): Promise<CrawlEnd>;
interface CrawlEnd {
  ended: "finished" | "stopped-short" | "stopped" | "login" | "no-start";   // section 3.5
  hostsClosed: { host: string; reason: string; anchor: boolean }[];
}

// serve/server.ts
function startMirrorServer(o: { root: string; port: number }): Promise<{ url: string; port: number; close(): Promise<void> }>;

// ops/ : each returns the exit code
function mirror(o: { project?: string; stateDir?: string; site: string; maxFiles?: number; fresh?: boolean; dryRun?: boolean; stop: AbortSignal }, c: Context): Promise<number>;
function get(o: { urls: string[]; output?: string; stateDir?: string; stop: AbortSignal }, c: Context): Promise<number>;
function localize(o: { project?: string; stateDir?: string; site: string; stop: AbortSignal }, c: Context): Promise<number>;
function serve(o: { project?: string; site?: string; dir?: string; port?: number; stop: AbortSignal }, c: Context): Promise<number>;  // exactly one of site and dir
```

`Extraction` and `Place` are in localize 6. Inside `extract/` and `localize/` a place also carries its span, quote and form; that richer type stays inside the two folders and is fixed by the extractor's work package (section 5).

## 2. Glossary

One name per thing, in all five documents and in the code.

| Term | Meaning, in one line | Owner |
|---|---|---|
| Normalised URL | The one string that identifies a URL. | urls 2 |
| Readable form | A normalised URL with its UTF-8 escapes decoded, for rules with non-ASCII letters. | urls 5 |
| Bare host | A host without one leading `www.`. The unit of pacing and of the queue. | urls 1 |
| Origin | Scheme, host and port: `https://www.example.com`. The unit of `robots.txt`. | urls 1 |
| Discovery | One finding of a URL in one place. A discovery is decided, not a URL. | urls 3 |
| Kind | `page` or `needed`. A URL keeps the set of kinds it was allowed as. | urls 1; assigned by localize 4 |
| Sitemap mark | A third bit beside the two kinds, for a sitemap file. | urls 10, store 3 |
| Place | One spot in a document where a URL can stand. | localize 1 |
| Reference | A place that is never a reason to fetch. | localize 1 |
| Kind code (`code`) | A number for the sort of place: anchor, image, `url()`. Below 20 is `page`, from 20 `needed`. | localize 6 |
| Sequence number (`seq`) | The number of a place inside its document, from 0. | localize 6 |
| Position | The counters `depth`, `chain` and `hops` of a URL. Never the number of a place. | urls 3 |
| Basis | The position and kinds a file had when its links were decided. | store 3, 5 |
| Anchor | A URL that defines the scope: a start URL, or where one redirects to. | urls 1, 6 |
| Anchor host, anchor origin | The bare host and the origin of an anchor. | urls 1 |
| Start chain | A start URL and every URL reached from it through redirect records. | urls 4 |
| Decision code, request code | The one code a decision or a request ends in. | urls 7 |
| Redirect record | The stored fact that a URL redirects to another: a row in the state `redirected`. | urls 8, store 7 |
| Alias | A row that stands for the other scheme of the same URL. State `alias`. | store 7 |
| `resolve` | Follow redirect records and aliases to the final row. The store's `linksOf` does it. | urls 8 |
| Fingerprint (`rules.key`) | A hash of the settings that decisions depend on. | urls 4 |
| Copy | The bytes Slurpo holds for a URL: a file in the mirror or a blob. | store 1 |
| Document | A saved answer that is parsed and rewritten: HTML and CSS. | store 1; the test is localize 2 |
| Direct file | Any other saved answer. It goes straight into the mirror. | store 1 |
| Blob, raw store | One document's stored bytes, named by their SHA-256. | store 8 |
| Stored bytes, working bytes | What the server sent after `Content-Encoding`; and what the extractor reads. | localize 1, 3 |
| Part file | A file still being written, under a temporary name. | store 1 |
| State (`state`) and `due` | What the last answer was; and whether a fetch waits or is in flight. | store 5 |
| Waiting, fetching | The two values of `due`. "Queued" in the plan is waiting. | store 5 |
| `redo` | The mark on a file whose stored links must be decided again. | store 5 |
| `links_key` | The key that says which extractor wrote a document's link rows. | localize 6 |
| `localize.key` | The key that says which localizer and settings wrote the pages. | localize 10 |
| Naming id | A URL without its scheme. `http` and `https` share it. | naming 1 |
| Candidates, plain path, marked path | The paths a URL may get, in order; the readable one; the ones with a hash. | naming 1 to 3 |
| Fold | Put a name into the form in which names are compared. | naming 2 |
| Rank | The order that decides which of two URLs gets a contested path. | naming 5 |
| Holder | The URL row that a path belongs to. | store 1, 6 |
| Provisional, fixed | A path that may still change; and one that never will. | naming 6 |
| Collision record (`wanted`) | The path a URL wanted and did not get. | naming 7, store 4 |
| Rival | The holder of the path a URL wanted and lost. | store 3 |
| Twin | The loser of a collision whose page is byte-identical to the winner's. It gets no file. | naming 8 |
| Pending move | A file rename the database has decided and the disk has not seen yet. | store 6 |
| Run | One execution of `mirror`, `get` or `localize` on a site. | store 1 |
| Finished crawl | A crawl whose queue ran empty or that `max_files` ended. Only it fixes paths. | store 10, naming 6 |
| Stopped short | A crawl that ended because an anchor host was closed. Not finished; pages are still localized. | Section 3 here |
| Open host | A host in the frontier's set, at most 256. | store 12 |
| Closed host, closed origin | A host or origin that is not asked again in this run, after repeated failures. Not the opposite of open. | urls 11 |
| Gap, delay | The time between the starts of two requests to a host; and its lower bound. | urls 11 |
| Fetch job | The work on one URL from the moment it is taken to its recorded outcome. | Section 3 here |
| Writer lock | The lock that lets one process write a site's state. | store 11 |
| Reader rules | The six rules every reader of `crawl.db` obeys, so that it cannot make the WAL grow. | store 11 |
| Counts | The numbers of URLs by state, kept in a table and not scanned. | store 4, 11 |
| Soft limit, hard limit | The two sizes of the WAL file, 128 and 512 MiB, at which the writer checkpoints and at which it takes no new URL. | store 14 |

## 3. The crawl loop

One process, one thread. The store is synchronous, so two store calls without an `await` between them see the same database (store 3). Every place below where the engine waits is marked "waits".

### 3.1 Start-up

`ops/mirror.ts` does steps 1 to 4. `crawl/run.ts` does the rest.

| # | Step | Call | On failure |
|---|---|---|---|
| 1 | Load the project and resolve the site. A key or value that is not built yet stops the command (section 4.8, rule 1). | `openProject`, `findNotAvailable` | Exit 2 |
| 2 | Build `SiteSettings`. Normalise the start URLs. Check `user_agent` and the `auth.headers` names. Resolve every secret reference, once. Build the logins from the resolved values, and read `auth.cookies_file` into their jar (4.2). | `normalise`, `siteSettings`, `resolveSecretString`, `createAuth`, `loadCookiesFile` | Exit 2; a missing secret is exit 5 |
| 3 | Warn about rules: prefixes that never match, slow regexes, `directory-is-parent`. With `robots: ignore`, say so. | `prefixesThatNeverMatch`, `RuleRunner.trial` | Notes only |
| 4 | Open the store. With `--fresh` the site's state is deleted first, under the lock. | `openSiteStore({ fresh })` | Busy: exit 4. Newer version or damage: exit 1 |
| 5 | Start the run. The store marks a run that died, deletes part files, carries out pending moves, makes fetching rows wait again, and checks a sample of the copies. | `startRun({ command })` | Damage: exit 1 |
| 6 | Report what `startRun` found: a note `run-died` with the number of URLs fetched again, and `files-missing` with the count. | – | – |
| 7 | Compare `naming.version` and `naming.settings` in `meta` with `NAMING_VERSION` and `{"ambiguous_as_folder": …}`. If the database has rows and they differ, send the note `naming-changed` (naming 6). Store the current values. | `getMeta`, `setMeta` | – |
| 8 | Put failed URLs back in the queue. | `requeueFailed()` | – |
| 9 | Seed and settle the start URLs (3.2). | | |
| 10 | Compare the fingerprint, and walk if it changed (3.2). | | |
| 11 | Read again the links of documents whose `links_key` is old: for each page of `documentsToExtract(linksKey())`, `readRaw`, `extract`, decide, `recordLinks`. No request. | `documentsToExtract`, `recordLinks` | – |
| 12 | Decide again what a late change touches: for each row of `urls({ state: "blocked", reason: "rule-timeout" })`, `decideAgain(id)`. If `meta` key `engine.max_file_size` differs from the current limit, `redecide(id, fetch)` for each row of `urls({ state: "skipped", outcome: "too-large" })`, then store the limit. | `decideAgain`, `redecide`, `setMeta` | – |
| 13 | Work through the `redo` list until it is empty (3.4, step J14). | `nextRedo`, `storedLinks`, `redone` | – |
| 14 | Read the sitemaps (3.2). | | |
| 15 | Read `counts().copies` once. The loop keeps its own count from here. | `counts` | – |
| 16 | Run the loop (3.3). | | |

### 3.2 Seeding

**Start URLs.** In one `discover` call, every start URL is a discovery with the code `start`, kinds `page`, position 0, 0, 0, source `start` and no page. On a later run this changes nothing for rows that are known.

**Settling.** Each start URL that waits is taken with `claim(id)` and goes through the journey of 3.4, one at a time per host and paced like any request. When its answer is a redirect, the target is taken with `claim` at once and followed in the same way, until the chain ends in a saved file, a failure, a block or the tenth hop. The URLs passed on the way are the **start chain**. The engine keeps the start chains in memory; on a later run it builds them again from the rows, with `lookup` and `byId` along `target_id`.

The anchors are the start URLs and the last URL of each chain (urls 6). While the chains are being settled, pages that are saved decide their links with the anchors known so far. That can be too few. The next step puts it right.

**The fingerprint.** After settling:

```
key = fingerprint(settings, anchors)
if getMeta("rules.key") != key or the anchors grew while settling:
    resetPositions()                      # nothing is in flight here; store 5, transition 18
    discover(start URLs)                  # as above
    work through the redo list            # 3.4, step J14: the walk
    setMeta("rules.anchors", anchors as JSON); setMeta("rules.key", key)
    requeueFailed()
```

A first run has no stored key, so it walks once. That walk is short: only the start pages and their links exist. A kill during the walk leaves the old key, and the next run walks again (store 5).

**Sitemaps**, only with `sitemaps: true` and `max_depth` other than 0 (urls 3, 10). For the origin of each anchor:

1. Take the `Sitemap:` lines of its `robots.txt`, which the robots gate already holds. If there are none, try the three well-known places in order, and stop at the first that holds a sitemap.
2. Each sitemap file is a discovery with the sitemap mark, as urls 10 ("How a sitemap file is recorded") says. It does not go through `decide`: the engine builds the discovery itself, with the code `sitemap-file`, or `too-deep` at level 3 and `redirect-limit` after 10 hops. The same holds at J8 for the target of a sitemap file that redirects. Files that wait are taken with `claim(id)`, breadth first.
3. The robots check for a sitemap file is by the table of urls 9: a listed sitemap and its children use the named groups only; one at a well-known place uses the own groups.
4. The body is not stored. `readSitemap` reads it as it arrives. The entries of a `urlset` or a text sitemap become discoveries of kind `page`, depth 1, source `sitemap`, decided through the whole order. The children of an index become sitemap files one level deeper, if they have the bare host of the index.
5. One `done` call records the file: request code `sitemap-read`, the hash and size, and the entries as link rows with flag 8, kind code 0 and `linksKey` `"sitemap"`. That is one transaction of up to 50,000 discoveries (store 14).
6. The limits of urls 10 (per file and per site) are counted by the engine. Each cut gives one note.

A sitemap that an earlier run read in full is in the state `done` and is not taken again.

### 3.3 The pacing loop

The frontier holds open hosts (store 12). The pacer holds, for each host it knows, the time of the next allowed request and the number of open requests.

```
loop:
    if stop was asked: break                                        # 3.6
    fill the open set up to 256 with nextHosts(after, n), passing over closed hosts
    drop every open host with nothing waiting and nothing in flight, and pacer.forget it if it is ready

    held = store.walCheck().level is "hard"                         # store 14; see "The WAL" below
    full = max_files is set and copies + jobs in flight that hold no copy >= max_files
    if not full and not held and requests open < connections:
        ready = open hosts with requests open < per_host.connections and pacer.readyAt(host) <= now
        row = ready is empty ? null : store.claimNext(ready)        # one transaction, store 12
        if row: start a fetch job for it (3.4); continue            # the job runs on its own; no wait here

    if no job is in flight:
        if hasWork() is false: break                                # the queue ran empty
        if full: break                                              # max_files ended the crawl
        if every host that still has waiting URLs is closed: break  # stopped short
    waits for the first of: a job ends, the earliest readyAt of an open host, one second while held, stop
```

Rules that go with it:

- **A job holds a connection only while a request is open.** `pacer.acquire` is called for every request: the URL itself, each retry, `robots.txt` and each of its redirect hops. A job that waits for a retry has released its connection, and its row stays `fetching` (store 12).
- **The gap is counted from the start of a request** (urls 11). `acquire` sets the host's next time to `now + delay × (1 + random × jitter)` when it lets a request start.
- **`max_files`.** A job in flight whose row holds no copy counts as a file until it ends (urls 4). The count goes up when `save` returns for a row that had no copy.
- **Hosts beyond 256.** A host that is not open waits for a place (store 12, urls 3).
- **The WAL.** `walCheck()` is one `stat` call at most once a second, so asking on every turn of the loop costs nothing. While it answers `hard`, the WAL file is above 512 MiB because some program holds a read transaction on `crawl.db`. The loop then takes no new URL; jobs in flight finish and are recorded; it asks again every second. On the first `hard` it sends a `store` event with `action: "waiting"`, and on the first `ok` after that one with `action: "resumed"` and the time waited. After 10 minutes of `hard` without a break it throws `StoreWalError`: the jobs are given back as in 3.6, the run ends as `failed`, and the exit code is 1. The same check and the same wait stand in every other loop that writes: the redo walk (J14), reading links again (3.1, step 11), and the localize pass, after each document. Store 14 ("Keeping the WAL small") owns the limits and the reasons.
- **Memory.** The loop holds the open hosts, the jobs in flight, the closed hosts and origins of this run, the start chains, and a cache of parsed `robots.txt` for at most 512 origins. A `robots.txt` that falls out of the cache is read again from the store with `getRobots`, not from the network.

### 3.4 One URL's journey

A fetch job takes one row from `fetching` to a recorded outcome. Each store call in the table is one transaction unless it says otherwise. "Ends" means: the job is over, the pacer's connection is released, and the loop goes on.

| # | Step | Module | Store call | If killed here |
|---|---|---|---|---|
| J1 | **Take.** The frontier takes the head of a ready host. Start URLs, their redirect targets and sitemap files are taken by id instead. | `crawl/frontier` | `claimNext(ready)` or `claim(id)` | The row is `fetching`; the next start makes it wait again. |
| J2 | **`robots.txt` of the origin.** If the gate has no copy younger than 24 hours: ask for it through the pacer, follow up to 5 redirects, read at most 512,000 bytes, store it. If its body differs from the stored one, put the URLs it had blocked back in the queue. The row of J1 stays `fetching` meanwhile. | `crawl/robots-gate` | `getRobots`, `putRobots`, then `requeueBlocked(host, origin, "robots")` | As J1. `robots.txt` is asked again. |
| J3 | **Unreachable `robots.txt`.** The origin is closed. A row for which `mustBeChecked` is false goes on to J5. Otherwise apply the table of urls 11: on an anchor origin the bare host is closed and the row is given back; on any other origin the row fails. Ends. | `crawl/robots-gate`, `crawl/retry` | `release(id)`; or `failed(id, { retry: true, outcome: "host-closed", status: null, attempts: 0 })`, and under `robots: obey` also `failWaiting(host, origin, "host-closed")` | – |
| J4 | **Robots check.** `robotsAllows` with the row's kinds. If not allowed: blocked, ends. Set the host's `Crawl-delay` in the pacer (`crawlDelayMs`). | `urls/robots` | `blocked(id, { reason: "robots", detail })` | – |
| J5 | **Build the request.** `User-Agent`, `Accept`, `Accept-Encoding` (urls 11). `Referer` from the page that held the link: follow `via_id` with `byId` past rows whose source is `redirect`, then apply the table of urls 11. Login headers and cookies with `auth.headersFor(url)` (section 4.2). | `http/auth` | `byId` (read) | – |
| J6 | **Ask.** Waits for `pacer.acquire`, then for the headers. A failure or a status of the retry table (urls 11) goes to `crawl/retry`: wait, then J5 again, up to `attempts`. 429 and 503 hold the whole host. When the attempts are used up: failed, ends. When the retry rules close the host, apply urls 11. | `http/client`, `crawl/retry`, `crawl/pacer` | `failed(id, { retry, outcome, status, attempts })` with `retry` by the table of store 5 | As J1. |
| J7 | **Read the headers.** Store `Set-Cookie` with `auth.storeCookies(url, answer.headerAll("set-cookie"))`. Then the first of these that applies: | | | |
| | a. `X-Robots-Tag` tells Slurpo by name not to keep it: cancel the body, blocked, ends. | `urls/robots` | `blocked(id, { outcome: "robots-tag", status, attempts })` | – |
| | b. 401: failed, ends. On a start chain the run then ends with exit code 5 (3.5). | | `failed(id, { retry: true, outcome: "auth-required", … })` | – |
| | c. 301, 302, 303, 307, 308: J8. | | | |
| | d. 204, 205: ends. | | `done(id, answer, { outcome: "empty" })` | – |
| | e. Any other status that is not 2xx: failed, ends. | | `failed(id, { retry, outcome: "http-error", status, attempts })` | – |
| | f. 2xx: J9. | | | |
| J8 | **Redirect.** `readLocation`. No usable target: `failed` with `bad-redirect`, ends. Otherwise the target is a discovery with the row's kinds, `depth` and `chain`, `hops + 1`, source `redirect` and this row as its page. Decide it. Record both in one transaction, with the `basis` the decision used. Then J14. On a start chain, add the target to the chain and take it at once. | `urls/decide` | `redirected(id, { status, attempts }, target, basis)`; if `reclaim` is not empty, `claimPaths` as in J11 | Before the call: as J1. After: done. |
| J9 | **Choose the sink.** `mediaTypeOf` (holding back the first 512 bytes when the header is missing), then `documentKind`. A document goes to `raw`, anything else to `mirror`. If `Content-Length` without `Content-Encoding` is above `max_file_size`: skipped, ends. | `http/media`, `extract` | `skipped(id, { outcome: "too-large", status, attempts })` | – |
| J10 | **Receive.** Write each decoded chunk. Above `max_file_size`, or above 32 MiB for a document: abort, skipped as in J9, ends. A body that fails: abort, then the retry rules of J6. Then close. | `http/client`, `store/files` | `openBody(id, sink)`, `write`, `end()` or `abort()`: file work, no transaction | Part file, deleted at the next start. For a document also a blob without a row (store 9, B5). |
| J11 | **Document only: read and decide.** `readRaw(body.hash)`, `detectCharset`, `workingBytes`, `extract`. `readMarks` on the meta elements and the header lines; if Slurpo is told by name not to keep it: blocked with the body, ends. For each link place: `normalise`; `lookup` the URLs; `RuleRunner.firstMatch` for those without a stored `rule`; `decide`. Read the row again with `byId` and note its position and kinds as `basis`, without an `await` before the decisions are complete. | `extract`, `urls/` | `readRaw`, `lookup`, `byId` (reads); `blocked(id, { outcome: "robots-tag", … }, body)` | As J10. |
| J12 | **Path and the other scheme.** Inside the naming-id section (below): read the own row again; then the table "Two schemes" decides between a claim, a hand-over and an alias. | `naming`, `crawl/job` | `claimPaths(fn)`: one transaction, then `runMoves` | The row is `fetching` with a path and no copy (store 9, A5). |
| J13 | **Record.** A direct file is renamed into place and then recorded. A document is recorded with its links and their targets in one transaction. | `store` | `save(id, body, answer, doc?)` | Before: the file may be at its path without a row; the URL is fetched again. After: done. |
| J14 | **Decide again what changed.** While `nextRedo(0, 100)` returns rows: for each, `storedLinks(id)` (for a `redirected` row the target with `byId`; for an `alias` row nothing), decide each again with the row's position, kinds and `marks`, and `redone(id, again)`. No `await` inside, so no `basis` is needed. | `urls/decide` | `nextRedo`, `storedLinks`, `redone` | `redo` is a column; the next start goes on. |
| J15 | **Report.** One `fetch` event, and one `decision` event for each row of `Discovered` that was created or changed its result (section 4.5). Ends. | | – | – |

**The naming-id section (J12 and J13).** Two jobs can hold the `http` and the `https` version of one URL at once. The engine keeps a map from naming id to a promise, and a job goes through J12 and J13 only when no other job is in them for the same naming id. Inside, it first reads its own row with `byId`. If the row is no longer `fetching`, the other job has made it an alias: the job calls `discard(body)` and ends.

**Two schemes.** R is the job's row, with a complete body. S is the row of the other scheme, found with `lookup`, or none.

| # | R is | S | Calls |
|---|---|---|---|
| 1 | either | Does not exist, or holds no path | `claimPaths(c => claim(c, R, folder))`, then `save(R, …)`. This is the usual case. |
| 2 | `http` | `https`, holds the path, with or without a copy | `alias(R, S, "scheme", body)`. Nothing is claimed. If S holds a copy and the hashes differ, the note `scheme-content-differs` names the URL (naming 8). If S has no copy yet and later fails for good, the store puts R back in the queue (store 5, transition 12). |
| 3 | `https` | `http`, holds the path, with or without a copy | `claimPaths(c => { c.handOver(S, R); if the candidates for R's media type do not give this path: c.vacate(R.id); claim(c, R, folder); })`, then `save(R, …)`. The note `scheme-content-differs` if S held a copy with another hash. If S was in flight, its job finds its row an alias and discards its body. |
| 4 | either | An alias of R already | As row 1. `claim` finds that R holds the path and does nothing. |

A row that already holds a path (it claimed, and the process was killed before the save) keeps it: `claim` stops at "holder is this naming id". If its media type now gives other candidates, the job vacates and claims again, as naming 6 ("The one exception") says.

**Outcomes that give up a path.** `redirected`, `alias`, `failed`, `blocked`, `skipped` and `done` return `reclaim`. If it is not empty the job calls `claimPaths(c => { for each id: h = c.held(id); claim(c, h, folder, 0) })` before it ends (naming 6, "Giving up a path").

**What a fetch job never does:** follow a redirect itself (except inside the robots gate), write a file, run SQL, or decide a link while another `await` can come between the decision and its `basis`.

### 3.5 The end of a crawl

The loop of 3.3 ends in one of five ways. `runCrawl` returns which.

| `ended` | When | `crawlFinished` | Localize pass | Exit code |
|---|---|---|---|---|
| `finished` | `hasWork()` is false and `nextRedo` and `documentsToExtract` return nothing; or `max_files` was reached and nothing is in flight. And no anchor host is closed. | true | Yes | 0 |
| `stopped-short` | The only URLs still waiting are on closed anchor hosts. | false | Yes | 1 |
| `no-start` | No start URL led to a saved file: every one was blocked by `robots.txt` or failed. Tested right after settling (3.2); the loop does not start. | false | No | 1 |
| `login` | A URL on a start chain answered 401. | false | No | 5 |
| `stopped` | The stop signal fired (3.6). | false | No | 130 or 143 |

Then, in this order:

1. If the pass runs: `runLocalizePass` (localize 10). It starts with `runMoves`. After each document it calls `walCheck()` and waits as the loop of 3.3 does. It stops between two documents if the stop signal fires, and the run then counts as `stopped`.
2. If `getMeta("raw_garbage")` is `1`: `collectRaw()` (store 8).
3. The `summary` event (section 4.4).
4. `endRun({ outcome, crawlFinished })`. `outcome` is `completed` for `finished`, `stopped` for `stopped`, and `failed` for the other three. With `crawlFinished` the store fixes every path (store 6).
5. `close()`.

Paths are fixed in step 4, after the pass. If the process is killed during the pass, the run counts as died and nothing is fixed. The next run finds the queue empty, finishes at once, runs the pass and fixes the paths.

### 3.6 Shutdown on a signal

The core never reads signals and never exits (plan, section 3). The CLI turns SIGINT and SIGTERM into the `stop` signal it gave to the command, and remembers which one it was.

1. The loop takes no new URL.
2. Every job in flight is aborted through its own `AbortController`: the request is cancelled, an open `BodyWriter` is aborted, a complete `Body` that is not yet saved is dropped with `discard`, and the row is given back with `release(id)`.
3. A job that is inside J12 or J13 finishes those two steps first. They take milliseconds, and stopping between them would only cost a second request later.
4. When all jobs have ended, or after 5 seconds: the summary, `endRun({ outcome: "stopped", crawlFinished: false })`, `close()`.
5. The command returns 130 for SIGINT and 143 for SIGTERM. The summary says that pages are not rewritten yet and names `slurpo localize <site>` (localize 10).

A second signal makes the CLI end the process at once. That is a kill like any other: the next run reports a run that died and fetches again what was in flight. On Windows, Ctrl-C arrives as SIGINT; there is no SIGTERM, and closing the console is a kill.

## 4. What had no owner

### 4.1 The HTTP client

`http/client.ts` sends one request and nothing more. Pacing, retries, redirects, robots and cookies are done by its callers.

The interfaces below are in `src/core/http/api.ts`, a file without behaviour that package 0 writes, so that the crawl can be written and tested against a fake client while the real one is built. `client.ts` exports `createHttpClient` and nothing else that another module needs.

```ts
interface HttpRequest {
  url: string;                                    // normalised
  headers: Record<string, string>;                // complete: the client adds only Host and Connection
  timeoutMs: number;                              // the site's `timeout`
  signal: AbortSignal;
}
interface HttpAnswer {
  status: number;
  /** Header values as received, each byte one character (Latin-1). Names in lower case. */
  header(name: string): string | null;            // the first value
  headerAll(name: string): string[];              // every line, for Set-Cookie and X-Robots-Tag
  /** The body after Transfer-Encoding and Content-Encoding are undone. Must be read to its end or cancelled. */
  body: AsyncIterable<Uint8Array>;
  cancel(): void;
}
/** Thrown by `request`, and by reading `body`. */
class HttpError extends Error {
  code: "timeout" | "network-error" | "tls-error";
  detail: string;
  retry: boolean;                                 // false: not tried again now, whatever attempts are left
}

function createHttpClient(o: { connectionsPerOrigin: number }): HttpClient;
interface HttpClient { request(r: HttpRequest): Promise<HttpAnswer>; close(): Promise<void> }
```

`retry` carries the one thing the three codes cannot. The retry table of urls 11 tries a `network-error` again, except a `Content-Encoding` that Slurpo did not ask for, which has the same code. So the client sets `retry` to false for that failure and for every `tls-error`, and to true for all others, and `crawl/retry.ts` reads it. `new HttpError(code, detail)` gives false for `tls-error` and true otherwise; the client passes `{ retry: false }` for the encoding.

**Built on `undici`** (8.14 was tried in E1), with one `Agent` for the site:

| Setting | Value | Why |
|---|---|---|
| Method | GET only | urls 8 |
| Redirects | Never followed. No redirect interceptor is installed. | urls 8 |
| `allowH2` | false | "One connection per host" must mean one request at a time on the wire. HTTP/2 can come later. |
| `pipelining` | 1 | The same. |
| `connections` per origin | `per_host.connections` | A second guard below the pacer. |
| `keepAliveTimeout` | 30 s | A connection outlives the gap between two requests, so a paced crawl reuses it. |
| `headersTimeout`, `bodyTimeout` | `timeout` | See "Timeouts". |
| `maxHeaderSize` | 65,536 bytes | Large cookie and policy headers. |
| `connect` | A connector that calls `guardedLookup` and maps test ports (below) | The offline guard. |
| Proxy | None. Environment variables such as `HTTPS_PROXY` are not read. | `proxy` is a phase 9 key. |
| Certificates | Node's defaults. No setting in phase 2. | `tls` is a phase 9 key. |
| Decompression | Done by the client with `node:zlib`, not by undici's interceptor. | So a damaged stream is the client's own error, and sizes count decoded bytes. |

**What it undoes.** `Transfer-Encoding` (undici does) and `Content-Encoding`:

| `Content-Encoding` | Action |
|---|---|
| None, or `identity` | Nothing. |
| `gzip`, `x-gzip` | Gunzip. |
| `deflate` | Inflate. If the first two bytes are not a zlib header, raw inflate. |
| `br` | Brotli. |
| Several, separated by commas | Undone in reverse order. |
| Anything else | `network-error`, not tried again in this run. Slurpo did not ask for it. |

The bytes handed on are what store 8 hashes and keeps. Nothing else is done to them.

**Timeouts.** `timeoutMs` is the longest wait without progress (urls 11): one timer from the start of the request to the end of the response headers, connection included, and then undici's `bodyTimeout` between two pieces of the body. A large file that keeps arriving is never cut off.

**Limits.** The client has none of its own for the body. The caller stops reading and calls `cancel()`: at `limits.max_file_size`, at 32 MiB for a document, at 512,000 bytes for `robots.txt`, at 50 MiB for a sitemap. The body of a redirect or an error is cancelled unread.

**Streaming.** The body is never collected in memory by the client. The fetch job writes each chunk to the store's `BodyWriter` and waits for the write before it reads the next, so a slow disk slows the download and not the heap.

**Failures.** Every failure becomes one of three request codes of urls 7. Whether it is tried again is in urls 11.

| What happened | Code |
|---|---|
| No connection or no headers within `timeoutMs`; undici `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT` | `timeout` |
| DNS failure (`ENOTFOUND`, `EAI_AGAIN`); `ECONNREFUSED`, `ECONNRESET`, `EPIPE`, `EHOSTUNREACH`, `ENETUNREACH`; `UND_ERR_SOCKET` | `network-error` |
| The body ended early: `UND_ERR_RES_CONTENT_LENGTH_MISMATCH`, a closed socket in the middle of a body, a chunked body without its end | `network-error` ("body cut short" in urls 11) |
| A response that is not HTTP: undici's parser errors (`HPE_…`), `UND_ERR_HEADERS_OVERFLOW` | `network-error` |
| A `Content-Encoding` that cannot be undone: an error from `node:zlib`, or a stream that ends inside a block | `network-error`, as a body cut short |
| A certificate that fails verification (`CERT_HAS_EXPIRED`, `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `ERR_TLS_CERT_ALTNAME_INVALID` and the other `CERT_…` and `UNABLE_TO_…` codes), or a failed TLS handshake (`EPROTO`, `ERR_SSL_…`) | `tls-error` |
| The caller's `signal` fired | Not a failure. The promise rejects with the signal's reason and the job gives the row back. |
| The offline guard refused the address (`OfflineGuardError`) | Not a request code. It is thrown through, and the run ends with exit code 1 and the problem `offline-guard`. A test that reaches for a real site must fail loudly. |
| Anything else | `network-error`, with the error's code and message as `detail`. |

**The offline guard** is phase 1's `http/guard.ts`, kept as it is: `assertUrlAllowed(url)` before every request, `assertHostAllowed(hostname)` before every connection, and `guardedLookup` as the DNS lookup of every connection. All three are called inside the client, so no caller can leave them out. The flag is read from the process environment and cannot be passed in. Package 0 adds `assertHostAllowed`, and three things for tests, all of them ignored unless `SLURPO_TEST_OFFLINE=1`:

| Addition | In `guard.ts` | What it does | Why |
|---|---|---|---|
| `SLURPO_TEST_HTTP_PORT`, `SLURPO_TEST_HTTPS_PORT` | `testPort(hostname, port)` | A connection to a test host on port 80 or 443 goes to this port on `127.0.0.1`. The URL, the `Host` header and the name in the certificate are unchanged. Any other port, and any host that is not a test host, keeps its port. A value that is not a port number is ignored. | The test website listens on a free port. With the port in the URL, the host folder and every hash in a marked path would differ from run to run, and no golden tree could be committed. |
| `SLURPO_TEST_CA` | `testCertificateAuthorities()` | The path of a PEM file whose certificate authority is trusted as well. The function returns Node's default authorities (`tls.getCACertificates("default")`) with the file's added, or `undefined` for "Node's defaults" when the variable is not set. A file that cannot be read is an error. | The `redirects` scenario and the two-scheme rules need `https`. |
| A second test domain, `slurpo-other.test` | `TEST_DOMAINS`, `isTestHost` | Counts as a test host like `slurpo.test`. | `scope: subdomains` needs a host outside the registrable domain `slurpo.test`. |

None of the three can send a request off the machine: the port map only chooses a port, and only for a name that `guardedLookup` resolves to `127.0.0.1`. The client's connector is therefore `buildConnector({ lookup: guardedLookup, ca: testCertificateAuthorities() })`, called with the port replaced by `testPort(hostname, port)` and everything else as undici gave it.

The connector must itself call `assertHostAllowed(hostname)`, the same check as `assertUrlAllowed` for a place that has a host and no URL, before anything else. `guardedLookup` is only asked about names: a host that is written as an address, such as `http://192.0.2.1/`, is never looked up, so the lookup alone would let it through. `test/http/guard.test.ts` builds an agent this way and shows that it reaches the test website over both schemes and is refused for every other host, names and addresses alike.

### 4.2 Logins

urls 11 says which requests get credentials. This is the rest.

**Who does what.** The command (`ops/mirror.ts`, `ops/get.ts`) resolves every secret reference of the site once, at step 2 of 3.1, before any request. It wraps each value in phase 1's `Secret`, builds one `Auth` for the run with `createAuth`, and hands it to `runCrawl`. `http/auth.ts` implements `Auth`. It is given resolved values only: it never imports `config/secrets`, and never reads the environment or a file. The fetch job and the robots gate call `headersFor` and `storeCookies` and know nothing of where a login came from.

```ts
// http/api.ts
interface AuthSettings {
  startUrls: string[];                            // as written in the project file, normalised: they decide the hosts
  basic?: { username: Secret; password: Secret }; // resolved
  headers?: Record<string, Secret>;               // resolved; names as written
  now?: () => Millis;                             // for the expiry of cookies; default: the machine's time
}
interface Auth {
  /** Authorization, the headers of auth.headers, and Cookie: all that this request gets, by the rules below. */
  headersFor(url: string): Record<string, string>;
  /** The jar's cookies for this URL alone, or null. headersFor already includes them. */
  cookieHeader(url: string): string | null;
  /** The Set-Cookie lines of an answer. Returns how many cookies are new or have another value. */
  storeCookies(url: string, setCookie: string[]): number;
  /** The text of a cookies.txt. The command reads the file. */
  loadCookiesFile(text: string): { added: number; skippedLines: number[] };
}
/** A login setting that cannot be sent. It names the setting, never a value. The command exits with 2. */
class AuthSettingsError extends Error { setting: string }

// http/auth.ts
function createAuth(o: AuthSettings): Auth;       // throws AuthSettingsError
```

- `AuthSettings.startUrls` are the start URLs and not the anchors, because urls 11 gives an anchor that came from a redirect no login.
- Every run has an `Auth`, also for a site without `auth` and for `slurpo get`: the jar is always kept.
- **Room for phase 4.** A saved browser session is a third source of cookies beside the file and the answers. It will be one more optional field of `AuthSettings` and one more way to fill the same jar. Nothing else of the interface changes, and nothing is built for it now.

| Topic | Rule |
|---|---|
| When secrets are read | Once, at step 2 of 3.1, by the command, with `resolveSecretString` and the environment of the command. A missing variable or file ends the command with exit code 5 and names the reference (`project-file.md`, section 10). No request has been made by then. |
| Where they live | In memory, inside `Secret` objects, for the length of the run: in `AuthSettings`, and inside the `Auth` built from it. `SiteSettings.auth` holds the strings as written, with their references, and never a value. Never in an event, a log, the database or an error message. |
| `auth.basic` | `Authorization: Basic` and the base64 of `username:password` as UTF-8. A user name that holds `:` is exit code 2: `createAuth` throws `AuthSettingsError`. |
| `auth.headers` | Each header is added as written. A name that is not a valid header name, a value that a header cannot hold, and the names `Host`, `Connection`, `Content-Length`, `Transfer-Encoding`, `Accept-Encoding` and `User-Agent` are exit code 2: the command checks the names before it resolves anything, and `createAuth` throws `AuthSettingsError` for a resolved value that a header cannot hold. A `Cookie` header given here is joined with the jar's cookies by `; `, in `headersFor`. |
| Which requests | `auth.basic` and `auth.headers`: only URLs whose bare host and port are those of a start URL as written, and only over `https` when all start URLs of that host are `https` (urls 11). The rule is applied to every request on its own, so a redirect never carries them to another host. `robots.txt` and sitemaps of those hosts get them too. |
| `auth.cookies_file` | Netscape `cookies.txt`: one cookie per line, seven fields separated by tabs: domain, `TRUE` or `FALSE` for subdomains, path, `TRUE` or `FALSE` for secure, expiry in seconds since 1970 (`0` for none), name, value. A line that starts with `#HttpOnly_` is a cookie with that prefix removed. Other lines that start with `#`, and empty lines, are skipped. A line with fewer than seven fields gives the note `cookies-file-line` with its number, and is skipped. A file that cannot be read is exit code 2. Expired cookies are dropped. The command reads the file and passes its text to `loadCookiesFile`, which returns the numbers of the skipped lines; the command sends the notes. |
| The jar | One `tough-cookie` jar per run, in memory. It is filled from the file, and from the `Set-Cookie` lines of every answer, `robots.txt`, redirects and errors included. The usual cookie rules decide which request gets which cookie; cookies are not limited to the start hosts. Nothing is written to disk in phase 2. |
| The repeat after a cookie | A URL that redirects to itself is asked once more inside the same job if that answer stored a new cookie (urls 8): `storeCookies` returned more than 0. It does not count as an attempt. |
| 401 | On a start chain: the run ends at once, exit code 5, with the `WWW-Authenticate` scheme in the message and no secret. Elsewhere: `auth-required` for that URL. |

### 4.3 The commands

Global options are those of the plan, section 6. Each command's last event is `result`.

**`slurpo mirror <site> [--max-files N] [--fresh] [--dry-run]`**

| Option | Meaning |
|---|---|
| `<site>` | A name under `sites:`. An unknown name is exit code 2. |
| `--max-files N` | Replaces `limits.max_files` for this run. It is not part of the fingerprint. |
| `--fresh` | Deletes the site's state under the lock before the run (store 10). Files in the mirror stay and are replaced as their URLs are saved again. Slurpo deletes no file it has no row for. |
| `--dry-run` | As urls 7 says: `robots.txt` of the start hosts, the start URLs and their redirects are asked; one `decision` event is sent for each start URL and each distinct discovery on those pages; nothing is saved and the state folder is not touched, so no lock is taken. With `--fresh` it is exit code 2. Exit code 0, or 1 or 5 as in 3.5 when no start URL could be read. |

The command is steps 1 to 16 of 3.1, the loop, and 3.5.

**`slurpo get <url>… [--output <folder>]`**

A mirror without a project file.

| Topic | Rule |
|---|---|
| Settings | The built-in defaults of `project-file.md`, section 5, with the given URLs as `start_urls`. No rules, no login. |
| Output | `--output`, or the current folder. Host folders appear directly in it, as in any mirror. |
| State | `<output>/_slurpo/_state/`, with the site name `get`. `naming.md` keeps `_slurpo` free of URLs, and names under it that start with `_` free of tools. So the folder holds the mirror and all that is known about it, and a second `slurpo get` with the same output continues the first. |
| `--state-dir`, `SLURPO_STATE_DIR` | If given, the state goes there, under the site name `get-` and the first 12 hex characters of the SHA-256 of the absolute output path. So two outputs never share one state. |
| `.gitignore`, `slurpo.yaml` | Not written. |
| Everything else | As `slurpo mirror`. `startRun` gets the command `get`. |

**`slurpo localize <site>`**

Opens the store as a writer, `startRun({ command: "localize" })`, `runLocalizePass`, `collectRaw` if the flag is set, the summary, `endRun({ outcome: "completed", crawlFinished: false })`. It makes no request and fixes no path. If the site has no database, it ends with exit code 1 and the problem `no-state`, and creates nothing. A stop signal ends it between two documents with 130 or 143.

**`slurpo serve <site> [--port N]`** and **`slurpo serve --dir <folder> [--port N]`**

The four rules of localize 12 hold. The rest:

| Topic | Rule |
|---|---|
| What is served | The site's `output` folder, or with `--dir` the folder named, which is how a `slurpo get` mirror is viewed. No database is opened and no lock is taken, so it can run beside a crawl. Giving both a site and `--dir`, or neither, is exit code 2. A `--dir` folder that does not exist is exit code 1. No project file is read with `--dir`. |
| Address | `127.0.0.1` only. |
| Port | `--port`, default 4710. `--port 0` takes a free one. A port in use is exit code 1 and names the option. |
| Methods | GET and HEAD. Anything else is 405. |
| The path | Decoded once as UTF-8 (localize 12). A path that does not decode, holds a NUL or a backslash, has a segment `..`, or leaves the folder through a link on disk is 404. |
| Never served | Anything under `_slurpo/_tmp/` and `_slurpo/_state/`: 404. |
| Headers | `Content-Type` from the extension by naming 4, `application/octet-stream` for one it does not know, no `charset`. `Cache-Control: no-store`, so a page that was localized again is seen at once. `Content-Length`. No other header. |
| `/` | The `index.html` at the top of the mirror if there is one (phase 9 writes it). Otherwise 404. |
| What it prints | One `message` event with `http://127.0.0.1:<port>/`, and one with the address of each start URL's file when the site has a database to look it up in. With `--dir` only the first is printed. |
| The end | It runs until the stop signal and returns 0. |

`startMirrorServer` is the same server as a function, for the tests that read a mirror back.

### 4.4 The end-of-run summary

One `summary` event, sent by `mirror`, `get` and `localize` just before `endRun`. Counts come from `counts()` and from what the run itself counted.

```ts
interface SummaryEvent {
  type: "summary";
  site: string; command: "mirror" | "get" | "localize"; run: number;
  ended: "finished" | "stopped-short" | "stopped" | "login" | "no-start" | "localized";
  seconds: number; requests: number; bytes: number;       // of this run; bytes are decoded bytes received
  saved: number;                                           // URLs that got a copy in this run
  totals: { copies: number; waiting: number; redirected: number; failed_retry: number; failed_final: number; blocked: number; skipped: number };   // the whole database
  blocked_by: Record<string, number>;                      // decision codes of this run's new blocks and skips
  failed_by: Record<string, number>;                       // request codes of this run's failures
  rejected: Record<string, number>;                        // links that did not normalise, per code (urls 7)
  rule_timeouts: number;                                   // URLs blocked with rule-timeout (urls 12)
  hosts_closed: { host: string; reason: string; anchor: boolean }[];
  resumed: { died: boolean; refetched: number; files_missing: number };
  localized: { written: number; unchanged: number; removed: number; serialised: number; failed: number } | null;   // null when the pass did not run
  mirror_dir: string;
}
```

The CLI prints it as a few lines, for example:

```
docs: finished in 12m 04s. 1,204 requests, 38.2 MB.
  saved 1,180 (1,180 in the mirror), 14 redirects, 6 failed (4 will be tried again), 212 blocked, 9 skipped
  blocked: 180 out-of-scope, 30 robots, 2 rule-exclude
  pages written 402, unchanged 0; 1 page was written by the fallback
  mirror: mirrors/docs
```

When the pass did not run, the last lines say that pages are not rewritten yet and name `slurpo localize <site>`.

### 4.5 Events

The core never prints (plan, section 3). Phase 1 defined `project`, `problem`, `notice`, `message`, `config`, `schema`, `check`, `file` and `result` in `src/core/events.ts`. Phase 2 adds these to the same union, under the same rules: plain JSON, snake_case, `/` in paths, never a secret.

| Type | Sent | Fields |
|---|---|---|
| `crawl` | Once, when a run starts. | `site`, `command`, `run`, `start_urls`, `mirror_dir` (absolute, with `/`), `resumed` (true when the database had rows) |
| `decision` | When a URL's row is created, and when its result changes (blocked to allowed, or one code to another). Not for a repeat of the same result. In `--dry-run`, once per distinct discovery. | As urls 7: `url`, `kind` (`page`, `needed`, or `sitemap` for a sitemap file), `allowed`, `code`, `detail` (the JSON value itself, not its text; null when the code has none), `depth`, `source`, `found_on` |
| `fetch` | When a fetch job ends. | `url`, `code` (the request code), `status`, `media_type`, `bytes`, `path` (when saved; relative to the mirror folder), `attempts`, `ms` |
| `wait` | When a host is made to wait longer than its gap. | `host`, `ms`, `cause`: `retry-after`, `retry` or `crawl-delay` |
| `host` | When a host or origin is closed. | `host`, `origin` (when only one origin), `reason`, `anchor` |
| `note` | For every warning and notice the four specifications name. | `severity` (`warning` or `notice`), `code`, `message`, and where they apply `url`, `host`, `rule`, and `count` for a note that counts something (files missing, links rejected, URLs fetched again) |
| `progress` | At most once a second, and only when a number changed. | `site`, `stage` (`crawl` or `localize`), `saved`, `waiting`, `in_flight`, `failed`, `bytes`; in the pass also `done` and `total` |
| `store` | When the engine stops taking URLs because the WAL file is over its hard limit, when it goes on, and when it gives up (3.3, store 14). | `site`, `action` (`waiting`, `resumed` or `gave-up`), `cause` (`wal-over-limit`), `wal_bytes`, `limit_bytes`, `waited_ms` |
| `summary` | Section 4.4. | |

A wrong project file or a wrong option is still a `problem` event, as in phase 1.

In text mode the CLI prints `note`, `host`, `store`, `summary`, `problem` and `result`, a status line from `progress` on a terminal, and `fetch`, `wait` and `decision` only with `--verbose`. In `--json` mode it prints every event. In `--dry-run`, `decision` events are printed in both modes, in the layout of urls 7.

The types are in `src/core/events.ts`: one interface for each row (`CrawlEvent`, `DecisionEvent`, `FetchEvent`, `WaitEvent`, `HostEvent`, `NoteEvent`, `ProgressEvent`, `StoreEvent`, `SummaryEvent`), all in the union `SlurpoEvent`. The table below is the constant `NOTE_SEVERITY` there, and `NoteCode` is the type of its keys, so a note cannot be sent with a code that is not listed or with the wrong severity by mistake.

The codes of `note`:

| Code | Severity | From |
|---|---|---|
| `run-died`, `files-missing` | notice | store 10 |
| `naming-changed` | notice | naming 6 |
| `robots-ignored` | notice | urls 9 |
| `prefix-never-matches`, `slow-rule` | warning | urls 5, 12 |
| `directory-is-parent`, `start-moved`, `long-crawl-delay` | notice | urls 6, 9 |
| `no-sitemap`, `sitemap-failed`, `sitemap-truncated`, `sitemap-other-host`, `sitemap-is-saved-file` | warning | urls 10 |
| `cookies-file-line` | warning | Section 4.2 |
| `scheme-content-differs` | warning | naming 8 |
| `rejected-link` | notice | urls 7: one per page and code, with the count; never for `bad-scheme` |
| `localize-serialised` | notice | localize 9 |
| `localize-failed` | warning | localize 9 |
| `not-localized` | notice | localize 10: the pass did not run |

### 4.6 Exit codes

For `mirror` and `get`. The first row that applies wins.

| What happened | Code |
|---|---|
| Wrong option, unknown site, invalid project file, a key or value that is not built yet, a start URL that does not normalise, a `user_agent` or `auth` value that cannot be sent, an unreadable `cookies_file` | 2 |
| A secret reference that cannot be resolved | 5 |
| Another process holds the site's lock (`StoreBusyError`) | 4 |
| The database is from a newer Slurpo, or damaged (`StoreVersionError`, `StoreCorruptError`) | 1 |
| Stopped by SIGINT; by SIGTERM | 130; 143 |
| A URL on a start chain answered 401 | 5 |
| The WAL file stayed over its hard limit for ten minutes (`StoreWalError`, store 14) | 1 |
| A file could not be written (`StoreFileError`); an internal error (`StoreStateError`, "no free path", link rows out of step with the extractor); the offline guard refused a host | 1 |
| No start URL led to a saved file | 1 |
| An anchor host was closed, so the crawl stopped short | 1 |
| The crawl finished. Failed and blocked URLs do not change this in phase 2. | 0 |

`slurpo localize`: 0, or 1, 2, 4, 130 and 143 as above. `slurpo serve`: 0, or 1 and 2.

Not used in phase 2: 3 (`limits.max_error_rate` is a phase 3 key), 6, and 124 (no command has a timeout yet). A bot challenge is recognised from phase 3 on; in phase 2 it is an `http-error` like any 403.

### 4.7 Tests: the test website and its helpers

The scenarios of the plan, section 9, need more than phase 1's test website gives. Package 0 builds this once.

| Need | Rule |
|---|---|
| Stable host names | A scenario is crawled as `http://<scenario>.slurpo.test/` and `https://<scenario>.slurpo.test/`, without a port, through the port map of 4.1. More hosts of one scenario are labels before it: `www.scope.slurpo.test`, `cdn.assets.slurpo.test`. A host of another site is `<scenario>.slurpo-other.test`, and it may have labels before it too. The scenario is always the label just before the test domain. |
| `https` | The test website also listens with TLS, on a second port. A wildcard in a certificate covers exactly one label, so the certificate names `slurpo.test`, `*.slurpo.test` and `*.<scenario>.slurpo.test` for each scenario listed in `testsite/tls/names.ts`, and the same under `slurpo-other.test`. That list holds every scenario of the plan and `http`; a test fails when a scenario folder is not in it. The certificate, its key, its authority and the authority's key are committed under `testsite/tls/` and marked as test material. `node scripts/make-test-certificate.ts` makes the certificate again with the `openssl` command; tests never need that command. The keys are ECDSA on P-256, the certificates are valid from 2025 to 2125, and the authority carries a name constraint for the two test domains. |
| What a scenario sees | `ScenarioContext` gains `host` (lower case, without a port) and `scheme`, so one scenario can answer differently per host. It also gains `state`, a map that each test website keeps for each scenario, so that "the second request for this URL" starts from nothing in every test, and `settings`, the values a test passed for the scenario (`startTestsite({ settings })`), which is how `big` learns its number of pages. |
| A scenario for one test | `startTestsite({ scenarios })` takes scenarios that are not folders, for a test that needs behaviour no committed scenario has. |
| The request log | Each entry gains `scheme`, `connection` (a number per socket, from 1), `started` and `ended`: the times its request arrived and its response was complete, in milliseconds since the test website started, on a clock that never jumps. `ended` is also set when the connection closes first. `status` is 0 until the scenario has ended its response, and stays 0 when the connection closed before that. That is what "one connection per host at a time" and "gaps of at least 900 ms" are asserted from. |
| A scenario's project | Each scenario folder holds a `project.yaml` with a site named like the scenario. Package 0 writes the one of `basic`. |
| A crawl in a test | `mirrorScenario(t, name, overrides?)` starts the test website, sets the three environment variables for as long as the test runs, writes the scenario's `project.yaml` into a temporary project as `slurpo.yaml`, runs `mirror` in the process and returns the exit code, the events, the log of this run and the folders (`ScenarioRun`). `overrides` holds settings to lay over the site (`site`), the options of the command (`maxFiles`, `fresh`, `dryRun`, `stop`), the environment for secret references (`env`), extra project files (`files`) and the scenario's `settings`. `run.again(overrides?)` runs once more in the same folders against the same test website, for "a second run asks for nothing"; settings it passes are laid over those of the earlier run. Only one scenario runs at a time in a process, because the port map is read from the process environment; a second call while one is running is an error. Until `ops/mirror.ts` exists the helper loads it by name when called, and a test can pass its own `mirror`. |
| A crawl that is killed | `spawnCli(args, env)` runs the command line as a child process, for `kill -9`. The child always has `SLURPO_TEST_OFFLINE=1`; pass `testsite.env` to let it reach a test website that the test process runs. The handle gives the output so far, `waitForOutput(pattern)`, `kill()` and `ended`. `spawnNode(args, env)` does the same for a script of the test's own, such as a writer of the store. |
| Trees | `listTree(dir)` gives every file with its SHA-256 and size, paths with `/` and in NFC, in code-unit order. `matchGolden(t, name, dir)` compares it with `test/golden/<name>/` file by file, and `npm run golden:update` rewrites that folder; it runs the tests with `SLURPO_GOLDEN_UPDATE=1`. Both take `skip`, to leave out a state folder inside a mirror. Git converts no line ending under `test/golden/` and under a scenario's `files/` (`.gitattributes`), and ignores nothing there (`.gitignore`): a site may have a folder named `dist` or `node_modules`, which git leaves out everywhere else. |
| The clock | `fakeClock()` is a `Clock` whose `sleep` returns at once and adds to its time, for the pacing and retry tests. Its `random()` is 0 unless the test says otherwise. With `{ manual: true }` a sleep waits until the test calls `advance(ms)` or `runAll()`, and sleeps wake in the order of their times: for tests in which several jobs wait at once. |
| A request in a test of the test website | `testGet(url)` is one GET through the guard, the port map and the test authority, without the HTTP client. |
| Slow tests | A test file named `*.nightly.ts` is run by `npm run test:nightly` and not by `npm test`. Code shared with ordinary tests asks `isNightly()`. |

All of these are exported from `test/helpers.ts`; the code is in `test/helpers/`.

### 4.8 Smaller rules that had no owner

| # | Gap | Rule |
|---|---|---|
| 1 | `refetch` has the default `if-changed`, a phase 3 value. | Phase 2 fetches only what is missing, whatever the default says. `refetch: always` or `if-changed` written in the file stops `mirror` with exit code 2, by the rule for keys that are not built yet. The defaults of `revisit`, `limits.max_error_rate` and `log` are not read. Phase 2 deletes from `config/not-available.ts` the rows marked phase 2. |
| 2 | Who puts a media type into its usual spelling. | `http/media.ts`, once, before the type is stored or compared (urls 11, naming 4). |
| 3 | When the character set is detected. | At J11, by the fetch job. It needs the `Content-Type` header, which is not kept (localize 3). |
| 4 | A position that is lowered while its file is being saved. | `basis` (store 5). The job reads its row again at J11. |
| 5 | Both schemes of a URL in flight at once. | The naming-id section and the table of 3.4. |
| 6 | How a sitemap file is stored, and what its code is. | urls 10: a row with the sitemap mark, `sitemap-file`, `sitemap-read`. |
| 7 | A start URL that redirects for ever. | Cut at 10 hops (urls 4). |
| 8 | `robots.txt` is per origin, the queue is per bare host. | urls 11 and J3. |
| 9 | An endless or huge HTML page. | 32 MiB for a document (localize 2). |
| 10 | The `Referer` of a URL reached through redirects. | J5: follow `via_id` past redirect rows with `byId`. |
| 11 | Which page a blocked URL was found on. | `via_id` is kept for rows that were never allowed (store 4, 5). |
| 12 | A complete body whose row is no longer `fetching`. | `discard(body)` (store 3). |
| 13 | A disk that is full. | `StoreFileError`: the run ends with exit code 1. Rows are true, so the next run continues. |
| 14 | A robots mark in a header of a file that is not HTML. | J7a: `X-Robots-Tag` is read for every answer, before the body. |
| 15 | Twins and `max_files`. | A twin counts (urls 4). |
| 16 | Deciding again an alias row or a sitemap row. | Store 5: nothing for an alias; sitemap entries at depth 1. |
| 17 | Events for decisions. | One per new row or changed result, not per link (4.5). |
| 18 | `--fresh` and the files of the old mirror. | They stay and are replaced (4.3, store 10). |
| 19 | The state of `slurpo get`. | `<output>/_slurpo/_state/` (4.3). |
| 20 | Whether pages are localized after a crawl that did not finish. | The table of 3.5. |
| 21 | When paths are fixed, against the pass. | After the pass, in `endRun` (3.5). |
| 22 | A second signal, and Windows. | 3.6. |
| 23 | Test hosts without a port, and `https` in tests. | 4.1 and 4.7. |
| 24 | The list of unassigned code points of Unicode 15.0 (naming 3, step 4). | A generated constant in `naming/unassigned.ts`. The JSON file that the check scripts in `experiments/naming/` read is not in the repository. Python 3.12's `unicodedata` is Unicode 15.0 and gives the list without a download; the count and the SHA-256 in naming 3 confirm it. |
| 25 | A reader that holds a read transaction, so the WAL grows without end (found by E5). | The reader rules of store 11, and the writer's own limits: `walCheck()` in every loop that writes (3.3). |
| 26 | The slowest reader calls E5 found: counting by state, and a page of the file index before anything is localised. | Kept counts and the index `urls_files` (store 4, 11, 13). |

## 5. Work packages

Fifteen packages, numbered 0 to 14. After package 0, each file has one owner, and no two packages write the same file.

### Package 0: shared foundation

Built first, by one agent. Nothing else starts before it is merged.

| | |
|---|---|
| Files | `src/core/types.ts`, `clock.ts`, `site.ts`, `events.ts` (the events of 4.5); `src/core/store/api.ts` (every type and interface of store 3, 6 and 13, and the store's error classes; no other code); `src/core/naming/fold.ts` (`fold`, `EXTENSION`, `isWellFormedPath`); `src/core/urls/normalise.ts` (the code printed in urls 2, with `bareHost`, `bareHostOf`, `originOf`, and `readLocation` of urls 8); `src/core/http/guard.ts` (the additions of 4.1); `src/core/http/api.ts` (the interfaces of 4.1 and 4.2, and their two error classes; no other code); `src/core/extract/css-tree.d.ts` (types for the part of css-tree that the extractor and the localizer call); `testsite/server.ts`, `testsite/main.ts`, `testsite/tls/`, `scripts/make-test-certificate.ts`, `testsite/scenarios/basic/project.yaml`; `test/helpers.ts` and `test/helpers/` (4.7); its own tests in `test/foundation/`, `test/naming/fold.test.ts`, `test/urls/normalise.test.ts`, and more in `test/http/guard.test.ts` and `test/testsite/`; `package.json` (the packages of section 6, the scripts `golden:update` and `test:nightly`); `.gitattributes` and `.gitignore` for `test/golden/` and for the files of the scenarios. |
| Implements | Section 1 "Shared types", 4.1 (guard), 4.5, 4.7 here. |
| Provides | Every shared type; the store interface as a TypeScript file; the test helpers. |
| Tested alone | The guard's port map and second domain; the test website on two domains and with TLS; `fakeClock`; `listTree`; that `store/api.ts` compiles. |
| Size | Medium |
| Model | The strongest. It fixes every contract, and a slip here is paid for fourteen times. |

Three files change owner when package 0 is merged, each with its test: `urls/normalise.ts` and `test/urls/normalise.test.ts` go to package 2, `naming/fold.ts` and `test/naming/fold.test.ts` to package 1, `http/guard.ts` and `test/http/guard.test.ts` to package 5. A fourth, `extract/css-tree.d.ts`, goes to package 6, which extends it when it or package 7 needs more of css-tree. `store/api.ts`, `http/api.ts`, `types.ts`, `clock.ts`, `site.ts`, `events.ts`, `testsite/server.ts`, `testsite/tls/` and `test/helpers/` stay with the coordinator: a package that needs a change there asks for it.

`readLocation` is in `urls/normalise.ts`, which package 2 owns, and is used by package 5. So package 0 writes it, and neither of the two has to touch the other's file.

### Packages 1 to 14

| # | Package | Files | Implements | Depends on | Tested alone against | Size | Model |
|---|---|---|---|---|---|---|---|
| 1 | Naming | `src/core/naming/` (`candidates.ts`, `claim.ts`, `media-types.ts`, `unassigned.ts`), `test/naming/` | naming 2 to 6, 9 | 0. `PathClaims` from `store/api.ts`, with a map in memory standing in for the store. | The 123 rows of naming 13 and the 16 groups of naming 14, each group in every order; properties 1 to 7 of naming 12 (property 7 on all three systems). `experiments/naming/cases.mjs`, `prop.mjs` and `tree.mjs` become the tests; `second.py` is the second opinion. | Medium | Mid-tier |
| 2 | URLs and rules | `src/core/urls/rules.ts`, `scope.ts`, `decide.ts`, and `normalise.ts` from package 0, to which it adds `readable`; `test/urls/` | urls 2 to 7, 12 | 0, `tldts` | The tables of urls 2 (74 rows), 4 (17 rows) and 6 (29 rows, now against `tldts`); properties 2, 3, 4 and 6 of urls 15. `experiments/urls/t-norm.mjs`, `t-decide.mjs`, `t-order.mjs`, `t-misc.mjs` and `vmtest.mjs` become the tests. | Medium | Mid-tier |
| 3 | Robots and sitemaps | `src/core/urls/robots.ts`, `sitemap.ts`; `test/urls/robots.test.ts`, `sitemap.test.ts` | urls 9, 10 | 0 | The 26 rows of urls 9, the table of the three `robots` values, the marks table, property 5 of urls 15, the `lastmod` forms. `t-robots.mjs` and `t-sitemap.mjs` become the tests. | Small | Mid-tier |
| 4 | State store | `src/core/store/` (`db.ts`, `schema.ts`, `site-store.ts`, `files.ts`, `lock.ts`), `test/store/` | store, all of it | 0. A three-line claim stands in for naming in its tests. | The 20 transitions and the two code tables of store 5; the 12 invariants after random sequences of calls, the counts and the file index among them; the six reader rules of store 11, as tests that `SiteReader` holds no read transaction after any call returns; `kill -9` after each step of A1 to A8 and B1 to B9 in a child process; the replay of moves, with the cases of naming 6; the lock (`lock-holder.mjs`, `lock-try.mjs`); `startRun` after a run that died; `verifyCopies`; `collectRaw`; the queue queries (`check1.mjs` to `check4.mjs`, `schema.sql`); property 8 of naming 12 once package 1 exists. **As a nightly benchmark, not a unit test:** the twelve marks of store 14 ("Marks the store must meet") on E5's data, starting from the scripts in `experiments/e5/`; and the list "What E5 did not measure" there says what those scripts do not yet cover. | Large | The strongest |
| 5 | HTTP | `src/core/http/client.ts`, `decode.ts`, `media.ts`, `auth.ts`, and `guard.ts` from package 0; `test/http/` | 4.1, 4.2 here, as the interfaces `HttpClient` and `Auth` of `http/api.ts`; urls 8 (redirect answers; it calls `readLocation`, which package 0 wrote), 11 (headers, logins, what counts as a page) | 0, `undici`, `tough-cookie` | The test website, with a small scenario of its own (`testsite/scenarios/http/`): each `Content-Encoding`, a body cut short, a slow body, each row of the failure table, the `Location` forms, the `Referer` table (`t-ref.mjs`), the login host rules, a `cookies.txt`, the offline guard. | Medium | Mid-tier, reviewed by the strongest: streams and aborts are easy to get subtly wrong |
| 6 | Extractor | `src/core/extract/`, with `css-tree.d.ts` from package 0; `test/extract/` | localize 2 to 6 | 0, `parse5`, `css-tree` | Every row of the tables of localize 4 and 5; the `srcset` and refresh steps; the character-set table; masking; properties 7 to 10 of localize 13. `experiments/localize/proto.mjs` and `cssfind.mjs` are the reference, with the differences localize lists; `t1.mjs` to `t9.mjs` become tests. It also fixes the place-with-span type that package 7 reads. | Medium | Mid-tier, with the prototype beside it |
| 7 | Localizer | `src/core/localize/`, `test/localize/` | localize 7 to 10 | 0, 6. The pass needs package 4 for its last tests. | The tables of localize 7 and 8; `relative` and its six rows; properties 1 to 6 and 11 of localize 13; the fallback; the pass against the store, run twice. It can start on `relative`, escaping, splicing and the check with package 6's type alone. | Large | The strongest |
| 8 | Pacing, retries and frontier | `src/core/crawl/pacer.ts`, `retry.ts`, `frontier.ts`, `robots-gate.ts`; `test/crawl/` | urls 9 (fetching `robots.txt`), 11 (pacing, retries, closing a host); store 12 | 0. A fake of five store calls, then package 4. `robots-gate.ts` is written against `HttpClient` and `Auth` of `http/api.ts` and the robots signatures of section 1, and its tests use a fake of each until packages 3 and 5 are merged. It is finished in the second half, with the code of 3, 4 and 5. | With `fakeClock`: gaps never below the delay, jitter only adds, `Retry-After` holds the whole host, each closing rule, the 24-hour and 30-day use of `robots.txt`, more than 256 hosts, a closed origin on an anchor host and on another. | Medium | The strongest |
| 9 | Crawl run | `src/core/crawl/run.ts`, `job.ts`, `links.ts`, `seed.ts`, `summary.ts`; `test/crawl/run.test.ts` | Section 3 here | 1 to 6 and 8, as code | The `basic` scenario from end to end; a second run that asks for nothing; a changed rule that walks without a request; both schemes at once; a kill at each row of the journey. | Large | The strongest |
| 10 | Commands | `src/core/ops/mirror.ts`, `get.ts`, `localize.ts`, `serve.ts`; `src/cli/main.ts`, `render.ts`; `src/core/config/not-available.ts`; `test/cli/` | 4.3 to 4.6 and 4.8 rule 1 here | 7, 9, 11 | Each row of the exit-code table; `--dry-run` against its layout; the summary text as a snapshot; `get` continuing an earlier `get`. | Medium | Mid-tier |
| 11 | Serve | `src/core/serve/server.ts`, `test/serve/` | localize 12; 4.3 here | 0, and the media-type table of package 1 as data | Each row of the `serve` table, on a folder of fixture files. | Small | Small |
| 12 | Scenarios with many fixtures | `testsite/scenarios/assets/`, `names/`, `encoding/`, `redirects/`, each with its `project.yaml` | Plan, phase 2, task 4 | 0 | Each fixture list of localize 13 ("What the scenarios must contain") is a checklist. `names` also holds the URLs of naming 14 and of the plan (`CON`, `a:b`, trailing dots, 300-character names, names that differ by case). The `encoding` files are written by a small script, so their bytes are exact. | Medium | Mid-tier |
| 13 | Scenarios with behaviour | `testsite/scenarios/scope/`, `robots/`, `sitemap/`, `auth-basic/`, `traps/`, `big/`, each with its `project.yaml` | Plan, phase 2, task 4 | 0 | The rows of urls 15 ("Test website") name what each must offer. `big` generates its pages from a seed: 5,000 by default, 50,000 for the nightly test. | Medium | Small, with the list from urls 15 |
| 14 | Golden mirrors and acceptance | `test/mirror/` (one test file per scenario), `test/golden/<scenario>/`, `.github/workflows/nightly.yml` | Plan, phase 2, task 5 and every acceptance check | All | The golden tree of each scenario; the link check of localize 13; test 11 of localize 13 on the golden trees; the request-log assertions of urls 15; `kill -9` on `big`; `names` on the Windows runner; the nightly run of 50,000 pages under 500 MB. | Large | Mid-tier writes the tests. The strongest reviews every golden tree before it is committed: a wrong tree makes a wrong engine pass. |

Task 6 of the plan, the manual run on sites B and E, is not a package. It contacts real sites and needs the owner.

### Order

```
0  ->  1  2  3  4  5  6  11  12  13      all at once; each needs only package 0
       6  ->  7                           7 starts on the interface, and needs 6 and 4 to finish
       3 4 5  ->  8                       8 starts on fakes of the store, the client and robots, and needs 3, 4 and 5 to finish
       1 2 3 4 5 6 8  ->  9               first integration: a crawl of `basic`
       7 9 11  ->  10                     the commands
       10 12 13  ->  14                   second integration: every scenario, every acceptance check
```

| Stage | Packages | What is needed from earlier packages |
|---|---|---|
| A | 0 | – |
| B | 1, 2, 3, 4, 5, 6, 11, 12, 13, and the first halves of 7 and 8 | Interfaces only: `store/api.ts`, `http/api.ts`, `types.ts`, the signatures of section 1. |
| C | The second halves of 7 and 8 | The code of 4 and 6 for package 7; of 3, 4 and 5 for package 8, whose `robots-gate.ts` is finished here. |
| D | 9 | The code of 1 to 6 and 8. This is where the four specifications first run together, and where a gap in this document will show. |
| E | 10 | The code of 7, 9 and 11. |
| F | 14 | Everything. |

Nine packages can run at once in stage B. Stages D and F are the two integration points and should be done by the agent that knows this document best.

The worktree or branch of a package must be cut from `main` after package 0 is merged there, and for a later stage after the packages it needs are merged. One cut earlier has neither the specifications nor the foundation.

## 6. npm packages

| Package | Used by | Version | Licence | In the plan? |
|---|---|---|---|---|
| `undici` | `http/client.ts` | 8.14 or later in the 8 line: `^8.14.1` in `package.json`, 8.14.1 installed | MIT | Yes |
| `parse5` | `extract/`, `localize/` | 8.1.1 exactly | MIT | Yes |
| `css-tree` | `extract/`, `localize/` (the tokeniser) | 3.2.1 exactly | MIT | Yes |
| `tldts` | `urls/scope.ts` (registrable domain) | `^7.6.10`, 7.6.10 installed | MIT | Yes |
| `tough-cookie` | `http/auth.ts` (the cookie jar) | `^6.1.1`, 6.1.1 installed | BSD-3-Clause | Yes |
| `robots-parser` | – | – | – | **Dropped.** Slurpo's own parser replaces it (urls 9). |

- No package is added that the plan does not name.
- `parse5` and `css-tree` are pinned to one version, because results depend on their exact behaviour and a change of either raises `EXTRACTOR_VERSION` (localize 6).
- They bring four packages with them: `entities` 9.0.0 (BSD-2-Clause, for parse5), `mdn-data` 2.27.1 (CC0-1.0) and `source-map-js` 1.3.0 (BSD-3-Clause) for css-tree, and `tldts-core` 7.6.10 (MIT) for tldts. `tough-cookie` uses the same `tldts`. All four are on the allowed list of `scripts/check-licences.ts`.
- `css-tree` 3.2.1 ships no TypeScript declarations, and `@types/css-tree` is not a package the plan names, so none is added. `src/core/extract/css-tree.d.ts` declares by hand the part that localize 5 uses: `tokenize`, `tokenTypes`, `tokenNames`, and `decode` and `encode` of `ident`, `string` and `url`. It covers only what Slurpo calls, and is extended, not replaced, when a package needs more. `test/foundation/css-tree.test.ts` compares it with the running library.
- `parse5` 8.1.1 ships its own declarations (`dist/index.d.ts`), with the source places of elements and attributes that localize 4 needs; the same test compiles against them. `undici`, `tldts` and `tough-cookie` bring their own too.
- Nothing is needed for character sets (`TextDecoder`), gzip and Brotli (`node:zlib`), hashes (`node:crypto`), the database (`node:sqlite`), sitemap XML (Slurpo's own scanner) or the `cookies.txt` format (Slurpo's own reader).
- `tldts` should be called as `getDomain(host, { allowPrivateDomains: true })`; package 2 confirms the option against rows 15 to 19 of the scope table (urls 6).

## Decisions made in the review

These were not ruled on by the lead architect and not owned by any of the four documents. Each is applied in the document named.

1. "Alias record" became "redirect record"; "alias" is the two-scheme pointer only (urls, naming, store).
2. The number of a place is its sequence number, `seq`; "position" is the three counters only (localize, store).
3. The column `links.kind` and its fields became `code` (store, localize).
4. `basis` on `save`, `done` and `redirected` (store 5).
5. `via_id` is kept for rows that were never allowed, so the tie rule of urls 7 can be applied (store 4, 5).
6. `resetPositions` clears `due`, and `requeueFailed` takes only rows with a position (store 5).
7. `documents` returns `Doc` rows with `rival` (store 3, 7).
8. `byId`, `discard`, the `outcome` filter of `urls`, and `StoreFileError` (store 3).
9. A sitemap file is a row with the codes `sitemap-file` and `sitemap-read` and its level in `depth` (urls 7, 10).
10. `host-closed` is also a request code, and an unreachable `robots.txt` is handled per origin as in the table of urls 11.
11. The redirect chain of a start URL is cut at 10 hops (urls 4).
12. `NORMALISE_VERSION` and `URLS_VERSION`, and the form of the fingerprint (urls 2, 4).
13. `max_files` counts URLs that hold a copy; a twin counts (urls 4).
14. A document above 32 MiB is `too-large` (localize 2).
15. The localize pass runs after a finished crawl and after one that stopped short, and not after a signal, a failed login or an internal error (localize 10, 3.5 here).
16. The stated exceptions to "structure unchanged" (localize 9, 13).
17. Everything in section 4 of this document.

## Decisions by the lead architect on the review's questions

Made on 29 December 2026.

1. **Hosts beyond 256.** Left as it is. A host without a place waits until an open host runs dry. No target site comes near 256 hosts with waiting URLs. If a `scope: any` crawl shows the wait in practice, add a rule that takes the place of the host that has held one longest.
2. **`slurpo serve --dir <folder>`.** Added (4.3), so a `slurpo get` mirror can be viewed. It belongs to work package 11 for the server and package 10 for the option. The plan's command table says the same.
3. **HTTP/2.** Stays off in phase 2, so that "one connection" is one request on the wire. If a target site answers HTTP/1.1 badly, the pacer gains a count of streams and HTTP/2 is turned on per host.

## Changes after experiment E5

Made on 29 December 2026, on the lead architect's rulings. All are owned by `state-store.md`; this document only calls them.

1. `node:sqlite` stays (store 14, "Decision D5 after E5").
2. The WAL file has a soft and a hard limit, and the loop takes no new URL above the hard one (3.3, the `store` event of 4.5, `StoreWalError` in 4.6).
3. Readers obey six rules, and counts by state are kept, not scanned (store 11).
4. The file index has its own partial index (store 13).
5. Work package 4 has a nightly benchmark with twelve marks that replace E5's pass marks (section 5, store 14).

## Open questions

None.
