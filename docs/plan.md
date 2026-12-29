# Slurpo plan

Slurpo is a cross-platform, command-line-first tool that downloads whole websites for offline use. It is an alternative to SiteSucker, the macOS app. This document is the build plan. It was written on 24 December 2026, before any application code existed.

**How to use this plan.** Each phase in section 8 is meant to be handed to a separate coding session that has only this repository. Before starting a phase, read sections 1 to 6 (what Slurpo is and how it is shaped), the phase itself, and section 9 (testing). Section 7 lists experiments that must run before certain phases. When a phase or experiment changes a decision, update this file in the same change.

**Where the background is.** `reports/SiteSucker alternative app research.md` is the research report, including the full SiteSucker 6.2 feature list in its section 5. `research_notes/` holds the evidence behind it. The report calls the command `app`; the real name is `slurpo`. The report was written from documentation and source code, and nothing was run, so this plan treats it as a starting point and departs from it in places (section 2).

## Contents

1. Requirements, answers and boundaries
2. What was checked, and where this plan departs from the report
3. Architecture
4. Main decisions
5. Project file format
6. Commands and exit codes
7. Early experiments
8. Phases
9. Testing
10. SiteSucker feature map
11. Models and the double-credit window
12. Check against the six requirements
13. Decisions to double-check, and smaller decisions already made
14. Sources for facts this plan depends on

## Words used in this plan

| Word | Meaning |
|---|---|
| Project | A folder containing a `slurpo.yaml` file. It is what you keep in git. |
| Site | One website to mirror, defined under `sites:` in the project file. |
| Mirror | The browsable offline copy of a site, a folder of ordinary files. |
| Localize | Rewrite links in saved HTML and CSS so they point at the local files. The word is SiteSucker's. |
| Tool | A program that Slurpo runs on downloaded files, defined under `tools:`. |
| Routine | An ordered list of steps, defined under `routines:`. |
| Step | One action in a routine: mirror a site, process files with a tool, run a command, and so on. |
| Schedule | A rule for when a routine runs by itself, defined under `schedules:`. |
| Run | One execution of a routine or a single command, with its own record and log. |
| State folder | `.slurpo/` inside the project. It holds everything Slurpo remembers between runs. It is never committed. |
| Derived files | Files made by tools from mirrored files, kept in `derived/`, outside the mirror. |

## 1. Requirements, answers and boundaries

### The six settled requirements

| # | Requirement |
|---|---|
| R1 | Runs on Windows, macOS and Linux. |
| R2 | Has a CLI that also works in Docker and GitHub Actions. |
| R3 | Keeps project configuration (URLs, rules and so on) in editable text files that work well in git. |
| R4 | Supports scheduled runs, run at startup, run at login and run as a service. |
| R5 | Supports routines: ordered steps that mix site downloads with commands. |
| R6 | Has steps that run external tools on downloaded content: page screenshots, thumbnails, OCR and audio. These are local, mostly command-line tools, not cloud APIs. |

### The owner's answers (24 December 2026)

| Question | Answer |
|---|---|
| Language | TypeScript on Node.js 24 or later. |
| Sites to mirror | Five real sites, described below. |
| Licence | Apache-2.0 for the open core. |
| Desktop GUI | A native app window is needed. It does not have to be in the core phases, but the design must allow for it. |
| Import SiteSucker documents | Yes, late and best-effort. |
| Link OCR text and audio back into pages | Optional and off by default. Site A below needs it, so it is planned early. |
| Where unattended runs happen | This Mac, GitHub Actions and Docker. Windows and Linux scheduling is tested on GitHub's hosted runners only. |
| Version history of mirrors | One copy per site, updated in place. A failed run must never damage the last good copy. Dated snapshots are a routine step the user adds. |
| Audience | A public open-source release, plus paid "Pro" features later: AI services, tools that run on cloud servers, saving crawled data to cloud storage and similar. |

### The five target sites

The real addresses are in `experiments/sites.local.yaml`, which is listed in `.gitignore` so they do not end up in a public repository. This plan refers to the sites by letter. The descriptions come from one plain request to each home page and `robots.txt` on 24 December 2026.

| Site | What it is | What makes it hard |
|---|---|---|
| A | WordPress story site, Vietnamese, behind Cloudflare. Its sitemap index lists 48 sitemap files, 35 of them for chapters at 1,000 URLs each, so about 40,000 pages. | It rate-limits: Cloudflare answered 429 after 12 pages at one request per second, and nothing at one request every 3 seconds (E1). `robots.txt` disallows `/wp-includes/`, where its jQuery lives. The owner reports that JavaScript turns part of each article into images, which then need Vietnamese OCR. E2 could not reproduce this: on 24 story pages and 9 loads in Chrome the article was ordinary text, so the plan treats site A as a plain-text site until the owner names a page that shows it. The page loads Cloudflare's JavaScript bot-detection script. |
| B | A static copy of site A on Cloudflare Workers. It is partial: 8 of 20 sampled site A stories exist on it, with identical text (E2). | Every request, including `robots.txt`, returns 401 with `WWW-Authenticate: Basic`. It is the test case for password-prompt login. It links to `/index.html` where the home page is `/`. |
| C | Custom story site (not WordPress), behind Cloudflare. | `robots.txt` disallows its search and `/api/` paths, so parts of it may load data by JavaScript. It answered every Wget request with status 520 and the E1 spike's with 200. |
| D | WordPress with the Madara theme, behind Cloudflare. | 25 external scripts, lazy-loaded images (`data-src`, `srcset`) and `admin-ajax` calls. `robots.txt` disallows `/wp-includes/`, which holds 11 scripts its pages need. |
| E | WordPress on nginx, no Cloudflare. On 24 December 2026 its story section returned 404; what remains is a blog (E1). | `robots.txt` has wildcard rules (`Disallow: *?replytocom`, `Allow: /*.js$`), which tests the robots parser. Its home page keeps old story links inside an HTML comment. |

All four public sites answered a plain request with status 200 and no challenge page. Three have sitemap indexes. None is a single-page JavaScript application. So the first job is a solid plain-HTTP crawler that handles tens of thousands of pages and updates cheaply. Browser rendering is needed for parts of pages, not for whole sites.

### Boundaries

- **Slurpo does not defeat bot protection.** It identifies itself honestly by default, obeys `robots.txt` by default and crawls slowly by default. It has no CAPTCHA solving, no challenge bypass and no browser-fingerprint disguise. When a site answers with a challenge page, Slurpo records the URL as blocked, stops that site after repeated blocks, and says so in its report and exit code.
- **The open core contains no cloud services.** Paid cloud features plug in through the extension points in phase 12 and live in a separate repository.
- **Until this plan, GPL and AGPL projects were read for ideas only.** With Apache-2.0 chosen, that stays the rule: no code is copied from HTTrack, Wget, resticprofile, Dagu, Browsertrix or single-file-cli. MIT and Apache-2.0 code may be reused with attribution.
- **Dependencies must be permissively licensed** (MIT, ISC, BSD, Apache-2.0 or similar), because Pro builds on the same core. CI fails on a GPL or AGPL dependency.
- **Mirroring other people's sites has copyright and terms-of-service limits.** That matters more once Pro offers crawling or storage as a paid service. This plan is not legal advice; get advice before selling those features.

## 2. What was checked, and where this plan departs from the report

Facts below were checked against current documentation or source on 24 December 2026. Sources are in section 14. Web pages were read through a summarising fetch tool, so exact wording should be re-read before being quoted elsewhere.

### Departures from the report

| Report said | This plan does | Why |
|---|---|---|
| Start with SiteOne Crawler as the first crawl engine, run as a subprocess, and write your own engine in phase 5. | Write Slurpo's own engine from phase 2. SiteOne, Wget and SiteSucker are used only as baselines in experiment E1. | SiteOne gives no per-file list of what it saved (its events carry no local path). It re-exports every page on every run. Its browser mode does not pass logins. Its "include" rules narrow a crawl where SiteSucker's widen it. Its last commit was on 27 September 2026 and its latest release is from June 2026. The report itself says a native engine is needed for ordered rules, update modes and pause/resume. An adapter would be throwaway work, and the project file would mean different things under different engines. |
| Rust (to reuse SiteOne's code) or Go. | TypeScript on Node. | Chosen by the owner. Playwright gives JavaScript rendering, logged-in crawling, screenshots and PDF in one maintained library. Node 24 is already on the development Mac. GitHub's runners ship Node and Chrome. |
| One binary per system. | An npm package and a Docker image first. A single-file binary is an experiment (E3). The desktop app in phase 13 is the planned no-Node install. | Node's single-executable feature is at stability "1.1 – Active development". It supports macOS arm64 only (not Intel) and not Alpine Linux. Playwright's maintainers say it "is not supposed to be bundled". |
| Six step types including `screenshot` and `notify`. | Five step types: `mirror`, `process`, `localize`, `run`, `wait`. Screenshots are a built-in tool used through `process`. Notifications are `run` steps. | Fewer concepts. A screenshot is one more tool that turns an input file into an output file. |
| Hash the saved file, because SiteOne gives nothing better. | Keep the bytes the server sent for HTML and CSS, and generate the browsable page from them. | It makes change detection exact, makes localizing repeatable, and makes linking OCR text into pages a repeatable pass. |
| Build the daemon and its service install first; native schedule entries later. | Build the daemon first, then all native entries in the same phase. | In Node there is no service-install library worth using, so the launchd, systemd and Task Scheduler files are written by Slurpo in both cases. They share one set of templates. |

### Facts that shaped the design

- **Node.js.** v24 is in maintenance LTS until 30 April 2028; v26 is active LTS until 30 April 2029. Running `.ts` files directly (type stripping) is stable from v24.12. The test runner `node:test` is stable. `node:sqlite` is at "1.2 – Release candidate" from v24.15 and needs no flag. The development Mac has v24.24.0 with SQLite 3.55.0.
- **Playwright 1.66.1** (Apache-2.0) can drive an installed Chrome or Edge with `channel: 'chrome'`, so no browser download is needed where one is installed. It saves cookies and local storage with `storageState`. Its `context.request` client shares the browser's cookie jar. PDF output is Chromium-only. `response.body()` is unavailable for redirects and unreliable for large files, so the browser is used to find URLs and Slurpo's own HTTP client fetches the bytes.
- **Crawlee 4** pulls in two native add-ons even when unused, and it has no record of local paths or validators. Slurpo does not use it.
- **Windows.** A task with logon type `S4U` (runs while logged off, no stored password) has no network access, so it cannot crawl. Running while logged off needs a stored password or the SYSTEM account. Tasks do not start on battery, stop when the machine goes onto battery and do not catch up missed runs unless told to.
- **systemd and cron disagree.** Cron runs a job when either the day-of-month or the day-of-week matches; systemd requires both. Translating such an expression needs two `OnCalendar=` lines.
- **GitHub Actions.** JavaScript actions run on `node24`. Docker container actions and service containers need a Linux runner. Hosted runners give administrator rights on all three systems, but whether user-level timers, a macOS GUI launchd domain and interactive Windows tasks work there is unverified (experiment E4).
- **Electron 45** (MIT) bundles Node 24.24.0, the same version as the development Mac, and can sign and notarise through Electron Forge. Tauri 2 needs a Rust toolchain and a Node program compiled to a binary as a "sidecar".
- **SiteSucker Pro is installed on the development Mac, at version 5.7.5.** Its documents use the `.suck` extension with a type that conforms only to `public.data`, so the format is opaque. Its scripting dictionary exposes every setting pane as readable properties (for example `url constraint`, `urls to exclude`, `paths to replace`, `patterns`, `file replacement`). Import therefore goes through AppleScript, not file parsing. The report describes version 6.2, which adds a few settings that 5.7.5 lacks.
- **On the development Mac:** Chrome, Edge, Tesseract 5.5.5 (English data only; Vietnamese is not installed), ImageMagick 7.1.2, ffmpeg 9.1, `sips`, and `say` with a Vietnamese voice. Docker, Go, Rust, Bun and libvips are absent. The npm name `slurpo` is unclaimed.

## 3. Architecture

### Shape

Slurpo is one Node.js program with a library core and thin front ends.

```
   CLI          daemon          desktop app / local web UI        Pro plug-ins
    |              |                      |                             |
    +--------------+----------+-----------+                             |
                              |                                         |
                      control API (JSON events, JSON-RPC)               |
                              |                                         |
 +----------------------------+-----------------------------------------+------+
 |                                 core library                                |
 |                                                                             |
 |  config        routine runner        scheduler         tool runner          |
 |  (YAML,        (steps, locks,        (cron, missed     (select files,       |
 |  schema,       timeouts, history)    runs, OS entry    run commands,        |
 |  secrets)                            templates)        track changes)       |
 |                                                                             |
 |  mirror engine                                                              |
 |    frontier -> fetcher -> extractors -> state store -> localizer            |
 |    (queue)     (HTTP)     (find links)  (SQLite +      (writes the          |
 |                 |                        raw files)     browsable copy)     |
 |                 +-- renderer (Playwright, optional)                         |
 +-----------------------------------------------------------------------------+
```

- **The core is a library.** It never prints, prompts or exits the process. It reports everything as typed events. The CLI turns events into text or JSON lines. The desktop app and Pro plug-ins use the same events and the same control API. This is what makes the later GUI cheap.
- **One `run` command, three ways to trigger it.** An OS scheduler entry, the built-in daemon, or an outside scheduler (cron, GitHub Actions) all end up calling the same code path as `slurpo run <routine>`.
- **External tools are commands.** Slurpo ships no OCR, image or speech code. A tool is a command line with placeholders. A few built-in tools (page text, screenshot, PDF) are exposed as `slurpo tool <name>` and obey the same contract, so they are tested and replaced the same way.

### How a mirror is built

1. **Seed.** The start URLs, and sitemap URLs if enabled, go into the frontier.
2. **Decide.** Each URL is checked against the site's rules, scope, robots rules and limits (section 5).
3. **Fetch.** The HTTP client downloads it, with per-host delays and connection limits. When the site's refetch policy allows, it sends `If-None-Match` and `If-Modified-Since`.
4. **Store.** Files that are never rewritten (images, fonts, PDFs, scripts) are written straight into the mirror folder. HTML and CSS are stored unchanged in the state folder, addressed by their SHA-256 hash.
5. **Extract.** Links are read from the stored HTML and CSS and go back to step 2.
6. **Localize.** A separate pass reads each stored HTML or CSS file, rewrites every link to a relative path if its target was saved and to an absolute URL if not, and writes the result into the mirror folder.

Localizing is repeatable. It can run after a crawl that was stopped half-way, after a later crawl changed what is saved, and after tools produced files that should be linked into pages. This removes SiteSucker's admitted weakness that stopping early leaves pages with unrewritten links.

Pages that need JavaScript are loaded in a browser. Slurpo saves the page as the browser sees it after scripts ran, records every URL the page requested, and fetches those URLs with its own HTTP client using the browser's cookies.

### Where things are kept

```
my-project/                      the project; commit this folder to git
  slurpo.yaml                    the project file
  scripts/                       your own scripts used by run steps and tools
  .gitignore                     written by `slurpo init`: ignores .slurpo/, mirrors/, derived/
  mirrors/<site>/<host>/...      the browsable copy
  derived/<site>/<tool>/...      files made by tools
  .slurpo/                       state; never committed
    sites/<site>/crawl.db        SQLite: every URL, its status, validators, hash, local path, links
    sites/<site>/raw/ab/cd...    HTML and CSS exactly as the server sent them
    sessions/<name>.json         saved browser logins, readable by the owner only
    runs/<run-id>/               run.json, events.ndjson, log.txt
    locks/                       lock files
    schedule/installed.json      what `slurpo schedule install` put into the OS
```

- **One database per site.** Sites can be crawled by separate processes and deleted independently.
- **Run history is plain JSON files.** They can be read without Slurpo.
- **Output locations can be moved** with `output:` per site and `state_dir:` or `SLURPO_STATE_DIR` for the state folder. In Docker and CI they are usually volumes or caches. A crawl must also be correct when the state folder is empty.

### File names

A URL always maps to the same path, on every operating system, so a mirror made on a Mac opens on Windows and tests have one expected result.

- Layout is `<host>/<path>`. A non-default port becomes `<host>_<port>`. `http` and `https` versions of a URL share one file.
- A URL ending in `/` becomes `index.html` in that folder. A page URL with no extension becomes `name.html`, or `name/index.html` when `ambiguous_as_folder: true`.
- The extension follows the media type the server sent when the URL has none or a wrong one.
- A query string becomes a suffix on the file name. A long one is replaced by a short hash.
- Names are always Windows-safe: no `< > : " / \ | ? *` or control characters, no trailing dot or space, no reserved names such as `CON` or `LPT1`. Each name is at most 200 bytes and the relative path at most 240 characters, shortened with a hash when needed.
- Two URLs that would differ only by letter case or Unicode form get distinct names, and the choice is recorded in the database so it never changes.

The full rules are written as a specification with a test table in phase 2.

### Extension points kept open from the start

These exist so the desktop app and Pro can be added without reshaping the core. They are internal until phase 12 fixes a public plug-in API.

| Point | Used by |
|---|---|
| Event stream and control API | CLI `--json`, `slurpo ctl`, desktop app |
| Tool contract | External programs, built-in tools, Pro cloud tools |
| Step types | Core steps, Pro steps such as "sync to cloud storage" |
| Secret providers (`${env:…}`, `${file:…}`) | OS keychain and Pro account tokens later |
| Config edits that keep comments | `slurpo config set`, SiteSucker import, desktop app |

## 4. Main decisions

Each decision has its reason and the strongest alternative. "Changes if" says what evidence would reverse it.

| # | Decision | Reason | Strongest alternative | Changes if |
|---|---|---|---|---|
| D1 | TypeScript on Node 24.15 or later. Source uses only type syntax that Node can strip, so development needs no build step. Type checking is `tsc --noEmit`. The npm package ships compiled JavaScript. | Owner's choice. One language for engine, browser automation, GUI and GitHub Action. | Go: one small binary and real Windows services, but weaker browser automation and a hand-built HTML rewriter. | E1 shows the engine cannot reach acceptable quality in Node (unlikely; the hard parts are language-neutral). |
| D2 | Slurpo's own crawl engine from phase 2; no external engine adapter. | Section 2. Ordered rules, update modes, resume, a file index and logged-in rendering all need engine internals. | Wrap SiteOne or HTTrack first, as the report proposed. | E1 shows the spike missing far more than Wget and SiteSucker on the real sites with no clear fix. Then add an HTTrack adapter as a second engine. |
| D3 | HTTP-first. The browser renders only sites or URL patterns that ask for it. | All five target sites serve complete HTML. Browser crawling is about ten times slower and heavier. | Browser for everything, as Browsertrix does. | Most future target sites turn out to be JavaScript applications. |
| D4 | Keep server-sent HTML and CSS in the state folder and generate the mirror from them. | Exact change detection, repeatable localizing, repeatable linking of derived files. | Rewrite files in place, as Wget and SiteSucker do. | The doubled disk use for HTML and CSS becomes a real problem. Then add compression before changing the model. |
| D5 | State in SQLite through `node:sqlite`, one database per site, in WAL mode. | Tens of thousands of URLs per site need an indexed, crash-safe store. Built into Node, so no native add-on. | `better-sqlite3` (native add-on, stable API). | E5 finds `node:sqlite` too slow, lossy after a kill, or changed incompatibly. The store sits behind one module so the swap is local. **After E5 it stays** (see the result under E5 in section 7). Revisit if a real crawl is bound by the store, meaning that hosts with work times `connections` approaches 500 saves a second. (changed after E5) |
| D6 | YAML 1.2 project file, parsed with the `yaml` package, validated by Zod schemas, with a JSON Schema generated from them for editors. | Comments, nested steps, regexes in single quotes without double escaping. The `yaml` package keeps comments on edit and gives line numbers for errors. Zod exports JSON Schema. | TOML: safer in-place editing in Rust, which no longer matters. | Comment-preserving edits prove unreliable in the GUI phase. Then the GUI writes whole sections, not single values. |
| D7 | Ordered include/exclude rules where the first match wins, then scope, then an assets rule. | One model that can express SiteSucker's fixed order and more. | Copy SiteSucker's order exactly. | Import in phase 10 finds SiteSucker behaviour that this model cannot express. |
| D8 | Regular expressions use JavaScript syntax and search anywhere in the URL unless anchored. | Native, fast, supports look-around. | ICU syntax through a WebAssembly engine, for exact SiteSucker compatibility. | Imported SiteSucker patterns often fail to translate. |
| D9 | Playwright (`playwright-core`) as an optional dependency, using an installed Chrome or Edge when present. | Section 2. No download needed on the dev Mac or on GitHub runners. | Drive Chrome directly over its debugging protocol. | Playwright's licence or packaging changes. |
| D10 | Five step types; routines are plain ordered lists with `finally`, not dependency graphs. | Enough for "mirror, process, command, mirror". Easy to read in a diff. | Dagu-style graphs with parallel branches. | Real routines need parallel sites. Then add a `parallel` group, not a graph. |
| D11 | Tools are argument lists with placeholders, never shell strings. Outputs go to `derived/`, never into the mirror. Work is skipped when input, command and tool version are unchanged. | File names and contents come from websites, so shell strings are unsafe. OCR and speech are slow, so skipping unchanged work is what keeps nightly runs short. | Per-file shell hooks as in HTTrack `-V`. | – |
| D12 | Three triggers over one command: OS scheduler entries, the daemon, an outside scheduler. Schedules live in the project file and are installed with `slurpo schedule install`. | Desktops should not need an always-running process; Docker has no OS scheduler; CI has its own. | Daemon only. | E4 shows native entries are unreliable on a system. Then that system uses the daemon registered as a login item. |
| D13 | On Windows, "service" means a Task Scheduler task with a boot trigger, restart-on-failure and a stored password or SYSTEM. A real Service Control Manager service through the WinSW wrapper is a documented recipe. | Node cannot speak the Windows service protocol without a native add-on or wrapper. A boot task gives the same behaviour for a downloader. | Bundle WinSW (MIT) and install a true service. | E4 shows boot tasks failing where a service would work, or users need service-only features. |
| D14 | Distribution order: npm package, Docker images, GitHub Action, then the desktop app as the no-Node install. A single-file CLI binary only if E3 succeeds. | Section 2. | Bun or Deno compiled binaries. | E3 shows a working single binary on all three systems. |
| D15 | The desktop app is an Electron shell around a local web UI. It talks to the core only through the control API and bundles its own Node runtime. | Electron bundles the same Node version, is MIT, signs and notarises, and gives one UI for the app window and for `slurpo ui` in a browser. | Tauri 2 with a Node sidecar: smaller, but needs Rust and a compiled Node binary, which D14 shows is fragile. | The single-binary route becomes solid and app size matters. |
| D16 | Apache-2.0 open core, contributions under the Developer Certificate of Origin, Pro code in a separate private repository, "Slurpo" name kept as a trademark. | Revenue is planned from services, which a permissive core does not undercut. Apache-2.0 allows reuse of MIT and Apache code and has a patent grant. | AGPL-3.0 core plus a contributor licence agreement and a commercial licence, which stops others selling a hosted fork. | The owner decides competitors hosting Slurpo is the main business risk. This must be settled before the first outside contribution is merged. |
| D17 | Default behaviour is polite: honest user agent, `robots.txt` obeyed, 1 connection and a 1 s delay per host, automatic back-off on 429 and 503. After a back-off the host keeps the slower pace for the rest of the run and the next runs. **Changed on 24 December 2026 after E1:** it was 2 connections and a 500 ms delay. Site A answered 429 after 12 pages at one request per second, so the old default (two requests a second) would have been blocked sooner. Site A itself needs `per_host: { connections: 1, delay: 3s }`. | Three target sites sit behind Cloudflare bot detection. A mirror that gets blocked is worth nothing. | SiteSucker's defaults (6 connections, no delay). | Another target site rate-limits at one request per second. Then the default delay rises again. |
| D18 | Old pages are not refetched on every run. Listing pages and sitemaps are refetched; other pages are revisited when their sitemap date changes or after `revisit.pages`. | WordPress pages rarely send usable validators, so "if changed" alone would refetch 40,000 pages a night on site A. | Conditional requests for everything on every run. | E1 shows the target sites do send reliable validators. |
| D19 | Tests use only a local test website. The HTTP client refuses non-loopback addresses when `SLURPO_TEST_OFFLINE=1`, which the test runner always sets. | "Tests never hit real sites" is enforced by code, not by habit. | Recorded HTTP fixtures. | – |
| D20 | No bot-protection evasion (section 1). | It is the line between an archiver and an attack tool, and it keeps the project publishable. | – | – |
| D21 | `robots` has three values: `obey` (the default), `pages-only` and `ignore`. With `pages-only`, `robots.txt` is checked for pages and followed links but not for a file fetched only because a page needs it to display. Rules addressed to `Slurpo` by name are obeyed in every mode. **Added on 24 December 2026 after E1, by the owner's choice.** | Sites A and D disallow `/wp-includes/`, so an obedient crawl leaves out jQuery and pages throw script errors offline (321 on site D's 23 sample pages). A browser fetches those files for every visitor. The default stays strict, so nothing is loosened unless the user asks. | Apply `robots.txt` to pages only by default. | Users set `pages-only` on most sites. Then it becomes the default. |

## 5. Project file format

### Rules of the format

- One file, `slurpo.yaml`, in YAML 1.2. `include:` can pull in more files so large projects can be split.
- `version: 1` is required. A newer Slurpo reads older versions; an older Slurpo refuses a newer one with exit code 2.
- **No secrets in the file.** Passwords and tokens are references: `${env:NAME}` or `${file:path}`. Saved browser logins live in the state folder.
- **No state in the file.** History, validators, locks and resume data live in the state folder, so a git diff shows only intent.
- **Unknown keys are errors.** `slurpo validate` reports the line and column and never ignores a key silently.
- **Regexes go in single quotes.** They use JavaScript syntax and search anywhere in the URL unless anchored with `^` and `$`.
- **Durations and sizes are strings with units:** `500ms`, `30s`, `5m`, `4h`, `7d`; `20KB`, `50MB`, `2GB`.
- **Paths are relative to the project folder** and use `/` on every system.
- No key is named `on`, `yes`, `no` or `off`, which older YAML parsers read as true or false.

### How a URL is decided

For every URL found, the first rule that applies wins:

1. A start URL is always allowed.
2. The site's `rules` are read top to bottom. The first rule that matches allows (`include`) or blocks (`exclude`) the URL.
3. A URL inside `scope` is allowed.
4. A URL that a page needs in order to display (image, stylesheet, font, script, media) is allowed when `assets: anywhere`.
5. Anything else is blocked.

An allowed URL must still pass `robots.txt` (unless `robots: ignore`), the limits and the file-type filter. With `robots: pages-only`, a URL fetched only because a page needs it to display (the kinds in rule 4) skips the `robots.txt` check; pages and followed links are still checked (D21). A redirect is followed only if its target is allowed, except from a start URL, whose redirect target (for example `www.` or `https`) is treated as part of the site.

`scope` values: `host` (the start URL's host, with and without `www.`, over http and https), `subdomains` (the registrable domain and everything under it, using the public suffix list), `directory` (the start URL's folder and below), `any` (no limit; needs `max_depth` or `limits.max_files` or validation fails), `rules-only` (only what `rules` include).

### One complete example

This file is valid against the version 1 format described here. It shows every top-level section.

```yaml
# yaml-language-server: $schema=.slurpo/project-v1.schema.json
version: 1

defaults:                          # apply to every site unless the site overrides them
  user_agent: "Slurpo/1 (+https://example.org/about-this-mirror)"
  connections: 4                   # across the whole site
  per_host: { connections: 2, delay: 500ms, jitter: 50% }
  timeout: 60s
  attempts: 3
  robots: obey                     # obey | pages-only | ignore
  refetch: if-changed              # never | always | if-changed
  log: [errors, warnings, summary] # also: media-types, history

presets:                           # named groups of settings a site can reuse
  wordpress:
    sitemaps: true
    rules:
      - exclude: { regex: '/wp-(admin|login|json)\b' }
      - exclude: { regex: '[?&](replytocom|share)=' }
      - exclude: { prefix: 'https://docs.example.com/feed/' }

sites:
  docs:
    use: [wordpress]
    start_urls:
      - https://docs.example.com/
    output: mirrors/docs
    scope: host                    # host | subdomains | directory | any | rules-only
    assets: anywhere               # in-scope | anywhere
    max_depth: 8                   # start URLs are depth 0
    limits: { max_files: 50000, max_file_size: 50MB }
    rules:                         # first match wins; preset rules come first
      - exclude: { regex: '/logout\b' }
      - include: { prefix: 'https://cdn.example.com/docs/' }
    revisit: { pages: 7d, assets: never }
    prune: false                   # true deletes local files whose pages have gone
    render:                        # load matching pages in a browser
      mode: browser                # http | browser
      only:
        - { regex: '/chapter/' }
      viewport: 1280x800
      save_delay: 1s
      materialize: [canvas, blob]  # save drawn or in-memory images as files
      scripts: remove              # keep | remove, in the saved page
    auth:
      session: docs                # captured once with `slurpo login docs`
    attach:                        # link tool results into pages when localizing
      - { from: ocr, as: text-after-image }
      - { from: narrate, as: audio-player, position: top }

  private-copy:
    start_urls: [https://copy.example.net/]
    output: mirrors/private-copy
    auth:
      basic:
        username: ${env:COPY_USER}
        password: ${env:COPY_PASSWORD}

tools:                             # programs you install yourself, plus built-ins
  shots:
    builtin: screenshot
    options: { full_page: true, format: png, viewport: 1280x800 }
    select: { media_type: [text/html] }
    output: "{path}.png"
  thumbs:
    command: [magick, "{input}", -thumbnail, 400x, "{output}"]
    select: { media_type: [image/png, image/jpeg, image/webp], min_size: 20KB }
    output: "{path}.thumb.jpg"
    concurrency: 4
  ocr:
    command: [tesseract, "{input}", "{output_base}", -l, vie+eng, txt]
    version_command: [tesseract, --version]
    select: { media_type: [image/png, image/jpeg], path: "**/_generated/**" }
    output: "{path}.txt"
    concurrency: 2
    timeout: 2m
  page-text:
    builtin: text
    select: { media_type: [text/html] }
    output: "{path}.txt"
  narrate:
    command: [./scripts/narrate.sh, "{input}", "{output}"]
    output: "{path}.m4a"
    concurrency: 1
    timeout: 10m                   # per file
    max_items: 200                 # per run

routines:
  nightly:
    lock: mirrors                  # routines that share a lock never overlap
    lock_wait: 30m
    timeout: 6h
    steps:                         # run in order; stop at the first failure
      - { id: docs, mirror: docs }
      - { id: shots, process: shots, input: docs }
      - { id: thumbs, process: thumbs, input: shots }
      - { id: ocr, process: ocr, input: docs }
      - { id: text, process: page-text, input: docs }
      - { id: audio, process: narrate, input: text }
      - { id: pages, localize: docs }
      - id: publish
        run: [./scripts/publish.sh, "{project_dir}/mirrors/docs"]
        if: "changed(docs)"
        timeout: 10m
      - { wait: 30s }
      - { id: copy, mirror: private-copy, continue_on_error: true }
    finally:                       # always runs, even after a failure
      - { run: [./scripts/notify.sh, "{status}"] }

schedules:
  nightly-3am: { routine: nightly, cron: "17 3 * * *", missed: run_once }
  at-login: { routine: nightly, trigger: login, delay: 5m }
```

### Key reference

| Section | Key | Meaning |
|---|---|---|
| top | `version`, `include`, `state_dir` | Format version; extra files to merge; where state lives. |
| `defaults` | any site key | Values every site starts from. Order of precedence: built-in defaults, `defaults`, presets in `use` order, the site itself. `slurpo config show --resolved` prints the result. |
| `presets` | name → site keys | Reusable groups. Lists such as `rules` are joined, preset first. |
| `sites.<name>` | `start_urls`, `output`, `scope`, `assets`, `rules`, `max_depth`, `limits` | What to fetch and where to put it. A start URL may be a local file of links (`file:` path). |
| | `user_agent`, `connections`, `per_host`, `timeout`, `attempts`, `robots`, `nofollow` | How to ask. `per_host.delay` is the gap between requests to one host; a longer `Crawl-delay` or `Retry-After` wins. `robots` is `obey`, `pages-only` or `ignore` (D21). |
| | `refetch`, `revisit`, `prune`, `sitemaps`, `ambiguous_as_folder` | How to update, and one naming choice. `refetch: never` fetches only missing files, `always` refetches everything, `if-changed` uses validators and the `revisit` ages. |
| | `render` | Browser rendering: `mode`, `only`, `viewport`, `save_delay`, `script` (a file injected into each page), `materialize`, `scripts`. |
| | `auth` | One of `basic`, `headers`, `cookies_file`, `session`. |
| | `attach` | How tool results are linked into pages (phase 7). `from` names a tool; `as` is the kind of link. |
| | `naming`, `file_types`, `transforms`, `hooks`, `scan`, `scan_attributes`, `modify`, `encoding`, `tidy`, `external_depth`, `save_error_pages`, `proxy`, `tls` | Phase 9 parity features: path replacement, media-type filters, page patterns, per-page scripts and the other SiteSucker settings mapped in section 10. |
| `tools.<name>` | `command` or `builtin`, `options`, `version_command` | What to run. Placeholders: `{input}`, `{output}`, `{output_base}` (output without extension), `{output_dir}`, `{path}` (input path relative to its root), `{url}`, `{media_type}`. |
| | `select`, `output`, `mode`, `concurrency`, `timeout`, `max_items`, `on_error` | Which files, where results go, `mode: each` (default) or `batch`, and limits. |
| `routines.<name>` | `steps`, `finally`, `lock`, `lock_wait`, `timeout`, `env` | The ordered steps and their guards. |
| step | `id`, one of `mirror` `process` `localize` `run` `wait`, `input`, `if`, `timeout`, `retry`, `continue_on_error`, `platforms` | `run` takes an argument list (no shell) or a string (run by `sh`, or PowerShell on Windows). `if` accepts `success` (default), `failure`, `always`, `changed(<step id>)`. |
| `schedules.<name>` | `routine`, `cron` or `trigger`, `timezone`, `missed`, `delay`, `run_as` | `cron` is five fields. `trigger` is `login` or `startup`. `missed` is `skip` or `run_once`. `run_as` is `user` (default), `user_background` or `system`. |

## 6. Commands and exit codes

Global options: `--project <folder or file>` (default: the nearest `slurpo.yaml` at or above the current folder), `--json` (one JSON event per line on standard output), `--quiet`, `--verbose`, `--no-color`, `--state-dir <folder>`. Slurpo never prompts when standard input is not a terminal.

| Command | What it does | Phase |
|---|---|---|
| `slurpo init [folder]` | Creates a starter `slurpo.yaml`, `.gitignore` and the editor schema. | 1 |
| `slurpo validate [--strict]` | Checks the project file. Errors carry line and column. `--strict` also fails on keys whose feature is not built yet. | 1 |
| `slurpo config show [--resolved]` | Prints the file, or every site with defaults and presets applied. | 1 |
| `slurpo config schema` | Prints the JSON Schema. | 1 |
| `slurpo doctor` | Reports Node version, state folder, and later: browsers, tools, the PATH that scheduled runs see. | 1, grows |
| `slurpo mirror <site> [--max-files N] [--fresh] [--dry-run]` | Crawls one site and localizes it. `--fresh` discards the site's state first. `--refetch <url or pattern>` (phase 3) forces chosen URLs to be fetched again. | 2, 3 |
| `slurpo get <url>… [--output <folder>]` | One-off mirror with default settings and no project file. | 2 |
| `slurpo localize <site>` | Regenerates the browsable pages from stored originals. | 2 |
| `slurpo serve <site> [--port N]` | Serves a mirror on `127.0.0.1` for viewing. `slurpo serve --dir <folder>` serves any mirror folder, such as one made by `slurpo get`. (changed by the Phase 2 specifications) | 2 |
| `slurpo status [site]` | Shows counts, last run and any run in progress. | 3 |
| `slurpo ctl pause\|resume\|stop\|stop-adding\|skip <url>\|next` | Controls a run in progress. `next` (phase 5) ends the current step and moves on. | 3, 5 |
| `slurpo report <site> [--files]` | Prints the last crawl's errors, skipped hosts and suggestions. `--files` lists every saved file with its URL. | 3 |
| `slurpo login <site>` | Opens a browser window so you can log in; saves the session. | 4 |
| `slurpo session check\|clear <name>` | Tests or removes a saved session. | 4 |
| `slurpo browser check\|install` | Finds a usable browser, or downloads Chromium after asking. | 4 |
| `slurpo run <routine> [--from <step>] [--only <step>] [--dry-run]` | Runs a routine. | 5 |
| `slurpo runs list\|show\|log\|prune` | Reads run history. | 5 |
| `slurpo process <site> <tool> [--dry-run]` | Runs one tool over one site outside a routine. | 6 |
| `slurpo tool text\|screenshot\|pdf …` | The built-in tools, callable like any external tool. | 4, 6 |
| `slurpo daemon` | Runs schedules in the foreground until stopped. | 8 |
| `slurpo schedule install\|remove\|status\|sync` | Puts schedules into launchd, systemd or Task Scheduler. | 8 |
| `slurpo service install\|remove\|status` | Registers the daemon to start at boot or login. | 8 |
| `slurpo check-links <site>` | Tests every link without mirroring. | 9 |
| `slurpo config set <key> <value>` | Edits the project file, keeping comments. | 10 |
| `slurpo import sitesucker` | Converts SiteSucker settings into a site entry (macOS). | 10 |
| `slurpo ui` | Serves the local web UI. | 13 |

### Exit codes

| Code | Meaning | Typical handling |
|---|---|---|
| 0 | Success. | – |
| 1 | The run failed: a step failed or an unexpected error occurred. | Read the log. |
| 2 | Wrong usage or an invalid project file. | Fix the command or the file. |
| 3 | Finished, but page errors or failed tool items exceeded the allowed threshold. | Often acceptable in CI; broken links are normal on the web. |
| 4 | Another run holds the lock and `lock_wait` ran out. | Retry later. |
| 5 | Needs a person: login failed or expired, or the site answered with a bot challenge. | Run `slurpo login`, or slow the crawl. |
| 6 | Something required is not installed: a tool or a browser. | Run `slurpo doctor`. |
| 124 | A timeout stopped the run. | – |
| 130 | Interrupted (Ctrl-C or `slurpo ctl stop`). State is saved; the next run resumes. | – |
| 143 | Terminated by SIGTERM, for example `docker stop`. State is saved. | – |

The threshold for code 3 is `limits.max_error_rate` per site (default 5% of fetched URLs) and `on_error` per tool.

## 7. Early experiments

These answer the riskiest unknowns before the phases that depend on them. Experiment code lives in `experiments/<id>/` and is throwaway: it is never imported by `src/`. Each experiment ends with a short write-up in `docs/experiments/<id>.md` and, if a decision changes, an edit to this plan.

Anything marked **needs the owner's OK** installs software or runs a downloaded program, which sessions must ask about first.

### E1. Crawl quality on the real sites

- **Question.** Can Slurpo's approach (own HTTP crawler, link rewriting by splicing into the original bytes) produce offline copies as good as existing tools on sites A to E?
- **Method.** Write a spike that crawls a fixed sample of each site at one request per second: the home page, two listing pages, twenty story or chapter pages, and everything those pages need. Site B uses credentials from environment variables. Produce the same sample with two baselines: Wget, already installed (`wget --mirror --level=2 --convert-links --adjust-extension --page-requisites --wait=1`), and SiteSucker Pro, run by hand by the owner with a level limit of 2. Serve each result from a local static server, open the same twenty pages in Chrome through Playwright with all non-local requests blocked, and count failed requests, links that still point at the live site although the target was in the sample, and console errors. Take screenshots for a side-by-side look. Also record, per site, whether pages send `ETag` or `Last-Modified`, typical response time, and any 403, 429 or challenge response.
- **Needs the owner's OK:** `npm install` of the candidate libraries inside `experiments/e1/`, running Wget against the sites, and the owner's own SiteSucker run.
- **Time box.** One day.
- **Changes the plan if:**
  - The spike misses clearly more than the better baseline and the cause is not a fixable bug: fall back as described in D2.
  - More than 1% of sampled pages cannot be rewritten by splicing (broken markup): the localizer parses and re-serialises those pages instead.
  - Pages send reliable validators: relax D18 so `if-changed` checks every page.
  - A site challenges or rate-limits at one request per second: lower the defaults in D17, and record that site as not suitable for unattended mirroring. No evasion is added.
- **Result (24 December 2026, `docs/experiments/e1.md`).** The last outcome applied, for site A: D17 was lowered. Site A can be mirrored unattended only at about one request every 3 seconds. The other three outcomes did not apply: the spike matched Wget on A, B and E and beat it on D (17 broken images against 190); 0 of 108 pages broke under splicing; no page sent validators. D2 and D18 stand. The SiteSucker baseline was not run.

### E2. Image text on site A, and Vietnamese OCR

- **Question.** How does site A turn article text into images, and how well can local OCR turn it back?
- **Method.** Open five chapters in Chrome with developer tools. Find whether the images are `<img>` elements with server URLs, `data:` or `blob:` URLs, `<canvas>` drawings, CSS backgrounds or an obfuscating web font. Save twenty samples. Check whether site B holds the same chapters as plain text, which would give exact reference text. Run Tesseract with Vietnamese data at original size and at 2× upscaling (ImageMagick), and macOS's built-in text recognition through a short script, and measure the character error rate against the reference.
- **Needs the owner's OK:** installing Tesseract's Vietnamese language data (`brew install tesseract-lang`, or the single `vie.traineddata` file).
- **Time box.** Half a day.
- **Changes the plan if:**
  - Images are ordinary files: phase 4's `materialize` work shrinks and site A may need no browser at all.
  - Text is drawn on canvas or held in blobs: `materialize` is required in phase 4, as planned.
  - The trick is a font or CSS, not images: OCR is the wrong tool; add a page transform in phase 9 and tell the owner.
  - The error rate is above about 2% of characters: phase 7 defaults to showing text beside the image, not replacing it, and the recipe adds upscaling or a different engine.
- **Result (24 December 2026, `docs/experiments/e2.md`).** No image text was found on site A: articles are ordinary text in the HTML and in Chrome. The first outcome applies as the nearest case, so site A needs no browser and `materialize` is no longer needed for any target site. Site B holds the same text for the chapters it has. On text drawn like site A's, Tesseract with Vietnamese data got 0.09% of characters wrong and macOS's recognition 0.61%, so the 2% outcome did not apply. The owner is asked to name a page where image text appears.

### E3. Packaging

- **Question.** Which install routes work on all three systems?
- **Method.** On GitHub's Windows, macOS and Linux runners: (a) `npm pack`, install the tarball globally, run `slurpo --version` and a mirror of the test website. (b) Bundle the CLI into one file with esbuild and build a single executable with Node 26's `--build-sea`. Check that `node:sqlite` works, that the binary can start itself as a child (`slurpo tool …`), and that Playwright loads from a folder beside the binary. (c) Build the slim Docker image on `node:24-bookworm-slim` and a tools image with Chromium, Tesseract, ImageMagick and ffmpeg, and record their sizes.
- **Time box.** One day, after phase 2. Any model.
- **Changes the plan if:** (b) works everywhere, in which case phase 11 ships binaries; otherwise binaries wait for the desktop app. If (a) fails on a system, that blocks phase 5 until fixed.

### E4. Scheduled jobs on each OS

- **Question.** Do the native schedulers start Slurpo reliably, with network access, the right PATH and write access to the project?
- **Method, on the development Mac.** Install a LaunchAgent by hand that runs a tiny script two minutes ahead. Check that it runs, what PATH it sees, whether it can write under `~/projects` and under `~/Documents`, whether it can reach a host on the local network, what happens when the Mac sleeps through the time, and whether it still runs after the script it points at is replaced.
- **Method, on hosted runners.** A workflow that tries: on Linux, a `systemd --user` timer after `loginctl enable-linger`, and a system timer; on Windows, a task from XML with a calendar trigger and `InteractiveToken`, a task as SYSTEM, a logon-trigger task created by a standard user made for the test, and an HTTPS request from inside each; on macOS, `launchctl print gui/$(id -u)` and bootstrapping an agent.
- **Cannot be tested there:** sleep, battery, power-off catch-up, and a Windows task running while logged off with a stored password. These stay marked "unverified" in the user documentation until someone tests on real hardware.
- **Time box.** One day, any time before phase 8. Any model.
- **Changes the plan if:** a native back end cannot be exercised in CI (then CI checks the generated files with `plutil -lint`, `systemd-analyze verify` and `schtasks /create`, and a manual checklist covers the rest), or a back end is unreliable (then that system defaults to the daemon, per D12).

### E5. State store at scale

- **Question.** Is `node:sqlite` fast and safe enough for the largest site?
- **Method.** Insert 500,000 URL rows and 5 million link rows in batches. Measure insert rate, lookup time, file size and memory. Kill the writer with `kill -9` twenty times mid-write and run SQLite's integrity check each time. Read from a second process while the first writes.
- **Pass.** At least 5,000 URL inserts per second, lookups under 1 ms, no corruption, reader never blocked for more than a second.
- **Time box.** Two hours, at the start of phase 2.
- **Changes the plan if:** it fails. Then use `better-sqlite3`, and note that the desktop app and Docker images must ship its native add-on.
- **Result (29 December 2026, `docs/experiments/e5.md`).** D5 stands: Slurpo keeps `node:sqlite`, by the lead architect's decision. No damage and no lost commit in 80 kills; lookups at most 0.23 ms at the 99th percentile on 500,000 URLs. By the letter the outcome above applied, for the insert mark alone: the final design reached 1,346 URL inserts a second against 5,000. That mark stood for "the binding is fast enough" and was set with batched writes in mind, and in batches the baseline passed it (5,960). The final design writes one transaction per answer for crash safety. Its 1,077 saves a second compare with a need of about 20 for 20 hosts and 256 for the most hosts the frontier holds open. The costs E5 isolated are transactions and `checkpoint_fullfsync`, which another binding to the same SQLite would pay too, and `better-sqlite3` was not measured. E5 also found that a reader could wait over a second and could let the WAL file grow to gigabytes. `docs/spec/state-store.md` answers with rules for readers, kept counts, an index for the file index and limits on the WAL, and its section 14 has the marks that replace the pass marks above. Power loss, Windows and Linux were not tested. (changed after E5)

### E6. Saving browser-rendered pages

- **Question.** After a page's scripts have run and the result is saved, should the scripts stay in the saved page?
- **Method.** On sample pages from sites C and D and on the test website's `js` scenario, save the rendered page twice, with scripts kept and removed. Open both offline, compare with the live page by screenshot, and count console errors and duplicated content. Also check that answering the browser's sub-resource requests from Slurpo's store works, so each file is downloaded once.
- **Time box.** Half a day, at the start of phase 4.
- **Changes the plan if:** it settles the default of `render.scripts`. If neither choice is acceptable on a site, that site needs a per-site script, which the `render.script` key already allows.

### E7. Desktop shell

- **Question.** Can an Electron app run the unchanged core?
- **Method.** A minimal shell that starts the core as a child process on Electron's bundled Node, opens a site database, launches the system Chrome through Playwright and shows live events in a window. Build and sign it on macOS.
- **Time box.** One day, before phase 13.
- **Changes the plan if:** the bundled Node cannot run the core. Then the app ships a separate Node binary beside Electron.

## 8. Phases

Every phase ends in something usable. Phases 1 to 8 deliver the six requirements; 9 to 13 add parity, release and the GUI.

**Conventions for every phase**

- Work from this plan and the specifications in `docs/spec/`. If the phase lists a specification as a task, write it first and commit it before the code.
- Commands used in acceptance checks: `npm run check` (types and lint), `npm test` (unit and integration tests against the local test website), `npm run test:browser` (tests that need Chrome), `npm run testsite` (serves the test website on `127.0.0.1:4700`).
- `slurpo` in a check means the development build on PATH (`npm link`).
- "Scenario" means a fixture site in the test website (section 9).
- "On all three systems" means the GitHub Actions matrix of Linux, macOS and Windows.
- Real-site checks are manual, use `experiments/sites.local.yaml`, crawl slowly, and are never part of CI.

**Order and dependencies**

```
1 Foundation -> 2 Static mirror -> 3 Update and control -> 5 Routines -> 6 Processing -> 7 Attach
                                 \-> 4 Browser and login --------------/
                                                           5 Routines -> 8 Triggers
9 Parity extras (after 3 and 4)   10 Import (after 9)   11 Release (after 8)
12 Plug-in API (after 6)          13 Desktop app (after 3; best after 12)
```

Phase 8 can move ahead of phase 6 if unattended runs matter sooner than processing. Phase 4 can follow phase 5 if no site needs a browser yet.

### Phase 1. Foundation

**You can use:** `slurpo init`, `slurpo validate` and `slurpo config show`; editor completion and error squiggles in `slurpo.yaml`; a test website; CI on three systems.

**Scope**
- Repository layout: `src/core/`, `src/cli/`, `test/`, `testsite/`, `schema/`, `examples/`, `docs/spec/`, `docker/`, `.github/workflows/`.
- Apache-2.0 `LICENSE`, `NOTICE`, `CONTRIBUTING.md` with the Developer Certificate of Origin.
- CLI skeleton with the global options and exit codes of section 6, and the event stream behind `--json`.
- The project file loader: YAML 1.2, `include`, `defaults`, `presets`, secret references, durations and sizes, errors with line and column.
- The complete version 1 schema, covering every section in section 5, and the generated JSON Schema.
- The test website skeleton and the offline guard (section 9).
- CI workflow, slim Dockerfile built and smoke-tested in CI, dependency licence check.

**Left out:** all crawling.

**Tasks**
1. Write `docs/spec/project-file.md`: every key, type, default, and the merge order. Section 5 is the outline.
2. Scaffold the package: `package.json` (`"type": "module"`, `engines.node >=24.15`), `tsconfig.json` with `erasableSyntaxOnly`, lint, `npm` scripts.
3. Core event types and the CLI renderer for text and JSON lines.
4. Loader, Zod schemas, JSON Schema export to `schema/project-v1.json`.
5. A key that is valid in the format but whose feature is not built yet is never ignored silently. `slurpo validate` accepts it and prints a notice naming the key; `slurpo validate --strict` and any command that would have to act on it (`mirror`, `run`) exit 2. Keep a single table of such keys; later phases delete rows from it.
6. `init`, `validate`, `config show`, `config schema`, `doctor` (Node version, write access to the state folder).
7. `examples/full/slurpo.yaml` is the example in section 5, and a test asserts the two stay identical.
8. Test website server with the `basic` scenario and the scenario list page.
9. CI matrix (three systems × Node 24 and 26), Docker build job on Linux, licence check.

**Risks**
- The schema will change as later phases learn things. Mitigation: `version` field, one spec document, snapshot tests of error messages.
- Node's type stripping rejects enums, namespaces and parameter properties, and needs `.ts` import extensions. Mitigation: the compiler option above makes these errors.
- Windows paths. Mitigation: all internal paths use `/`; conversion happens at the file-system edge only.

**Acceptance checks**
- `npm run check` and `npm test` exit 0 on all three systems.
- `slurpo init demo && slurpo validate --project demo; echo $?` prints `0`.
- `slurpo validate --project examples/full` exits 0 and prints one "not available yet" notice per unbuilt key; with `--strict` it exits 2. From phase 9 on, `--strict` exits 0.
- Each file in `examples/invalid/` exits 2 and prints the line and column of the offending key (snapshot tests): unknown key, wrong type, bad regex, bad duration, `scope: any` without a limit, a schedule naming a missing routine, a step naming a missing site.
- `slurpo config show --resolved --json --project examples/full` matches its snapshot, including preset rules placed before site rules.
- With `COPY_PASSWORD=hunter2` set, the output of `slurpo config show --resolved` does not contain `hunter2`.
- `npm run testsite` then `curl -s http://127.0.0.1:4700/_scenarios` lists `basic`.
- A unit test shows the HTTP module refusing `https://example.com/` when `SLURPO_TEST_OFFLINE=1`.
- In CI on Linux: `docker build -f docker/Dockerfile -t slurpo:dev .` then `docker run --rm slurpo:dev --version` exits 0.

**Model:** Fable 5.2 for tasks 1, 4 and 5. Sonnet 5.6 can do the rest.

### Phase 2. Static mirror

**You can use:** `slurpo mirror <site>` makes a browsable offline copy of a site that serves ordinary HTML, including one behind a browser password prompt. Sites B and E should work fully; A, C and D for everything that does not need JavaScript.

**Scope**
- HTTP client on `undici`: per-host connection limit and delay, manual redirect handling, timeouts, retries (timeouts, connection errors, 429, 502, 503, 504), streaming to disk, size limits, character-set detection.
- URL normalising and the decision order of section 5: rules, scope, assets.
- `robots.txt`, the robots meta tag, `X-Robots-Tag` and `rel="nofollow"`, with the three `robots` values of D21. `robots.txt` is read by Slurpo's own parser, not by the `robots-parser` package. (changed by the Phase 2 specifications)
- Sitemap seeding from `robots.txt` and `sitemaps: true`, including sitemap index files.
- Link extraction from HTML (SiteSucker's tag list, `srcset`, `data-src`, `data-srcset`, inline `style`, meta refresh, `<base>`) and CSS (`url()`, `@import`). A form's action is followed only for a GET form. A `link` element is fetched only for the `rel` values a page needs to display and for `next` and `prev`. Other `data-*` URLs are classed as page or needed file by their extension. A frame is a page, not a needed file. (changed by the Phase 2 specifications)
- The state store and the store of original HTML and CSS.
- File naming as in section 3.
- The localizer, with `integrity` and `crossorigin` attributes removed so pages work offline. It also removes `<base href>`, disarms a Content-Security-Policy `meta`, inserts a character-set declaration when one is missing, and converts UTF-16 and ISO-2022-JP pages to UTF-8 in the mirror. The inserted `meta` and the disarmed policy are stated exceptions of the "structure unchanged" test. (changed by the Phase 2 specifications)
- Limits: `max_depth`, `limits.max_files`, file sizes, a URL length cap of 2,000 characters, and a guard against URLs that repeat a path segment three or more times.
- Auth: `basic`, `headers`, `cookies_file`.
- `slurpo mirror`, `slurpo get`, `slurpo localize`, `slurpo serve`, and an end-of-run summary.
- `robots.txt` is fetched before a host's first page, and requests carry a `Referer` header.
- A second run fetches only what is missing, so an interrupted crawl continues.
- Every file write is temp-file-then-rename, and each site has one writer lock. (changed by the Phase 2 specifications: moved here from phase 3)
- Back-off inside a run: after 429 or 503 the whole host waits for `Retry-After`, a host is closed for the rest of the run after repeated failures, and `Crawl-delay` from `robots.txt` is obeyed. (changed by the Phase 2 specifications: moved here from phase 3)

**Left out:** refetching changed pages, pruning, remembering a slower pace between runs, pause and other controls (phase 3); browser rendering and form login (phase 4); path replacement, patterns and file-type filters (phase 9). (changed by the Phase 2 specifications)

**Tasks**
1. Run E5.
2. Write `docs/spec/urls-and-rules.md` (normalising, the decision order, redirects, robots), `docs/spec/naming.md` (with a table of at least 80 URL-to-path cases), `docs/spec/state-store.md` (tables, states, what is written when) and `docs/spec/localize.md` (what is rewritten, how bytes are preserved). Then `docs/spec/engine.md`: the module map, the crawl loop that ties the four together, the HTTP client, the commands, events and exit codes, and the work packages. (changed by the Phase 2 specifications)
3. Implement in this order, each with tests: naming, URL rules, state store, HTTP client, extractors, frontier, localizer, commands. `docs/spec/engine.md`, section 5, splits this into work packages, says which can be built at the same time, and where they are joined. (changed by the Phase 2 specifications)
4. Add scenarios `assets`, `scope`, `robots`, `sitemap`, `redirects`, `names`, `encoding`, `auth-basic`, `traps` and `big` to the test website.
5. Golden-mirror tests: the expected output tree for each scenario is committed and compared file by file.
6. Manual run on sites B and E with `--max-files 300`; write up in `docs/experiments/phase2-real-sites.md`.

**Risks**
- Rewriting without changing other bytes breaks on malformed markup, `<base href>`, entities inside attributes and odd `srcset` values. Mitigation: E1 measures it; a parse-and-serialise fallback per page.
- Name collisions and length limits. Mitigation: the spec's case table, and a property test that distinct URLs never share a path.
- Memory on large sites. Mitigation: nothing holds the whole site in memory; a nightly test measures it.
- A user's regex can take very long on a hostile URL. Mitigation: the URL length cap; rules are checked with a time budget and a slow rule is reported.
- Redirect loops and chains. Mitigation: a limit of 10 hops, recorded per URL.

**Acceptance checks**
- `npm test` passes the golden-mirror tests for all scenarios above on all three systems, and the produced trees are identical across systems.
- For every scenario, a test serves the mirror with `slurpo serve`, reads every HTML and CSS file and asserts that every local link resolves and that no link to a saved URL still points at the test website.
- Scenario `big` (5,000 generated pages): the test kills the process with `kill -9` after two seconds and runs it again. The final tree equals the uninterrupted golden tree, and the test website's request log shows that no recorded URL is asked again; the requests in flight at the kill, at most `connections` of them, may be asked twice. (changed by the Phase 2 specifications)
- Under default settings the request log shows one connection per host at a time and gaps of at least 900 ms, and zero requests to paths disallowed by `robots.txt`. (Changed with D17 after E1.)
- Scenario `robots` with `robots: pages-only`: the request log shows the script under a disallowed path that a page needs, shows no disallowed page, and shows neither once a rule names `Slurpo`. With `robots: obey` the script is not requested.
- Scenario `names` (URLs containing `CON`, `a:b`, trailing dots, 300-character names, names differing only by case): every file exists on the Windows runner.
- Scenario `auth-basic`: with `${env:…}` credentials set, the mirror completes; without them the run exits 5.
- `slurpo mirror docs --dry-run` prints, for the start URLs and their direct links, whether each is allowed and which rule decided, and makes no request beyond those pages.
- A nightly CI job mirrors `big` at 50,000 pages with peak memory under 500 MB.
- The manual write-up for sites B and E exists and lists any broken pages.

**Model:** Fable 5.2.

### Phase 3. Update, resume and control

**You can use:** a mirror you can run every night on a 40,000-page site: it fetches what is new or changed, survives being stopped, and can be paused and inspected while running.

**Scope**
- `refetch: never | always | if-changed` with conditional requests, `revisit` ages and sitemap dates (D18).
- Counts of new, changed, unchanged, gone and failed URLs per run. These feed `changed(<step>)` in routines.
- `prune: true`: a local file is deleted only after its URL returned 404 or 410 on two runs in a row, and never when more than 20% of a site would go, unless `--force-prune`.
- URLs that failed last time are tried again each run, and a successful retry replaces any saved error page. `--refetch` forces chosen URLs.
- Back-off on 429, 502, 503 and 202 with `Retry-After`, and `Crawl-delay` from `robots.txt`. Each delay event says what caused it. The next request to that host waits for `Retry-After`, not for the normal delay. The host's delay is then doubled, kept for the rest of the run and stored, so the next run starts at the slower pace. (Added after E1: three quick 429s in a row are what stopped the spike on site A.) (changed by the Phase 2 specifications: waiting for `Retry-After` after 429 and 503, closing a host after repeated failures, and `Crawl-delay` are built in phase 2. What stays here is 202 with `Retry-After`, the doubled delay, and storing it so the next run starts slower.)
- Challenge detection (for example the `cf-mitigated: challenge` header): mark blocked, stop the site after five in a row, exit 5.
- `limits.max_error_rate` and exit code 3.
- Run records and logs for `mirror`, with the log kinds of section 5.
- `slurpo report`, with `--files` to list each saved file and its URL, and with suggestions: asset hosts that were skipped, links blocked by robots or nofollow, files that pages need but `robots.txt` kept out (naming `robots: pages-only` as the setting that fetches them), pages that look empty without JavaScript.
- A control channel (Unix socket, or named pipe on Windows) in the state folder, and `slurpo ctl` and `slurpo status`.
- Incremental localizing: only pages whose own content or link targets changed are rewritten.
- Every file write is temp-file-then-rename. One lock per site. (changed by the Phase 2 specifications: both are built in phase 2. Phase 3 keeps them through updates, where a file is replaced and not only added.)

**Left out:** routines, schedules, the browser.

**Tasks**
1. Extend `docs/spec/state-store.md` with the update rules as a table: for each combination of policy, previous state and server answer, what happens. Write `docs/spec/control-api.md` (events and commands; the desktop app will use it).
2. Implement update logic, then accounting, prune, back-off and challenge detection, then the control channel, then incremental localizing.
3. Add scenarios `update` (the test can change, add and remove pages between runs) and `errors` (429 with `Retry-After`, 503, slow responses, a fake challenge page, 404 and 410).
4. Manual run: mirror 2,000 pages of site A, wait a day, run again; record requests made and time taken.

**Risks**
- Telling "gone" from "temporarily broken". Mitigation: the two-run rule and the 20% guard.
- Sitemap dates can be wrong. Mitigation: `revisit.pages` still forces a periodic check.
- Named pipes and sockets behave differently per system. Mitigation: one small module with tests on all three.

**Acceptance checks**
- Scenario `update`, second run with `refetch: if-changed` and `revisit.pages: 0s`: the request log shows conditional requests; files answered with 304 keep their modification time; the summary reports exactly 1 new, 1 changed, 1 gone.
- Same scenario with `revisit.pages: 7d`: the second run requests only the start URLs, sitemaps and the pages whose sitemap date changed.
- `prune: true`: the removed page's file is deleted after the second run that sees 404. When the scenario removes 30% of pages, the run exits 1 and deletes nothing; with `--force-prune` it deletes.
- Scenario `errors`: the gap after a 429 is at least its `Retry-After`. Five fake challenge responses in a row end the run with exit 5 and the existing mirror unchanged.
- During a run of `big`: after `slurpo ctl pause` the request log is idle for three seconds; `resume` continues; `stop-adding` ends with every saved page localized; `stop` exits 130 and the next run resumes without refetching.
- After a run in which one page changed, only that page and the pages that link to it have new modification times.
- Twenty `kill -9` interruptions at random moments during an update of `big`: every file in the mirror matches either its old or its new golden content, never a partial file.
- All of the above on all three systems.

**Model:** Fable 5.2 for task 1 and the update logic. Opus 5.6 can do the control channel and report.

### Phase 4. Browser rendering, logins and screenshots

**You can use:** mirrors of pages that need JavaScript, sites behind a login form, and `slurpo tool screenshot` and `slurpo tool pdf`. Text that scripts draw as images is saved as image files ready for OCR. (E2 found no such text on site A, so this is proved on the `js` scenario only, and `materialize` can be built last in this phase.)

**Scope**
- `slurpo browser check|install`. An installed Chrome or Edge is preferred; a download happens only on request.
- Rendering for sites or URL patterns with `render.mode: browser`.
- The saved page is the document after scripts ran and `save_delay` passed.
- `render.script`: a file injected into each page, with a small message API (`delay`, `log`, `url`).
- `materialize`: canvas drawings, `blob:` and large `data:` images become files under `_generated/`, and the page is changed to point at them.
- Every URL the page requests is recorded and fetched by Slurpo's HTTP client with the browser's cookies. Requests for files already stored are answered from the store.
- `render.scripts: keep | remove`.
- `slurpo login <site>`: a visible browser window; the session is saved to `.slurpo/sessions/` with owner-only permissions. `auth.session` uses it for both browser and HTTP requests.
- `auth.check` (a URL and what a logged-in answer looks like), `slurpo session check`, and exit 5 when a session has expired.
- Built-in tools `screenshot` and `pdf`, working on a mirrored page served locally or on a live URL.
- A `slurpo-browser` Docker image with Chromium.

**Left out:** using these tools in `process` steps (phase 6); one PDF for a whole site and the rest of the injected-script message API (phase 9); video.

**Tasks**
1. Run E6 and, if not yet done, E2.
2. Write `docs/spec/rendering.md`: page life cycle, what is saved, materialize rules, cookie sharing, the message API.
3. Implement the renderer, materialize, request recording and store-backed answers, sessions, then the two tools.
4. Add scenarios `js` (content inserted by script, lazy images, text drawn on canvas, a blob image) and `auth-form` (login form, session cookie, logout link, expiry).
5. Manual run on twenty chapters of site A, only if the owner has named a page where text appears as an image (E2 found none). Otherwise the manual run uses sites C and D with `render.mode: browser`.

**Risks**
- Saved pages may behave differently offline whichever way scripts are handled. Mitigation: E6, and a per-site choice.
- The browser loads every sub-resource too, doubling load on the site. Mitigation: answering from the store; a test asserts one fetch per file.
- Memory growth over thousands of pages. Mitigation: a fresh browser context every 200 pages.
- A login window cannot open in Docker or CI. Mitigation: capture the session on a desktop and supply the file as a secret; document it.
- Session files are secrets. Mitigation: owner-only permissions, never logged, never inside the mirror, excluded by `.gitignore`.
- Playwright cannot be bundled into one file. Mitigation: it stays an optional, separately installed dependency (D9).

**Acceptance checks**
- `npm run test:browser` passes on all three systems using the installed Chrome.
- Scenario `js`: the mirrored page contains the script-inserted text; image files exist under `_generated/` for the canvas and blob cases; opening the mirrored page in the browser with the network blocked shows them, with zero failed requests.
- Scenario `auth-form`: a scripted login (test-only hook) saves a session; protected pages are mirrored; the logout URL is never requested when excluded by a rule; with an expired session the run exits 5.
- The request log shows each sub-resource fetched from the test website at most once per run.
- `slurpo tool screenshot --input <mirrored page> --output out.png` writes a PNG of the requested width; `slurpo tool pdf` writes a PDF with at least one page.
- Without Playwright installed, mirroring a site that asks for the browser exits 6 and names the command to run.
- The manual write-up shows the rendered pages for the sampled chapters and, if a page with image text was named, its generated image files.

**Model:** Fable 5.2.

### Phase 5. Routines, run history, Docker image and GitHub Action

**You can use:** `slurpo run nightly` executes ordered steps unattended on the Mac, in Docker and in GitHub Actions, with a record of every run.

**Scope**
- The routine runner with step types `mirror`, `localize`, `run` and `wait`. (`process` arrives in phase 6.)
- `finally`, `if`, per-step and per-routine `timeout`, `retry`, `continue_on_error`, `platforms`.
- `run` steps: argument list without a shell, or a string run by `sh` (PowerShell on Windows). Environment variables `SLURPO_RUN_ID`, `SLURPO_ROUTINE`, `SLURPO_STEP`, `SLURPO_STATUS`, `SLURPO_PROJECT_DIR`, and per mirrored site its folder and changed count.
- Locks: one per site automatically, plus named ones. A lock records process ID, start time and host name, and a stale lock is detected.
- Run records, logs and `slurpo runs`, with retention by count and age.
- Signals: Ctrl-C and SIGTERM stop the current step and its child processes, run `finally`, save state.
- `--dry-run`, `--from`, `--only`, and `slurpo ctl next`.
- Published images `slurpo` (slim) and `slurpo-browser`, running as a non-root user.
- A composite GitHub Action (`action.yml`) that sets up Node, installs Slurpo and runs a command, plus example workflows with a cache for `.slurpo/`.

**Left out:** schedules (phase 8), parallel steps, routines calling routines.

**Tasks**
1. Write `docs/spec/routines.md` from sections 5 and 6: step semantics, statuses, environment, lock file format.
2. Implement the runner, locks, history and signal handling.
3. Dockerfiles, image publishing workflow, `action.yml`, `examples/workflows/`.
4. User documentation for Docker (volumes, `--init`, stopping) and GitHub Actions (schedule delays, six-hour job limit, cache eviction).

**Risks**
- Killing a whole child process tree on Windows. Mitigation: `taskkill /T`, with a test.
- Locks shared across containers or machines on a network drive. Mitigation: host name in the lock; never steal a lock from another host automatically.
- The GitHub cache can vanish. Mitigation: a test proves the same result from an empty state.

**Acceptance checks**
- Tests on all three systems: a failing step stops the routine, `finally` runs, exit code is 1; `continue_on_error` lets it finish; a step timeout exits 124 and leaves no child process alive; `if: "changed(x)"` skips its step after an unchanged mirror; `retry` waits between attempts.
- Two runs of routines sharing a lock: the second waits, then exits 4 when `lock_wait` (2 s in the test) passes.
- After `kill -9` of a lock holder, the next run reports a stale lock and proceeds.
- `slurpo runs list --json` shows both runs; `slurpo runs show <id>` lists each step with status and duration.
- CI on Linux: the slim image runs a routine against the test website in a service container and exits 0 with the mirror in the mounted volume. `docker stop` during a run ends it within ten seconds with exit 143, and the next run resumes.
- `examples/workflows/mirror.yml`, using the composite action against the test website, passes on Linux, Windows and macOS runners and uploads the mirror as an artifact.
- The same routine run from an empty `.slurpo/` and from a restored one produces identical mirrors.

**Model:** Sonnet 5.6, with Opus 5.6 reviewing locks and signal handling.

### Phase 6. Processing with external tools

**You can use:** `process` steps that make screenshots, thumbnails, OCR text, page text and audio for a mirror, working only on files that are new or changed.

**Scope**
- The tool contract (`docs/spec/tool-contract.md`):
  - Input: placeholders in an argument list, as in section 5.
  - Result: exit code, plus optional JSON lines on standard output.
  - Modes: `each` (one call per file) and `batch` (one call with a JSON-lines list, for tools that start slowly).
  - Item statuses: done, empty, skipped, failed.
- Selection by media type, path pattern, URL regex and size. Input from a site's mirror or from an earlier `process` step.
- Outputs under `derived/<site>/<tool>/`, with an index in the site database from source URL to mirrored file to derived file.
- Skipping: an item is skipped when its input hash, the resolved command, the tool's `version_command` output and its options are all unchanged.
- `concurrency`, `timeout`, `max_items`, `on_error`.
- Safety: no shell; absolute paths; the tool writes to a temporary plain name that Slurpo then moves into place; nothing is written outside `derived/`.
- `slurpo process … --dry-run` and tool checks in `slurpo doctor`.
- The built-in `text` tool (the readable text of an HTML page), and `screenshot` and `pdf` wired in as built-ins.
- Tested recipes in the user documentation for each system:

| Job | Recipes |
|---|---|
| Thumbnails | ImageMagick; `sips` on macOS; `vipsthumbnail` |
| OCR | Tesseract with Vietnamese and English; OCRmyPDF for scanned PDFs |
| Text to speech | `say` plus ffmpeg on macOS; Piper; PowerShell speech on Windows; espeak-ng |
| Speech to text | whisper.cpp |

- A `slurpo-tools` Docker image: browser, Tesseract with Vietnamese data, ImageMagick, ffmpeg. No GPL speech engine is included; the documentation shows how to add one.

**Left out:** linking results into pages (phase 7); running tools inside a sandbox or container; cloud tools (Pro).

**Tasks**
1. Write the contract specification, including the exact skip rule and the batch file format.
2. Implement selection, the runner, the index and skip logic, then built-ins, then `doctor`.
3. Test tools as small Node scripts in `testsite/tools/` (upper-case a text file, fail on a marker, sleep), so CI needs no external programs for the core tests.
4. Recipes and the tools image, with a CI job that runs the real Tesseract and ImageMagick recipes on fixture images.

**Risks**
- File names from the web can look like options or contain characters a tool treats specially. Mitigation: absolute paths and plain temporary names, tested with hostile names.
- Tools differ in how they name output (Tesseract appends `.txt`). Mitigation: `{output_base}` and a check that the expected file exists.
- Scheduled runs see a different PATH. Mitigation: `doctor` prints it; phase 8 records it at install.
- GPL tools in images. Mitigation: none are bundled.

**Acceptance checks**
- With a test tool: the first run processes every selected file; the second processes none; after one input changes, one; after the command changes, all; after the `version_command` output changes, all.
- A file named `--help; rm -rf x %s [0].png` in scenario `names` is processed correctly, and a watcher on the project folder sees no write outside `derived/` and the temporary folder.
- A tool that sleeps past `timeout` is killed and its item marked failed. With `on_error: skip` the step continues and the run exits 3 when failures exceed the threshold. `max_items: 5` processes five and leaves the rest for the next run.
- In `batch` mode the tool receives one JSON-lines list and its per-item results are recorded.
- A step with `input: <earlier step>` processes that step's outputs (thumbnails of screenshots, in the browser test job).
- `slurpo process docs ocr --dry-run` prints counts and writes nothing.
- `slurpo doctor` exits 6 and names a tool whose command is not found.
- The recipe job on Linux recognises the expected words in an English and a Vietnamese fixture image and makes a thumbnail of the expected width.
- Manual on the Mac: thumbnails, OCR and `say` audio for a 20-page sample of site A.

**Model:** Opus 5.6, from the contract specification, which Fable 5.2 writes during the double-credit window. Sonnet 5.6 for recipes.

### Phase 7. Linking results into pages

**You can use:** mirrored pages that show OCR text beside or in place of images and an audio player for narrated pages, rebuilt safely on every run. Off unless a site has `attach` rules.

**Scope**
- `attach` rules applied while localizing: `text-after-image`, `text-replaces-image`, `alt-text`, `audio-player`, `link`.
- The localizer finds results through the index: a page's images to their OCR text, a page to its text to its audio.
- Attached files are copied (hard-linked where possible) into a managed `_slurpo/` folder inside the mirror, so the mirror stays self-contained and movable. Tools still never write into the mirror; only the localizer does.
- Inserted elements carry a `data-slurpo` marker and a small stylesheet.
- All inserted text is escaped.

**Left out:** hand-correcting OCR text, full-text search.

**Tasks**
1. Write `docs/spec/attach.md`: each kind, placement, markup, how pages are matched to results.
2. Implement as a transform inside the localizer; extend incremental localizing so a page is rebuilt when its attached results change.

**Risks**
- OCR errors make pages worse. Mitigation: E2 sets the default kind; images are kept unless the site says replace.
- Inserted markup can break a page's layout. Mitigation: minimal markup, and the manual check on site A.

**Acceptance checks**
- Scenario `js` with a fake OCR tool: after the routine, each generated image is followed by its text. Running `slurpo localize` twice gives byte-identical pages. Removing the `attach` rules and localizing gives exactly the page from before they were added.
- OCR output containing `<script>` appears as visible text, not as an element.
- The audio element's file exists inside the mirror, and the offline link check of phase 2 passes.
- Changing one image causes only its page to be rebuilt.
- Manual: a sample chapter of site A reads as continuous text offline. (After E2 this already holds without `attach`; the check needs a page with image text to mean anything.)

**Model:** Opus 5.6. Use Fable 5.2 if the window is still open.

### Phase 8. Triggers: daemon, schedules, startup, login and service

**You can use:** routines that run by themselves on macOS, Windows and Linux and in Docker: at set times, at login, at startup, or under an always-on background service.

**Scope**
- Five-field cron expressions and time zones (the `croner` package).
- `slurpo daemon`: runs in the foreground, reloads when the project file changes, never overlaps a routine with itself, applies `missed`, stops cleanly on SIGTERM.
- `slurpo schedule install|remove|status|sync` with three back ends:

| System | What is written | Installed with |
|---|---|---|
| macOS | A LaunchAgent plist (LaunchDaemon for `run_as: system`) | `launchctl bootstrap` |
| Linux | A `.service` and `.timer` pair, user units by default | `systemctl --user enable --now` |
| Windows | Task XML | `schtasks /Create /XML` |

- All entries call `slurpo run --scheduled <schedule>`, which checks whether a run is due and takes the locks. The same command can be run by hand to test.
- `trigger: login` and `trigger: startup` on each system.
- Missed runs: `Persistent=true` on systemd; run-at-load plus a due check on launchd; `StartWhenAvailable` on Windows.
- Windows overrides: run on battery, no 72-hour stop, time limit from the routine's `timeout`.
- `run_as`:

| Value | macOS | Linux | Windows |
|---|---|---|---|
| `user` (default) | LaunchAgent | User unit | Interactive-token task; runs only while logged in |
| `user_background` | LaunchAgent in the Background session | User unit with lingering enabled | Task with a stored password; `S4U` is never used |
| `system` | LaunchDaemon | System unit | Task as SYSTEM |

- `slurpo service install|remove|status`: registers the daemon to start at boot or login and restart on failure (D13).
- The absolute paths of Node and Slurpo and the PATH at install time are recorded and shown by `schedule status`.
- `.slurpo/schedule/installed.json` tracks what was installed, so renamed or deleted schedules are removed by `sync`.
- `env_file:` on a schedule, because scheduled runs do not inherit your shell's environment variables.
- An expression that a back end cannot represent is refused with an explanation that offers the daemon.

**Left out:** waking a sleeping machine; per-schedule time zones in native entries (daemon only); a GUI for schedules.

**Tasks**
1. Run E4 if not yet done.
2. Write `docs/spec/scheduling.md`: the translation tables from cron to each back end, the templates, the `run_as` mapping, missed-run rules and known limits per system.
3. Implement the daemon, then the three back ends behind one interface, then `service`.
4. User documentation: what works while logged out, asleep or on battery on each system, and what is unverified.

**Risks**
- Translation errors. launchd has no ranges or steps, so they are expanded into lists; systemd combines day-of-month and day-of-week differently from cron. Mitigation: a table-driven test.
- macOS privacy rules can block a scheduled job from Documents, Desktop, Downloads or the local network. Mitigation: `schedule install` warns when the project is in such a folder; documented.
- Windows may quarantine unsigned programs. Mitigation: the npm route runs the signed Node binary; the desktop app is signed.
- A system-level schedule that runs a project file writable by ordinary users is a privilege escalation. Mitigation: `run_as: system` refuses such a file.
- Secrets for unattended runs. Mitigation: `env_file` with owner-only permissions, checked at install.

**Acceptance checks**
- A table of at least 60 cron expressions maps to the expected plist entries, `OnCalendar=` lines and task XML, including a day-of-month plus day-of-week case that yields two `OnCalendar=` lines. Unsupported expressions exit 2 with the reason.
- On the matching runner, generated files pass `plutil -lint`, `systemd-analyze verify` and `schtasks /Create /XML`.
- Where E4 showed it works: on each runner, a schedule due within two minutes is installed, the test waits, and a run record with `trigger: schedule` exists. After `slurpo schedule remove`, `launchctl print`, `systemctl --user list-timers` or `schtasks /Query` shows no entry.
- Daemon tests with a mocked clock: fires on time; does not overlap; `missed: run_once` fires once after simulated downtime and `skip` does not.
- In Docker: the daemon runs an every-minute schedule twice, and `docker stop` ends it with exit 143.
- `slurpo schedule status` prints the next run time, the last result and the recorded PATH.
- `slurpo service install`, `status` and `remove` round-trip on each runner.
- A manual checklist on the Mac is filled in: sleep through a scheduled time; restart and log in; run with the project under `~/Documents`.

**Model:** Opus 5.6 for the back ends, from the specification written by Fable 5.2 in the window. Sonnet 5.6 for the daemon and documentation.

### Phase 9. SiteSucker parity extras

**You can use:** the remaining SiteSucker settings as project-file keys. Section 10 maps each one.

**Scope** (each item is small and has its own fixture test)
- `naming`: path replacement table, and `content_disposition: use` to take file names from response headers.
- `file_types`: allow or disallow by media-type group (archives, audio, images, video, custom), extra media types treated as HTML, media-type correction by URL pattern.
- Minimum file size, and minimum image size in pixels (deleted after download, as SiteSucker does).
- `transforms`: substitute-early, substitute-late, extract-url, include-url, exclude-url, retry-if-found, retry-if-missing.
- `scan_attributes` (extra `data-*` attributes), `scan: [comments, pdf]` (URLs in HTML comments, links inside PDFs).
- `hooks.before_analysis` and `hooks.after_analysis`: a program run per HTML file with SiteSucker's contract (arguments: file path and URL; printed URLs are queued).
- `modify: none | localize | delete-after-analysis`.
- `slurpo check-links`.
- `encoding` override; `tidy: true` to tidy HTML before localizing.
- One PDF for a whole site, with optional headers and footers.
- The rest of the injected-script message API: `save`, `saveLast`, `rename`, `progress`.
- A local HTML file of links as a start URL; restarting from an already-downloaded page with different settings.
- `external_depth: 1` (SiteSucker's "Host + 1"); `per_host.applies_to` (which hosts the delay covers).
- A generated `index.html` at the top of each mirror listing its start pages; a documented preset for archive.org copies.
- Named user-agent presets; `save_error_pages`; proxy and TLS settings (extra certificate authority, hosts allowed to fail verification).
- A documented recipe for embedded video with yt-dlp as an external tool.

**Left out:** see "not planned" in section 10.

**Tasks**
1. Extend the project-file specification for each key, and remove its row from the "not available yet" table of phase 1.
2. Implement item by item. Write the per-page order of work as a table-driven test first: hook before analysis, retry patterns, extract/include/exclude and substitute-early, link scan and localize, substitute-late, hook after analysis.

**Risks**
- Scope creep. Mitigation: every item needs a fixture and a line in section 10; nothing else is added here.
- SiteSucker's manual leaves gaps (how "newer" is decided, case sensitivity of plain matches). Mitigation: where SiteSucker Pro on the dev Mac can answer by experiment, record the answer in the spec; otherwise choose and document.
- A hook is arbitrary code run per page. Mitigation: argument lists only, a timeout, and the trust prompt in the GUI.

**Acceptance checks**
- Scenario `parity` has one fixture per item, and `npm test` passes on all three systems.
- The order-of-work test passes.
- `slurpo check-links` on scenario `errors` reports exactly the broken links in its golden file and exits 3.
- Every key in the project-file specification is either implemented or still in the "not available yet" table; a test compares the two lists.

**Model:** Sonnet 5.6, one item per session. Opus 5.6 for transforms and hooks.

### Phase 10. SiteSucker import and config editing

**You can use:** on a Mac, `slurpo import sitesucker` turns a SiteSucker document's settings into a `sites:` entry, and `slurpo config set` edits the project file without disturbing comments.

**Scope**
- `slurpo config set`, built on the `yaml` package's document model.
- The importer asks SiteSucker or SiteSucker Pro for a document's settings through AppleScript (`osascript`), as JSON. It needs the app installed and macOS's permission to control it.
- A mapping table from every SiteSucker setting to Slurpo keys.
- Pattern conversion: full-match patterns are anchored; ICU-only syntax (possessive quantifiers, atomic groups) is reported, not guessed.
- A report of everything that could not be converted. Passwords are never imported.
- `docs/sitesucker-migration.md`: the same mapping for doing it by hand on any system.

**Left out:** reading `.suck` files directly (the format is undocumented and opaque); paused-download state; import on Windows and Linux.

**Tasks**
1. Capture settings as JSON from a few documents in SiteSucker Pro 5.7.5 on the dev Mac (**needs the owner's OK** to run the app by script) and commit them as fixtures with any private URLs replaced.
2. Implement `config set`, the mapping and the converter against the fixtures.

**Risks**
- Property names differ between 5.x and 6.x. Mitigation: the mapping is keyed by name and reports unknown ones.
- Trailing comments can move when the `yaml` package rewrites a file. Mitigation: a test on the section 5 example; edits touch the smallest possible node.

**Acceptance checks**
- `slurpo import sitesucker --from-json test/fixtures/sitesucker/<name>.json` produces the expected YAML (golden files), and `slurpo validate` accepts it.
- A fixture using each of the six URL constraint values and each pattern action converts to the documented keys.
- `slurpo config set sites.docs.max_depth 5 --project <copy of examples/full>` changes exactly one line (checked with `git diff --numstat`).
- Manual on the Mac: import one real document and mirror with it.

**Model:** Sonnet 5.6.

### Phase 11. Public release

**You can use:** a published, documented, installable Slurpo.

**Scope**
- npm publication with provenance; version numbers and a changelog.
- Multi-architecture images (amd64, arm64) on GitHub's container registry; the Action tagged for use as `uses: <owner>/slurpo@v1`.
- A documentation site: guide, reference generated from the schema, recipes, per-system limits.
- Licence audit and `NOTICE`; `SECURITY.md`; a DCO check on pull requests; a trademark note for the name.
- Standalone binaries only if E3 passed.
- A release workflow that does all of this from a tag.

**Left out:** desktop installers (phase 13); anything Pro.

**Tasks**
1. Owner: create the npm and registry accounts and tokens, and confirm D16 before accepting outside contributions.
2. Release workflow, documentation site, audit.
3. A release candidate, tested as below, then 1.0.

**Risks**
- Supply-chain trust. Mitigation: provenance, a lockfile, few dependencies.
- Support load from OS-specific scheduling. Mitigation: `slurpo doctor` output is designed to be pasted into an issue.

**Acceptance checks**
- On a clean runner of each system: `npm i -g slurpo@<rc>`, then `slurpo init demo`, `slurpo validate --project demo`, and a mirror of the test website all exit 0.
- `docker run --rm ghcr.io/<owner>/slurpo:<rc> --version` exits 0 on amd64 and arm64.
- The licence check passes and lists no GPL or AGPL dependency.
- `slurpo check-links` run on the built documentation site reports no broken internal link.

**Model:** Sonnet 5.6.

### Phase 12. Plug-in API and Pro hooks

**You can use:** separate packages, including the future Pro package, that add tools, step types, secret providers and storage targets without changes to the core.

**Scope**
- A `plugins:` list in the project file. A plug-in is an npm package exporting `register(api)` with a declared API version.
- What a plug-in may add: built-in tools, step types, secret providers (for `${name:…}` references), auth methods, CLI subcommands, and schema fragments so its keys validate.
- Plug-ins are trusted code that runs in-process. They load only when listed in the project file, and the desktop app asks before first use.
- An example plug-in in `examples/plugin-hello/`.
- The API marked 0.x until Pro has used it in anger.
- A written outline, not code, of what Pro will add in its own repository: account login and token storage, cloud OCR and AI tools through the tool contract, a storage-sync step, cloud runners. Entitlement checks live in the Pro package only.

**Left out:** billing, servers, a web dashboard. Those belong to Pro's own plan.

**Tasks**
1. Write `docs/spec/plugin-api.md`.
2. Refactor the built-in tools and step types to register through the same API, which proves it is sufficient.
3. Example plug-in and tests.

**Risks**
- Promising stability too early. Mitigation: the 0.x label and an API version check with a clear error.
- Pro conditionals creeping into the core. Mitigation: a test that the core makes no network request that the project file did not ask for.

**Acceptance checks**
- A project listing the example plug-in validates (its schema fragment is merged) and runs its step and tool in CI on all three systems.
- With the plug-in removed, `slurpo validate` exits 2 and names the missing plug-in.
- The built-in tools and steps are registered through the public API (a test lists registrations).
- With `SLURPO_TEST_OFFLINE=1`, the full test suite passes, showing the core contacts nothing by itself.

**Model:** Fable 5.2 or Opus 5.6 for task 1; Sonnet 5.6 for the rest.

### Phase 13. Desktop app

**You can use:** a signed app with a native window for macOS, Windows and Linux that manages projects, shows live progress and includes the CLI, with no separate Node install.

**Scope**
- A local web UI served by `slurpo ui`: open or create a project, list sites, edit settings in forms generated from the schema, start, pause and stop runs with live progress, read logs and history, see schedule and tool status, and start the login flow.
- A trust prompt before a newly opened project may run commands, tools, hooks or plug-ins.
- An Electron shell: window and menus, the core running as a child process on the bundled Node, an "install command-line tool" action, auto-update.
- Signing and notarisation through Electron Forge.
- On macOS, login-item registration through the system API that an app bundle makes available.

**Left out:** an iOS app, browser bookmarks, the Services and Share menus.

**Tasks**
1. Run E7.
2. Write `docs/spec/ui.md`: screens and how each maps to control-API calls.
3. Build the web UI first, testable in a browser; then the shell; then packaging and signing.

**Risks**
- App size of roughly 150 MB or more. Accepted; noted in D15.
- Signing needs paid developer accounts, and one Windows signing service is limited to certain countries. Mitigation: the owner checks eligibility before this phase starts.
- Two front ends to maintain. Mitigation: the UI holds no logic; everything goes through the control API.

**Acceptance checks**
- Playwright tests drive `slurpo ui` on all three systems: create a project, add a site pointing at the test website, run it, see progress, open the mirror.
- Changing one setting in the UI changes exactly one line of `slurpo.yaml`.
- The packaged app starts on macOS and Windows runners, its bundled `slurpo --version` works, and it mirrors the test website.
- On macOS, `spctl --assess` accepts the notarised build.
- Opening a project that contains `run` steps shows the trust prompt, and declining prevents any command from running (test).

**Model:** Opus 5.6 for tasks 2 and the shell; Sonnet 5.6 for screens.

## 9. Testing

### The local test website

Tests never contact a real site. They use a test website that lives in `testsite/` and is started by the test runner on `127.0.0.1` with a free port.

- **Scenarios.** Each scenario is a small fixture site: a folder of files plus, where needed, a few lines of code for behaviour that static files cannot show (redirects, validators, delays, logins).
- **Host names.** A scenario is crawled as `http://<scenario>.slurpo.test/` and `https://<scenario>.slurpo.test/`, without a port, so mirror paths are the same on every run. More hosts of one scenario are labels in front (`www.scope.slurpo.test`, `cdn.assets.slurpo.test`), and a host of another site is `<scenario>.slurpo-other.test`. Slurpo's HTTP client has a test-only map that sends these names and their ports to the test website on the loopback address, and the browser is started with the matching resolver rule. The test website also listens with TLS, using a test certificate committed under `testsite/tls/`. No DNS or hosts-file change is needed. (changed by the Phase 2 specifications: `docs/spec/engine.md`, sections 4.1 and 4.7)
- **Request log.** `GET /_log` returns every request the test website has received, so tests can assert what was and was not fetched, how many connections were open, and the gaps between requests.
- **Control.** `POST /_control` lets a test change, add or remove pages between runs and move the test website's clock.
- **Offline guard.** The test runner sets `SLURPO_TEST_OFFLINE=1`. With it, the HTTP client refuses any address that is not loopback, and the browser blocks every non-loopback request. A test that tried to reach a real site would fail.

| Scenario | What it covers | Added in |
|---|---|---|
| `basic` | A few linked pages with an image and a stylesheet | 1 |
| `assets` | `srcset`, `data-src`, inline styles, CSS `@import` and `url()`, fonts, an asset host outside scope | 2 |
| `scope` | Hosts, subdomains, directories, include and exclude rules, `www` and bare host | 2 |
| `robots` | Disallow and wildcard rules, meta robots, `X-Robots-Tag`, `nofollow`, `Crawl-delay`, a script that a page needs under a disallowed path | 2 |
| `sitemap` | A sitemap index with dated entries | 2 |
| `redirects` | Chains, loops, redirects out of scope, http to https | 2 |
| `names` | Reserved Windows names, forbidden characters, very long names, case-only differences, query strings, hostile file names | 2 |
| `encoding` | Legacy character sets, missing and wrong `charset`, wrong media types | 2 |
| `auth-basic` | A password prompt on every URL including `robots.txt`, as on site B | 2 |
| `traps` | A calendar with endless "next" links; repeating path segments | 2 |
| `big` | Thousands of generated pages, for interruption and memory tests | 2 |
| `update` | Pages that change, appear and vanish between runs; validators | 3 |
| `errors` | 404, 410, 429 with `Retry-After`, 503, slow answers, a fake challenge page | 3 |
| `js` | Script-inserted content, lazy images, canvas-drawn text, a blob image | 4 |
| `auth-form` | Login form, session cookie, logout link, session expiry | 4 |
| `parity` | One fixture per phase 9 item | 9 |

### Kinds of test

| Kind | What it checks | Runs |
|---|---|---|
| Unit | Naming, URL rules, config loading, cron translation, skip keys | Every push, all three systems |
| Golden mirror | The whole output tree for a scenario, compared file by file with a committed expected tree | Every push, all three systems |
| Offline link check | Every local link in a produced mirror resolves | Every push |
| Request-log assertions | Politeness, robots, "fetched once", conditional requests | Every push |
| Interruption | `kill -9` at random moments, then resume | Every push (short), nightly (long) |
| Browser | Rendering, sessions, screenshots, using the installed Chrome | Every push, all three systems, separate job |
| Scheduler | Real entries installed and fired on each runner, where E4 showed it works | Nightly |
| Docker | Images build, run a routine, stop cleanly | Every push, Linux |
| Recipes | Real Tesseract and ImageMagick on fixture files | Nightly, Linux |
| Scale | 50,000 pages, memory ceiling | Nightly |
| Manual, real sites | Slow sample crawls of sites A to E, written up in `docs/experiments/` | By hand, per phase |

Golden trees are committed under `test/golden/<scenario>/`. A `.gitattributes` rule turns off line-ending conversion for them, so Windows checkouts compare byte for byte. `npm run golden:update` regenerates them, and the resulting diff is reviewed like code.

### CI on three systems

- `ci.yml` on every push and pull request: `ubuntu-latest`, `macos-latest`, `windows-latest`, each with Node 24 and Node 26. Node is always installed with `actions/setup-node`, because the runners' default Node differs (Windows currently ships 22).
- A browser job per system using `channel: 'chrome'`, since Chrome is preinstalled on all three runner images.
- A Docker job on Linux only, because container jobs need a Linux runner.
- `nightly.yml` for the scheduler, recipe and scale tests.
- A licence check and `npm audit` on every push.

**What CI cannot show**, and so is covered by manual checklists in the user documentation: behaviour across sleep, battery and power-off; Windows tasks running while logged off; macOS privacy prompts; real sites.

## 10. SiteSucker feature map

Every feature in section 5 of the report is listed, in the report's order. "Phase" is where Slurpo gets the equivalent. "Not planned" always has a reason. "n/a" means the feature only exists because of how SiteSucker works.

### General pane (report 5.1)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Delete robots.txt | `robots.txt` is kept in the state folder and never written into the mirror | 2 |
| Ignore Robot Exclusions | `robots: ignore`. Rules addressed to `Slurpo` by name are always obeyed, as SiteSucker does for its own name. `robots: pages-only` is a middle setting that SiteSucker lacks | 2 |
| Ignore rel="nofollow" | `nofollow: ignore` | 2 |
| Include Supporting Files | `assets: anywhere` | 2 |
| Always Download HTML and CSS | `revisit: { pages: 0s }` with `refetch: if-changed`. Its side effect as an allow rule is not copied; the report doubts it | 3 |
| Download Error Pages | `save_error_pages: true` | 9 |
| Ask For Destination | Not planned: the CLI never prompts. `output:` or `--output` | – |
| Connections | `connections`, `per_host.connections` | 2 |
| Login Dialog | Not planned as a dialog. Credentials are references; missing ones end the run with exit 5 | 2 |
| File Replacement: Never / Always / With Newer | `refetch: never / always / if-changed` | 3 (only "never" in 2) |
| File Modification: None / Localize / Delete After Analysis | `modify: none / localize / delete-after-analysis` | 2 (localize), 9 (others) |
| Destination Folder, changeable while paused | `output:`. Stop, move the folder, edit the key, run again | 2, 3 |

### Log pane (5.2)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Log Errors, Warnings, Final Status | `log: [errors, warnings, summary]`; also in each run record | 3 |
| Log Media Types | `log: [media-types]` | 3 |
| Log Download History | `log: [history]`; the database also holds every URL and its file | 3 |

### Limit pane (5.3)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Maximum Number of Levels | `max_depth`. Slurpo counts start URLs as 0; SiteSucker counts them as 1 | 2 |
| Maximum Number of Files | `limits.max_files` | 2 |
| Maximum File Size | `limits.max_file_size` | 2 |
| Minimum File Size | `limits.min_file_size` | 9 |
| Minimum Image Size | `limits.min_image_size` in pixels, not screen percentage | 9 |

### Request pane (5.4)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Identity | `user_agent`; named presets in phase 9. "Web View" identity is the browser's own when rendering | 2, 4, 9 |
| Attempts | `attempts` | 2 |
| Timeout | `timeout` | 2 |
| Delay, Delay Range | `per_host.delay`, `per_host.jitter` | 2 |
| Domains to Delay | `per_host.applies_to` | 9 |

### URL pane (5.5)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Check All Links | `slurpo check-links` | 9 |
| Scan Sitemaps for URLs | `sitemaps: true` | 2 |
| Scan Comments for URLs | `scan: [comments]` | 9 |
| Treat Ambiguous URLs as Folders | `ambiguous_as_folder` | 2 |
| Download Links in PDFs | `scan: [pdf]` | 9 |
| Constraint: None | `scope: any` | 2 |
| Constraint: Host | `scope: host`. Slurpo treats `www.` and the bare host as one; SiteSucker does not | 2 |
| Constraint: Host + 1 | `external_depth: 1` | 9 |
| Constraint: Subdomains | `scope: subdomains`, using the public suffix list | 2 |
| Constraint: Directory | `scope: directory` | 2 |
| Constraint: URL Settings | `scope: rules-only` | 2 |
| Include table, Exclude table | `rules` with `include` and `exclude` entries | 2 |
| Decision order | Section 5. Excludes placed first reproduce SiteSucker's order | 2 |
| Plain entries match by prefix | `prefix:` | 2 |
| Regex entries, ICU syntax, whole-URL match | `regex:`, JavaScript syntax, searches unless anchored. The importer converts | 2, 10 |

### Path pane (5.6)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Ignore Filename in Headers | Slurpo ignores header file names by default, so names depend only on the URL. `naming.content_disposition: use` turns them on | 9 |
| Replace Special Characters with '_' | Always on, with Windows rules added | 2 |
| Unicode look-alike characters instead of '_' | Not planned: look-alikes are hard to type and unsafe across systems | – |
| Replace table (path rewriting) | `naming.replace`, all matching rows applied in order | 9 |

### Webpage pane (5.7)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Text Encoding: auto-detect | Automatic | 2 |
| Text Encoding: chosen | `encoding:` | 9 |
| Format HTML | `tidy: true` | 9 |
| Download Using Web Views | `render.mode: browser` | 4 |
| Create PDF (whole site) | `slurpo tool pdf --site`; single pages in phase 4 | 4, 9 |
| Add Headers and Footers | PDF tool options | 9 |
| Save Delay | `render.save_delay` | 4 |
| Web View Size | `render.viewport` in pixels | 4 |
| Attributes table | `scan_attributes`; `data-src`, `data-srcset` and `data-image` are built in | 2, 9 |
| Patterns: Substitute Early, Substitute Late | `transforms` | 9 |
| Patterns: Extract URL, Include URL, Exclude URL | `transforms` | 9 |
| Patterns: Retry If Found, Retry If Missing | `transforms` | 9 |
| Order of work on each page | Kept, as a table-driven test | 9 |
| Injected JavaScript | `render.script` | 4 |
| Messages `delay`, `log`, `url` | Same names | 4 |
| Messages `rename`, `save`, `saveLast` | Same names | 9 |
| Message `progress` | Reported as an event | 9 |

### File Type pane (5.8)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Filter: allow all / allow specified / disallow specified | `file_types.mode` | 9 |
| Groups: archives, audio, images, custom | `file_types.groups` | 9 |
| Group: video (Pro) | Same key, in the open core | 9 |
| Custom Types table | `file_types.custom` | 9 |
| HTML Types table | `file_types.html` | 9 |
| Replace table (media-type correction) | `file_types.replace`, first matching row | 9 |

### Script and Video panes (5.9, 5.10)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Pre-analysis and post-analysis scripts | `hooks.before_analysis`, `hooks.after_analysis`, same contract | 9 |
| Open Scripts Folder | n/a: scripts live in the project's `scripts/` folder | – |
| Preferred Resolution (Pro) | Not built in. The yt-dlp recipe's own format option | 9 (recipe) |

### Application preferences (5.11)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Source of bookmarks | Not planned: a browser-bookmark reader serves no CLI use | – |
| Clear document changes | n/a: there is no unsaved-document state | – |
| Drag triggers download | Not planned for the CLI. The desktop app may accept dropped URLs | 13 (optional) |
| Show All (restore warnings) | n/a | – |
| Settings files (presets), import and export | `presets` and `include`; sharing is copying a text file | 1 |
| Identities (custom user agents) | User-agent presets | 9 |

### Finding links (5.12)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Scans HTML and CSS; stops when no links remain | Same | 2 |
| The listed tags and the `style` attribute | Same list | 2 |
| Forms: `action` and input `src` only | Same | 2 |
| Does not see URLs inside JavaScript | Same in HTTP mode. Browser mode records what scripts request | 4 |
| `srcset`, `data-*` URLs, CSS `@import`, meta refresh | Same | 2 |
| Local seed file of links | A `file:` start URL | 9 |
| Restart from an earlier download with other settings | `slurpo mirror --from <saved page>` | 9 |

### Request timing and limits (5.13)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Levels count link distance | `max_depth` | 2 |
| Per-host delay; longer `Crawl-delay` wins | Same | 2, 3 |
| Automatic delay after 429, 430, 202, 502 | Back-off with `Retry-After` on 429, 502, 503 and 202 | 3 |
| Status letters showing each delay's cause | The cause is a field on the delay event | 3 |
| Pauses at critical memory pressure | Not needed: state is on disk, and memory use is tested | 2 |
| Fetches robots.txt first; sends Referer | Same | 2 |
| Keeps the display on | Not planned for the CLI: use the system's own tool (`caffeinate`, power settings). The desktop app can hold a wake lock | 13 (optional) |

### Rewriting links (5.14)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Saved targets become relative links; others absolute | Same | 2 |
| A page is rewritten only after all its links were tried | Replaced by the repeatable localize pass, which removes the "stopped early" problem | 2 |
| The folder can be moved | Same | 2 |
| Links in PDFs are not rewritten | Same limit. Not planned: rewriting PDFs risks corrupting them | – |
| URLs sent by the `url` message or returned by scripts are not rewritten | Improved: they are queued like any other link and rewritten when saved | 4, 9 |
| Removes `crossorigin` and `integrity` | Same | 2 |
| "Localized" and "NoFollow" marker keywords | n/a: that state is in the database | – |

### File names and folders (5.15)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Destination / host / URL path | Same | 2 |
| `index` for folder URLs; ambiguous URL handling | Same | 2 |
| Content-Disposition names | Opt-in (see Path pane) | 9 |
| Special characters; names cut at 255 | Windows-safe names; 200 bytes with a hash | 2 |
| Extension from media type; correction table | Automatic; `file_types.replace` | 2, 9 |
| Empty folders deleted | With `prune` | 3 |
| macOS "Where from" attribute | `slurpo report --files` lists the URL of every file, on every system | 3 |
| `_downloads.html` | A generated `index.html` at the top of the mirror | 9 |

### Pause, resume, skip and stop (5.16)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Pause / Resume | `slurpo ctl pause`, `resume` | 3 |
| Save during a download, resume later | State is always saved; the next run continues | 2 |
| Skip (one file) | `slurpo ctl skip <url>` | 3 |
| Next (abandon this site, start the next) | `slurpo ctl next` ends the current step and continues the routine | 5 |
| Stop (and clear the queue) | `slurpo ctl stop` or Ctrl-C | 3 |
| Stop and Create PDF | Not planned as one action: stop, then run the PDF tool | – |
| Stop Adding Files | `slurpo ctl stop-adding` | 3 |
| Log in again after a long pause | Exit 5, then `slurpo login` and run again | 4 |

### Replacement, errors and suggestions (5.17)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Replacement overrides for HTML/CSS and error pages | `revisit` per kind; failed URLs are retried every run | 3 |
| "Error" keyword to force a refetch | `slurpo mirror <site> --refetch <url or pattern>` | 3 |
| Retries for timeouts, connection errors, 429, 502, 504 | Same, plus 503 | 2 |
| 502 retried after a short wait; a successful retry deletes the old error page | Same | 3 |
| Suggested Settings | Suggestions in `slurpo report` | 3 |
| archive.org preset | A documented preset. SiteSucker's own values are unpublished, so it is built fresh | 9 |
| Documented recipes (images only, Squarespace, embedded video, moving disks, `www` host) | Recipes in the user documentation | 9, 11 |

### Robots, login, proxy and certificates (5.18)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| robots.txt, Crawl-delay, robots META, X-Robots-Tag, nofollow | Same | 2, 3 |
| Sitemaps named in robots.txt | Same | 2 |
| Basic auth | `auth.basic` | 2 |
| Keychain credentials | Not in the core. A secret provider plug-in can add the system keychain | 12 |
| Form login in a built-in browser | `slurpo login` | 4 |
| Password AutoFill | Not planned: the automation browser profile has no access to your saved passwords, by design | – |
| Warning to exclude logout links | Documented; `slurpo report` flags a session that ended mid-crawl | 4 |
| System proxy | `proxy:` and the usual `HTTP_PROXY` variables | 9 |
| Certificate trust panel | Verification is always on. `tls` keys allow an extra authority or named exceptions | 9 |

### Documents, queue and history (5.19)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Document (URL, settings, queue, paused state) | The project file holds intent; the state folder holds progress | 1 |
| Settings layers | Built-in defaults, `defaults`, presets, site | 1 |
| No auto-save | n/a: text files | – |
| Queue of URLs with one set of settings | `start_urls`, and steps in a routine. Each site has its own settings | 2, 5 |
| Queue editing | Edit the file; the desktop app later | 1, 13 |
| Several sites at once | Separate processes; per-site locks keep them apart | 3 |
| Accepted URLs: http, https | Same | 2 |
| Accepted URLs: `file://` HTML or CSS | `file:` start URLs | 9 |
| Several URLs, or a text file of URLs | A `start_urls` list; `slurpo get <url>…` for a one-off mirror without a project file | 2 |
| History of 40 recent URLs | Run history | 5 |
| Bookmarks | Not planned (see preferences) | – |
| Status display | Progress line, `slurpo status`, JSON events | 3 |
| Transfer to iOS | Not planned: there is no iOS app. A mirror is a plain folder that any sync tool can move | – |

### Automation (5.20)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| AppleScript dictionary | The CLI, `--json` events and `slurpo ctl` | 1, 3 |
| Automator action | Routines | 5 |
| Scheduling by Calendar Alarm | `schedules` | 8 |
| Services menu, Share menu, drops on the app icon | Not planned: macOS interface hooks with no cross-platform equivalent. `slurpo get <url>` covers the need | – |
| `sitesucker:` URL scheme | Not planned, for the same reason | – |
| Shortcuts action | No dedicated action; Shortcuts can run the CLI | – |
| Per-page hooks | `hooks`, `render.script` | 4, 9 |
| (Missing in SiteSucker) hooks before and after a whole site | `run` steps in routines | 5 |

### Menus, toolbar and interface (5.21)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| New, Open, Save documents | Project folders | 1 |
| Open File, Log, Destination Folder, Downloads | Paths are printed; `slurpo runs log`; `slurpo serve`; buttons in the desktop app | 2, 5, 13 |
| Add Error Keyword to File | `--refetch` | 3 |
| Reset Status | `slurpo mirror --fresh` | 2 |
| Control menu: Download, Next, Pause, Resume, Stop, Stop Adding Files, Open Browser | `mirror`, `run`, `ctl`, `login` | 2–5 |
| Settings menu: presets, user and factory defaults, Suggested Settings | `presets`, `defaults`, `slurpo report` | 1, 3 |
| Toolbar, tabs, full screen, Customize Toolbar, window list | Not planned as such. The desktop app has its own layout | 13 |
| History and Bookmarks menus | Run history; bookmarks not planned | 5 |
| URL field drag and drop | Desktop app, optional | 13 |
| Pro: Registration, Check for Updates | Desktop app auto-update. Pro licensing is in the Pro package | 13 |

### Pro-only features (5.22)

| SiteSucker feature | Slurpo equivalent | Phase |
|---|---|---|
| Video download (YouTube, Vimeo, WordPress, Wistia embeds) | Not built in: the report shows it needs constant upkeep. A recipe runs yt-dlp as an external tool. Plain `<video>` files are ordinary assets | 9 (recipe), 2 |
| Preferred Resolution, Video Files group | yt-dlp options; `file_types` group | 9 |
| HLS video through ffmpeg, Adobe Portfolio video | Through yt-dlp where it supports them; otherwise not planned | 9 (recipe) |
| Tor sites | Not planned: its current status in SiteSucker is unknown, and it widens the abuse surface | – |
| Trial, registration window | n/a | – |

### Limitations the manual admits (5.23)

| SiteSucker limitation | In Slurpo |
|---|---|
| Cannot see URLs in JavaScript | Same in HTTP mode; browser mode records them (phase 4) |
| No video in the standard edition | Plain video files are saved; embeds through the yt-dlp recipe |
| Very large sites exhaust memory | State is on disk; a 50,000-page memory test runs nightly (phase 2) |
| Robots rules naming the tool cannot be overridden | Same policy |
| Stopping early leaves links unlocalized | Removed by the separate localize pass (phase 2) |
| PDF page order is random; PDF links are not localized | Page order follows the crawl order (phase 9); links in PDFs stay as they are |
| No auto-save; rough count of files remaining | State is always saved; the count is exact for known URLs (phase 3) |
| One set of settings per queue | Each site has its own settings |

### Version, price and languages (5.24)

| SiteSucker fact | In Slurpo |
|---|---|
| macOS 14 or later only | Windows, macOS and Linux (phase 1) |
| Interface in seven languages | English only. Not planned until the desktop app has users who ask |
| Paid app | Free open core; paid Pro services later (phase 12 outline) |

## 11. Models and the double-credit window

Double credits run for about ten days from 24 December 2026, so to about 2 January 2027. The hardest design work goes there. The rule used: Fable 5.2 where a wrong design is expensive to undo (data model, naming, update rules, rendering) and for specifications that smaller models will implement from; Opus 5.6 for tricky implementation against a written specification; Sonnet 5.6 for well-specified, test-driven work.

| Phase | Needs Fable 5.2 | A smaller model can do |
|---|---|---|
| 1 Foundation | Project-file specification and schema | Scaffolding, commands, CI, Docker (Sonnet) |
| 2 Static mirror | All of it: specs for URLs, naming, state and localizing, and the engine | – |
| 3 Update, resume, control | Update-rule table, update logic, control-API specification | Control channel, report (Opus) |
| 4 Browser, logins, screenshots | All of it | – |
| 5 Routines, Docker, Action | – | All (Sonnet; Opus reviews locks and signals) |
| 6 Processing | The tool-contract specification | Implementation (Opus), recipes (Sonnet) |
| 7 Linking results into pages | The specification, if the window is open | Implementation (Opus) |
| 8 Triggers | The scheduling specification with translation tables | Back ends (Opus), daemon and docs (Sonnet) |
| 9 Parity extras | – | Items (Sonnet); transforms and hooks (Opus) |
| 10 Import, config editing | – | All (Sonnet) |
| 11 Public release | – | All (Sonnet) |
| 12 Plug-in API | The API specification | Implementation (Sonnet) |
| 13 Desktop app | – | Architecture and shell (Opus), screens (Sonnet) |
| Experiments | E1, E2, E6 | E3, E4, E5, E7 (any model) |

### Suggested use of the ten days

| Days | Work, with Fable 5.2 |
|---|---|
| 1 | E1 and E2 (after the owner approves the installs). Phase 1 specification and schema. |
| 2 | Rest of phase 1. E5. Phase 2 specifications. |
| 3–4 | Phase 2 engine and localizer. |
| 5–6 | Phase 3. |
| 7–8 | E6 and phase 4. |
| 9 | Specifications for phase 6 (tool contract), phase 7 (attach) and phase 8 (scheduling). |
| 10 | Specification for phase 12 (plug-in API). Review of everything built so far against this plan. |

If the window runs short, keep the specifications of days 9 and 10 ahead of unfinished implementation in phases 3 and 4: Opus 5.6 can finish implementation from a good specification later, but cannot replace the design.

## 12. Check against the six requirements

| Requirement | Where it is met | How it is proved |
|---|---|---|
| R1 Windows, macOS, Linux | Every phase. Windows-safe names (section 3), three scheduler back ends (phase 8) | Every acceptance check runs on all three systems in CI; golden trees are identical across them |
| R2 CLI, Docker, GitHub Actions | CLI from phase 1; Docker build from phase 1; published images and the Action in phase 5; no prompts without a terminal; exit codes (section 6) | Phase 5 checks: a routine in the Docker image; `docker stop` handling; the Action on three runner systems |
| R3 Editable text configuration in git | Section 5; phase 1. Secrets and state are kept out of the file | Phase 1 checks: validation with line numbers; secrets never printed; phase 10: edits keep comments |
| R4 Scheduled, startup, login, service | Phase 8: `schedules` with `cron` and `trigger: login \| startup`; `slurpo service` | Phase 8 checks on each runner, the mocked-clock daemon tests, and the manual Mac checklist. Sleep, battery and logged-off Windows behaviour stay unverified until tested on real hardware (E4) |
| R5 Routines of ordered steps mixing downloads and commands | Phase 5: `mirror`, `run`, `wait`, `localize`; phase 6 adds `process` | Phase 5 checks: order, failure, `finally`, timeouts, locks |
| R6 Steps that run external tools: screenshots, thumbnails, OCR, audio | Phase 4 (screenshot and PDF tools), phase 6 (contract, `process`, recipes for thumbnails, OCR, speech), phase 7 (results linked into pages) | Phase 6 checks, including real Tesseract and ImageMagick in CI and hostile file names |

The full SiteSucker feature list is covered by section 10: every row of the report's sections 5.1 to 5.24 has a phase, "n/a" or "not planned" with a reason.

## 13. Decisions to double-check, and smaller decisions already made

### For the owner to double-check

1. **Licence and business model (D16).** Apache-2.0 lets anyone, including a competitor, host or sell Slurpo. That is fine if Pro earns from services. If not, AGPL with a contributor agreement is the alternative, and it must be chosen before outside contributions arrive.
2. **No single-file binary at first (D14).** Installs need Node 24, Docker or, later, the desktop app.
3. **"Service" on Windows is a boot-time scheduled task (D13),** not a Service Control Manager service, unless the WinSW recipe is used.
4. **Own engine, not SiteOne (D2).** E1 is the check. It is the first thing to run.
5. **Electron for the desktop app (D15).** Large downloads, but one codebase.
6. **Polite defaults (D17), changed after E1.** The default is now one request a second per host. Site A rate-limits at that pace and needs one request every 3 seconds, so its first full mirror (about 40,000 pages plus assets) takes roughly two days, not six to eight hours. Later runs are short because of D18.
7. **The real site addresses are kept out of git** (`experiments/sites.local.yaml`). Say so if they should be committed.
8. **No bot-protection evasion (D20).** Three of the five sites are behind Cloudflare. If one starts challenging Slurpo, the plan's answer is to slow down or stop, not to work around it.
9. **SiteSucker Pro on this Mac is 5.7.5,** while the report describes 6.2. Import fixtures will come from 5.7.5 unless a 6.2 copy is available.
10. **Pro and the law.** Selling crawling or storage of third-party sites has copyright and terms-of-service exposure. Get advice before launch.
11. **`robots.txt` and the files a page needs (from E1). Decided on 24 December 2026:** an opt-in setting, `robots: pages-only` (D21). The default still obeys `robots.txt` for every file. Sites A and D need the setting to get their jQuery. The example in section 5 still shows `# obey | ignore` in its comment, because it must stay identical to `examples/full/slurpo.yaml`; both change together when the schema gains the value.
12. **Image text on site A (from E2).** It was not found. Name a page where it appears, and say whether it needs a login or a phone, or accept that site A is a plain-text site and that OCR and `attach` are not needed for it.

### Smaller decisions already made

- The project file is `slurpo.yaml`; state is in `.slurpo/` beside it; mirrors and derived files default to `mirrors/` and `derived/`.
- Sites are called `sites`, not `projects` as in the report, because the folder is the project.
- Minimum Node is 24.15 (for `node:sqlite` at release-candidate level). CI also runs Node 26.
- Tests use Node's built-in runner; no test framework is added.
- Libraries: `yaml`, `zod`, `undici`, `parse5`, `css-tree`, `tough-cookie`, `tldts`, `croner`, `commander`, `playwright-core` (optional). `robots-parser` was on this list and is replaced by Slurpo's own parser, as `docs/spec/urls-and-rules.md` records. (changed by the Phase 2 specifications) All are MIT, ISC, BSD or Apache-2.0. A phase may swap one for an equivalent if it records why.
- Crawlee and website-scraper are not used.
- Start URLs are depth 0.
- `www.` and the bare host count as one host.
- File names are Windows-safe on every system.
- Header-supplied file names are ignored by default.
- Default limits: 4 connections per site, 1 per host, 1 s delay with 50% jitter, 60 s timeout, 3 attempts, 2,000-character URLs, 10 redirect hops. (Per-host values changed with D17 after E1.)
- `prune` is off by default.
- Tool output never goes into the mirror; only the localizer writes there.
- Exit code 3 means "finished with too many errors" and is distinct from failure.
- No telemetry.
- English only.

## 14. Sources for facts this plan depends on

Checked on 24 December 2026. Report and notes citations are not repeated here.

| Fact | Source |
|---|---|
| Node release lines and end-of-life dates | https://github.com/nodejs/Release |
| Single executable applications: stability, platforms, `--build-sea` | https://nodejs.org/api/single-executable-applications.html |
| `node:sqlite` stability | https://nodejs.org/docs/latest-v24.x/api/sqlite.html |
| Type stripping: stability and unsupported syntax | https://nodejs.org/docs/latest-v24.x/api/typescript.html |
| `node:test` | https://nodejs.org/docs/latest-v24.x/api/test.html |
| Playwright version, channels, browser cache | https://playwright.dev/docs/browsers |
| Playwright saved logins and shared cookie jar | https://playwright.dev/docs/auth , https://playwright.dev/docs/api/class-apirequestcontext |
| Playwright "is not supposed to be bundled" | https://github.com/microsoft/playwright/issues/32601 |
| Playwright does not support Alpine | https://playwright.dev/docs/docker |
| Chrome and Node on hosted runners | https://github.com/actions/runner-images |
| JavaScript action runtime; composite actions | https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax |
| Container jobs need Linux runners | https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers |
| SiteOne: release, last commit, browser-mode limits, events | https://github.com/janreges/siteone-crawler (README, `docs/EVENTS.md`, `src/export/offline_website_exporter.rs`) |
| Crawlee native add-ons | https://github.com/apify/crawlee (`packages/impit-client`, `packages/fs-storage`) |
| Electron version, bundled Node, `utilityProcess` | https://releases.electronjs.org/releases.json , https://www.electronjs.org/docs/latest/api/utility-process |
| Tauri Node sidecar | https://v2.tauri.app/learn/sidecar-nodejs/ |
| Windows task settings and logon types | https://learn.microsoft.com/en-us/windows/win32/taskschd/ |
| launchd commands and plist keys | https://keith.github.io/xcode-man-pages/launchctl.1.html , https://keith.github.io/xcode-man-pages/launchd.plist.5.html |
| systemd timers; cron day semantics | https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html , https://man7.org/linux/man-pages/man5/crontab.5.html |
| Zod JSON Schema export | https://zod.dev/json-schema |
| `yaml` package: comments, YAML 1.2 default, line positions | https://eemeli.org/yaml/ |
| `croner`: time zones, previous and next runs | https://github.com/Hexagon/croner |
| Node Docker image tags | https://hub.docker.com/_/node |
| Library versions and licences | `npm view <name>` on the registry |
| SiteSucker Pro document type and scripting dictionary | `Info.plist` and `SiteSuckerPro.sdef` inside the app on the development Mac (read, not run) |
| Target sites' servers, robots rules and sitemaps | One request each to the home page, `robots.txt` and, for site A, the sitemap index and one chapter page |
| Tools on the development Mac | `command -v`, `tesseract --list-langs`, `say -v '?'` |

Not verified, and marked as such where used: user-level timers, the macOS GUI launchd domain and interactive tasks on hosted runners; a standard Windows user creating a logon-trigger task; `node:sqlite` inside an Electron child process; whether site A has image text at all (E2 found none); mirror quality of SiteSucker on the real sites (E1 measured the spike and Wget only).
