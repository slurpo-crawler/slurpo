# Open-source website mirroring tools: fork, engine or reference for a SiteSucker-like app

All stars, issue counts, releases and commit dates were read from the GitHub API on **2026-12-23 (UTC)** unless a finding says otherwise. "Open issues" excludes pull requests. No project was installed or run, so every feature statement comes from docs or source, not from a test. "Docs" = the project's own claim; "source" = seen in code.

## Which projects are maintained, and under what licence?

### Takeaway
HTTrack (GPL-3.0-or-later, C) and SiteOne Crawler (MIT, Rust) are the two strong, active, cross-platform candidates. HTTrack is not dormant: it had a release on 2026-11-29 and over 2,000 commits in 2026. Several well-known names are stale, are not mirrors, or are not open source.

### Cited Findings

**Serious candidates (write a browsable folder)**

| Project | Licence (file read) | Language | Latest release | Last commit | Stars | Open issues | Commits in 2026 | Top contributor share |
|---|---|---|---|---|---|---|---|---|
| [xroche/httrack](https://github.com/xroche/httrack) | GPL-3.0 text; man page SPDX says GPL-3.0-or-later | C | 3.52.0, 2026-11-29 | 2026-12-23 | 4,887 | 2 | ~2,186 | xroche 3,087; next human 10 |
| [janreges/siteone-crawler](https://github.com/janreges/siteone-crawler) | MIT | Rust | v2.5.1, 2026-06-27 (tag v2.6.1 exists with no release) | 2026-09-27 | 1,063 | 18 | ~354 | janreges 766; next 4 |
| [rockdaboot/wget2](https://github.com/rockdaboot/wget2) | Wget2 GPLv3+, libwget LGPLv3+ | C | 2.3.0, 2026-09-21 | 2026-11-05 | 820 | 36 | ~174 | rockdaboot 2,917; next 115 |
| [GNU Wget](https://gitlab.com/gnuwget/wget/-/raw/master/NEWS) | GPL-3.0 | C | 1.25.0, 2024-11-10 (latest stable in NEWS) | not checked upstream | n/a | n/a | n/a | n/a |
| [website-scraper](https://github.com/website-scraper/node-website-scraper) | MIT | JavaScript (Node >= 22.12) | v6.1.1, 2026-12-22 | 2026-12-22 | 1,775 | 2 | ~55 | s0ph1e 320, aivus 119 |
| [website-scraper-puppeteer](https://github.com/website-scraper/website-scraper-puppeteer) | MIT | JavaScript | v2.1.1, 2026-12-05 | 2026-12-21 | 379 | 0 | not counted | not counted |
| [cornelk/goscrape](https://github.com/cornelk/goscrape) | MIT | Go | v0.3.0, 2025-01-01 | 2026-07-14 | 218 | 8 incl. PRs | not counted | not counted |
| [PKHarsimran/website-downloader](https://github.com/PKHarsimran/website-downloader) | MIT | Python | v2.7.0, 2026-10-25 | 2026-12-04 | 255 | 0 | ~111 | PKHarsimran 168; next human 3 |
| [MIDILLI-Tech/WebScoop](https://github.com/MIDILLI-Tech/WebScoop) | MIT | TypeScript/Electron | v0.95.0, 2026-12-22 | 2026-12-23 | 7 | 0 | repo created 2026-10-28 | vgezer 44; next human 2 |
| [Skallwar/suckit](https://github.com/Skallwar/suckit) | MIT or Apache-2.0 | Rust | v0.2.0, 2022-04-28 | 2026-03-12 | 812 | 35 | ~2 | Skallwar 142, CohenArthur 96 |
| [goclone-dev/goclone](https://github.com/goclone-dev/goclone) | MIT | Go | v1.2.2, 2025-08-20 | 2026-05-26 | 2,322 | 12 | ~5 | imthaghost 100 |
| [shurco/goClone](https://github.com/shurco/goClone) | MIT | Go | v1.0.5, 2026-03-22 | 2026-12-18 (dependency bot) | 132 | 0 | ~75, mostly bots | shurco 33 human commits |
| [rajatomar788/pywebcopy](https://github.com/rajatomar788/pywebcopy) | Apache-2.0 header (GitHub shows NOASSERTION) | Python | 7.1, 2025-05-13 | 2025-05-13 | 638 | 25 | 0 | rajatomar788 122 |

- None of the repos above is flagged archived — [GitHub API, e.g. httrack](https://api.github.com/repos/xroche/httrack).
- The GitHub repo `mirror/wget` is a stale mirror (last commit 2024-06-09); use GNU GitLab instead — [mirror/wget](https://github.com/mirror/wget).
- HTTrack shipped six releases between 2026-09-11 (3.50.2) and 2026-11-29 (3.52.0) — [HTTrack releases](https://github.com/xroche/httrack/releases).
- HTTrack accepts AI-assisted patches with mandatory attribution and requires DCO sign-off on every commit — [CONTRIBUTING.md](https://github.com/xroche/httrack/blob/master/CONTRIBUTING.md).

**Listed in the brief but not suitable as a mirror base**

| Project | Licence | State | Why not |
|---|---|---|---|
| [Cyotek WebCopy](https://docs.cyotek.com/cyowcopy/current/licenseagreement.html) | Proprietary EULA, free of charge | 1.9.1.872, 2023-09-04 ([history](https://www.cyotek.com/cyotek-webcopy/revision-history)) | **Not open source**: modification, redistribution and reverse engineering are barred. Windows only |
| [Y2Z/monolith](https://github.com/Y2Z/monolith) | 0BSD | v2.12.0, 2026-11-02; 15,689 stars | Saves each given page as one HTML file; no crawler found in README |
| [SingleFile](https://github.com/gildas-lormeau/SingleFile) / [single-file-cli](https://github.com/gildas-lormeau/single-file-cli) | AGPL-3.0 | v2.39.0 (CLI), 2026-12-23 | Has `--crawl-links`, `--crawl-max-depth`, but output is one self-contained HTML per page, not a site folder with shared assets |
| [openzim/zimit](https://github.com/openzim/zimit) | GPL-3.0 | v3.2.0, 2026-11-24 | Docker-only; output is a ZIM file made from WARC |
| [browsertrix-crawler](https://github.com/webrecorder/browsertrix-crawler) | AGPL-3.0 | v1.15.6, 2026-12-11 | Output is WARC/WACZ, not a folder ([outputs](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/outputs.md)) |
| [grab-site](https://github.com/ArchiveTeam/grab-site) | MIT-style text (GitHub: NOASSERTION) | last commit 2026-12-14 | WARC output; native Windows unsupported (WSL only) |
| [wpull](https://github.com/ArchiveTeam/wpull) | GPL-3.0 | last commit 2023-01-16; 188 open issues | Effectively unmaintained upstream |
| [s0rg/crawley](https://github.com/s0rg/crawley) | MIT | v1.7.20, 2026-06-12 | Prints links; does not mirror |
| [ArchiveBox](https://github.com/ArchiveBox/ArchiveBox) | MIT | v0.9.77, 2026-10-27; 29,247 stars | Per-URL snapshots; its README sends users elsewhere for recursion beyond `--depth=1` |
| [Crystal](https://github.com/davidfstr/Crystal-Web-Archiver) | PolyForm Noncommercial 1.0.0 | v2.3.1, 2026-12-02 | Source-available, **not open source** |
| [spider-rs/spider](https://github.com/spider-rs/spider) | MIT | v2.54.10, 2026-12-13; 2,903 stars | Crawl library; its README describes `download` as saving HTML. Link rewriting not found, not ruled out |
| [EdwardSerfontein/sitestow](https://github.com/EdwardSerfontein/sitestow) | GPL-3.0 | created 2026-12-23, v1.1.0 | One day old, Windows GUI only |
| [voila-voila-dev/sitesucker](https://github.com/voila-voila-dev/sitesucker) | **No licence** | single import 2026-11-06 | Cannot legally be reused |

- WebHTTrack is not a separate project: it is HTTrack's web front end for Linux, BSD and macOS — [HTTrack README](https://github.com/xroche/httrack/blob/master/README.md).

### Inferences
- MIT/Apache projects (SiteOne, website-scraper, goscrape, website-downloader, WebScoop) can be forked under any licence, including closed source, if notices are kept.
- Forking HTTrack, or linking `libhttrack`, would make the resulting app GPL-3.0-or-later.
- Every serious candidate depends mainly on one person. A fork must be affordable to maintain alone.

### Gaps
- GNU Wget's own commit date, issue count and contributor data were not collected.
- The licences of bundled dependencies were not audited for any project.

## What are the copyleft implications of shelling out or bundling?

### Takeaway
Calling the `httrack` or `wget2` executable with arguments and reading its output files is normally treated as using a separate program. Linking the library is not. This is an engineering reading of the FSF's FAQ, not legal advice.

### Cited Findings
- The FSF says pipes, sockets and command-line arguments are normally used between separate programs, while linking into a shared address space almost certainly makes one combined program. Exchanging complex internal data structures can still combine them — [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation).
- Wget2 is GPLv3+, but its library `libwget` is LGPLv3+ — [Wget2 README](https://gitlab.com/gnuwget/wget2/-/blob/master/README.md).
- HTTrack ships an installable library with `pkg-config` support, public headers and example programs — [library.html](https://github.com/xroche/httrack/blob/master/html/library.html).

### Inferences
- An app under any licence can probably drive HTTrack as a subprocess. If the app *bundles* the binary (Docker image, installer), it must meet the GPL for that binary: include the licence and offer the source.
- AGPL tools (single-file-cli, browsertrix-crawler) can also be optional subprocesses, but modifying one and offering it over a network adds source-sharing duties.

### Gaps
- No legal review was done.

## Which SiteSucker-like features does each serious candidate have?

### Takeaway
HTTrack covers the most SiteSucker behaviour but cannot run JavaScript. SiteOne covers less of the update/resume side but renders JavaScript and is a single modern binary. No candidate was found with SiteSucker's full always/never/newer replacement choice, and none was confirmed to have a built-in embedded-video downloader.

### Cited Findings

Legend: Y = documented or seen in source; P = partial; N = documented absent; ? = not verified.

| Feature | HTTrack 3.52 | SiteOne | Wget / Wget2 | website-scraper | goscrape | website-downloader | WebScoop |
|---|---|---|---|---|---|---|---|
| Recursion + depth | Y | Y | Y | Y | Y | Y | Y |
| Include/exclude | Y (wildcard scan rules, not regex) | Y (PCRE) | Y (POSIX/PCRE) | Y (JS function) | Y (regex) | P (`--exclude`) | Y (regex; not in CLI table) |
| Host spanning | Y | Y | Y | Y (via filter) | P (external assets) | P (domain allowlist) | Y |
| File type / MIME filter | Y | P (by asset class) | Y | Y (selectors) | ? | ? | Y |
| Relative link rewriting | Y | Y | Y (`-k`) | Y | Y | Y | Y |
| CSS `url()` / `@import` | Y | Y | Y | Y / ? | P | Y | Y |
| `srcset` | Y | Y | Y (`data-srcset` in Wget2 2.3) | Y | Y (issue closed) | Y | ? |
| Resume / incremental | Y (cache, `--continue`, `--update`) | P (HTTP cache only) | Y (`-c`, `-N`) | N (refuses existing folder) | P (skips existing assets) | Y (`--update`, ETag) | Y |
| robots.txt | Y | Y | Y | N (no match in code search) | ? | Y (opt-in) | Y |
| Basic auth | Y | Y | Y | Y (via `got`) | Y | P (headers) | Y |
| Form login / cookies | Y (browser login bundles, cookies.txt) | P (header only) | P (`--post-data`, cookies) | P (headers) | P (cookie file) | P (cookie file) | Y |
| JS rendering | **N** | Y (Chrome via CDP) | N found | Y (plugin) | N | Y (Playwright) | Y (Puppeteer) |
| Video | P (HLS/m3u playlists) | P (`<video src>`) | ? | P (`<video>`, `<source>`) | ? | P (media assets) | ? |
| Rate limiting | Y | Y | Y | P (concurrency, plugin delay) | ? | Y | Y |
| Query-string names | Y (templates) | Y (hash or regex) | Y | Y | ? | Y (hash) | Y (hash) |
| Windows-safe names | Y | P (see below) | Y | Y (`filenamify`) | ? | Y (docs) | Y (tests listed) |

**HTTrack**
- Options include depth, external depth, size/time/rate caps, connections per second, random pauses, Retry-After handling, sitemap seeding, custom filename templates, 8.3/ISO9660 names, cookies.txt, WARC/WACZ output and change reports — [man page](https://github.com/xroche/httrack/blob/master/man/httrack.1).
- It does not run JavaScript. Its guide says URLs built at runtime are invisible and that no flag fixes this — [cmdguide.html](https://github.com/xroche/httrack/blob/master/html/cmdguide.html).
- 3.51 added login by pasting a browser "Copy as cURL" command; 3.52 added HLS/m3u link following and certificate checking, which is **off by default** — [history.txt](https://github.com/xroche/httrack/blob/master/history.txt).
- Machine-readable interfaces: `hts-manifest.jsonl` (URL, path, status, SHA-256), `hts-events.jsonl`, a JSON command file (pause, resume, stop, add_url, setfilters) and distinct exit codes — [output.html](https://github.com/xroche/httrack/blob/master/html/output.html), [man page](https://github.com/xroche/httrack/blob/master/man/httrack.1).

**SiteOne Crawler**
- Documents regex include/ignore, multi-domain clones, `--replace-content`, `--replace-query-string`, URL transforms, `--max-reqs-per-sec`, basic auth and custom headers — [README](https://github.com/janreges/siteone-crawler/blob/main/README.md).
- Browser mode has documented limits: HTTP auth, custom headers and cookies are **not** passed to the browser, robots/domain rules apply only to the top document, and each page is fetched twice — [README, browser rendering](https://github.com/janreges/siteone-crawler/blob/main/README.md#-browser-rendering-optional).
- Defaults cap a crawl at 10,000 visited URLs and a 9,000-URL queue; the HTTP cache lasts 24 h by default — [README, advanced settings](https://github.com/janreges/siteone-crawler/blob/main/README.md#advanced-crawler-settings).
- The filename sanitiser replaces `\ : * ? " < > |` and control characters and shortens paths over 200 bytes. No handling of Windows reserved names (CON, COM1) appears in that function — [offline_url_converter.rs](https://github.com/janreges/siteone-crawler/blob/main/src/export/utils/offline_url_converter.rs).

**Wget / Wget2**
- Both convert links after the download finishes: downloaded targets become relative, others become absolute URLs — [Wget2 manual](https://gitlab.com/gnuwget/wget2/-/blob/master/docs/wget2.md).
- The Wget manual warns that link conversion does not combine well with timestamping, so originals must be kept with `--backup-converted` — [wget.texi](https://gitlab.com/gnuwget/wget/-/blob/master/doc/wget.texi).
- Wget2 2.3.0 only now converts links in CSS files with `--convert-links` — [Wget2 NEWS](https://gitlab.com/gnuwget/wget2/-/blob/master/NEWS).

**website-scraper**
- It is a library with hooks for requests, filenames, references and storage. It does not run JavaScript without the Puppeteer plugin — [README](https://github.com/website-scraper/node-website-scraper/blob/master/README.md).
- Default settings do not limit concurrency (`Infinity`) and **disable TLS certificate verification** (`rejectUnauthorized: false`) — [defaults.js](https://github.com/website-scraper/node-website-scraper/blob/master/lib/config/defaults.js).

**WebScoop**
- Claims resume, ETag/Last-Modified updates, regex and MIME filters, speed limits, browser login, proxy support and cron schedules that fire only while the app is open — [README](https://github.com/MIDILLI-Tech/WebScoop/blob/main/README.md).

### Inferences
- SiteSucker's always/never/newer rule would have to be built. HTTrack's cache modes, `--update` and `--do-not-recatch` come closest.
- Embedded video (YouTube, Vimeo) is best left to `yt-dlp` as an optional step. Browsertrix is adding exactly that ([commit of 2026-12-19](https://github.com/webrecorder/browsertrix-crawler/commits/main)).
- website-downloader's own comparison table is unreliable: it says HTTrack lacks WARC and Wget lacks Windows-safe names. Both are contradicted by those tools' docs.

### Gaps
- No mirror was run, so fidelity on real sites is unmeasured. A bake-off on 5-10 sites is the most valuable next step.
- "?" cells were not checked in source. An "N" for JavaScript in goscrape is inferred from its options list.

## Do any have a text project file, scheduling, services or ordered routines?

### Takeaway
No CLI candidate combines a structured project file, scheduling, service installation and ordered routines. That layer is the new app's real differentiator and must be built whichever engine is chosen.

### Cited Findings
- HTTrack reads a plain-text `.httrackrc` from the output folder, current folder, home folder or `/etc/httrack.conf`; the lines are command-line options — [fcguide.html](https://github.com/xroche/httrack/blob/master/html/fcguide.html).
- SiteOne reads a text file of CLI options (`--config-file`, one per line, `#` comments), auto-discovered only at `~/.siteone-crawler.conf` or `/etc/siteone-crawler.conf` — [README](https://github.com/janreges/siteone-crawler/blob/main/README.md#basic-settings).
- Wget uses `.wgetrc` and `--config`; its manual suggests crontab for a weekly mirror — [wget.texi](https://gitlab.com/gnuwget/wget/-/blob/master/doc/wget.texi).
- Browsertrix Crawler takes a YAML config with per-seed scope, depth and auth, overridable from the command line — [yaml-config.md](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/yaml-config.md).
- WebScoop has cron schedules but keeps projects and settings in SQLite, not text — [README](https://github.com/MIDILLI-Tech/WebScoop/blob/main/README.md).
- Sitestow (Windows GUI) offers daily, weekly or monthly updates and start-with-Windows — [README](https://github.com/EdwardSerfontein/sitestow/blob/main/README.md).
- HTTrack's `-V` runs a command per saved file — [scripting.html](https://github.com/xroche/httrack/blob/master/html/scripting.html).

### Inferences
- Browsertrix's YAML is the best model for a version-controlled project file.
- HTTrack's `-V` is a per-file hook, not a routine step between sites.

### Gaps
- No search was made for third-party schedulers wrapping these tools.

## How are they distributed, and do they fit Docker and GitHub Actions?

### Takeaway
SiteOne has the easiest distribution. HTTrack now covers Windows and Linux well, but its official macOS download is Apple Silicon only. No official GitHub Action was found for either.

### Cited Findings
- SiteOne v2.5.1 ships binaries for Windows, macOS and Linux (x64 and arm64, plus static musl), and deb, rpm and apk packages — [release v2.5.1](https://github.com/janreges/siteone-crawler/releases/tag/v2.5.1). It is also published as a crate — [crates.io](https://crates.io/crates/siteone-crawler).
- SiteOne documents GitHub Actions and GitLab CI use (exit codes, annotations, JUnit) — [README](https://github.com/janreges/siteone-crawler/blob/main/README.md#-cicd-integration). No Dockerfile exists in its source tree — [repo](https://github.com/janreges/siteone-crawler).
- HTTrack 3.52.0 has signed Windows installers and no-install zips (x64, x86, arm64), a notarised macOS 15+ arm64 image, a source tarball, and apt, dnf and Homebrew packages — [download page](https://www.httrack.com/page/2/en/index.html).
- An unofficial, auto-updated HTTrack image exists for amd64 and arm64 — [randomcontainers/httrack](https://github.com/randomcontainers/httrack).
- Wget2 2.3.0 has source tarballs only; a missing Windows binary is an open issue (#398) — [issue 398](https://github.com/rockdaboot/wget2/issues/398).
- goscrape ships Windows, macOS and Linux binaries and has a Dockerfile — [release v0.3.0](https://github.com/cornelk/goscrape/releases/tag/v0.3.0).
- suckit's README says it does not work on Windows — [README](https://github.com/Skallwar/suckit/blob/master/README.md).
- WebScoop's CLI runs without Electron but needs Node 26+ and a source checkout (`npm run cli`) — [README](https://github.com/MIDILLI-Tech/WebScoop/blob/main/README.md#cli-usage).

### Inferences
- An official Docker image and a GitHub Action would be easy, visible wins for the new app.

### Gaps
- The GitHub Marketplace was not searched.

## Code quality signals and known weaknesses

### Takeaway
HTTrack has the deepest tests and hardening but an old C codebase. SiteOne has tidy Rust modules, but mirroring is one feature inside a large SEO/AI audit tool. The small Go and Python projects are easy to read but thin.

### Cited Findings
- **HTTrack:** about 1,070 files under `tests/`, 73 under `fuzz/` and 29 CI workflows; core files run to 270 KB each — [repo](https://github.com/xroche/httrack). 589 issues were closed in 2026 — [closed issues](https://github.com/xroche/httrack/issues?q=is%3Aissue+is%3Aclosed+closed%3A%3E2026-01-01). OSS-Fuzz found several of the security bugs fixed in 3.52 — [history.txt](https://github.com/xroche/httrack/blob/master/history.txt).
- **SiteOne:** has a `lib.rs` exposing its modules, a 352 KB integration test file, and separate content processors for Astro, Next.js and Svelte — [source tree](https://github.com/janreges/siteone-crawler/tree/main/src). Offline export is a step that takes the finished crawl status, not a write-as-you-go path — [offline_website_exporter.rs](https://github.com/janreges/siteone-crawler/blob/main/src/export/offline_website_exporter.rs).
- **SiteOne open issues:** images with query strings not downloaded offline ([#115](https://github.com/janreges/siteone-crawler/issues/115)); configurable folder and file naming, open since 2024 ([#32](https://github.com/janreges/siteone-crawler/issues/32)); log truncated on a ~100k-link CI crawl ([#104](https://github.com/janreges/siteone-crawler/issues/104)).
- **SiteOne GUI** is a separate repo whose last release was 2024-08-24 — [siteone-crawler-gui](https://github.com/janreges/siteone-crawler-gui).
- **website-scraper:** 61 functional and 15 unit test files — [repo](https://github.com/website-scraper/node-website-scraper). All resources are held in memory, open since 2020 ([#386](https://github.com/website-scraper/node-website-scraper/issues/386)); a streaming fix is unmerged ([#643](https://github.com/website-scraper/node-website-scraper/pull/643)).
- **goscrape:** small, tested packages — [repo](https://github.com/cornelk/goscrape). Open issues: out of memory on big sites ([#38](https://github.com/cornelk/goscrape/issues/38)), no concurrent downloads ([#2](https://github.com/cornelk/goscrape/issues/2)), `style` attributes not parsed ([#48](https://github.com/cornelk/goscrape/issues/48)).
- **Wget2 open issues:** regressions in 2.3.0 with unencoded spaces ([#421](https://github.com/rockdaboot/wget2/issues/421)), domain limits failing with host spanning ([#428](https://github.com/rockdaboot/wget2/issues/428)), non-ASCII filenames on Windows ([#388](https://github.com/rockdaboot/wget2/issues/388)).
- **goclone / shurco goClone:** neither usage text lists depth, include/exclude or resume options — [goclone](https://github.com/goclone-dev/goclone), [shurco/goClone](https://github.com/shurco/goClone).

### Inferences
- HTTrack's low open-issue count reflects heavy 2026 triage, not low usage.
- SiteOne's crawl-then-export design makes true resume and per-file replacement rules a real change to the engine, not a new flag.

### Gaps
- Test coverage percentages were not collected.

## Ranked shortlist

### Takeaway
Recommended: build a new CLI that owns project files, schedules, services and routines, with a replaceable crawl engine underneath. Start from SiteOne (MIT, Rust) if one self-contained binary with JavaScript matters most. Use HTTrack as a subprocess if mirroring depth matters most.

### Cited Findings
- The evidence for each placement is cited in the sections above.

### Inferences

**Best to fork**
1. **SiteOne Crawler** — MIT, single binary on all three systems, JavaScript rendering, relative-link export, text config, usable as a crate. Costs: one maintainer, a large SEO/AI surface to strip or ignore, no true resume or replacement rules, browser mode ignores logins.
2. **goscrape** — MIT, small Go base, good if the team prefers Go and expects to write most of the engine. Costs: no concurrency, no JavaScript, memory problems.
3. **website-downloader** (Python) or **WebScoop** (TypeScript) — closest modern feature sets, but tiny, young, one-person projects. WebScoop's repo is two months old.

**Best as an engine or library**
1. **HTTrack as a subprocess** — widest mirroring behaviour, real update/resume, JSON manifest, events and control file, all three systems. Costs: no JavaScript, GPL duties when bundling, turn `--check-cert` on explicitly.
2. **SiteOne as a crate or subprocess** — for JavaScript sites; NDJSON events and exit codes suit automation.
3. **website-scraper + Puppeteer plugin** — best plugin design for a Node app. Costs: memory use, no robots.txt, no incremental update, TLS checks off by default.

**Best only as a behavioural reference**
- HTTrack's option guide and filters: the most complete list of edge cases.
- Browsertrix's YAML: project-file design.
- WebScoop and Sitestow: feature packaging for schedules, change reports and login.
- Cyotek WebCopy: user-visible behaviour only; its licence rules out reuse.
- Wget manual: link-conversion and filename rules.

**Avoid as a base:** suckit (no Windows, last release 2022), pywebcopy (no commits since May 2025), goclone (missing basic filters), wpull (unmaintained), Crystal (non-commercial licence), voila-voila-dev/sitesucker (no licence).

### Gaps
- The choice between SiteOne and HTTrack should be confirmed with a test on the user's real target sites.
- Whether the user wants a permissive or GPL licence for the new app is unknown and affects the HTTrack option.
