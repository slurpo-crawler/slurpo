# Archiving platforms and crawler libraries as a base for a SiteSucker-like app

State as of 2026-12-24. Versions, dates, licences, stars and commit counts come from the GitHub API on that date; "12-mo commits" means commits on the default branch since 2025-12-24. Nothing was installed or run: everything below is from docs, READMEs, API metadata or source reading.

## (a1) Which platforms are alive, under what licence, and do they run natively on Windows?

### Takeaway
Most platforms are active in December 2026, but none of the ones checked is a small native cross-platform binary that writes a browsable mirrored folder. The strongest crawlers (Browsertrix family) are AGPL-3.0 and Docker- or Kubernetes-bound.

### Cited Findings

| Project | Licence | Main language | Latest release | 12-mo commits | Docker | Native Windows |
|---|---|---|---|---|---|---|
| [ArchiveBox](https://github.com/ArchiveBox/ArchiveBox) | MIT | Python | v0.9.77, 2026-10-27 | 8,863 | Yes | No: the `.exe` uses WSL 2, or "Unkernel" otherwise ([source](https://windows.archivebox.io/)) |
| [Browsertrix](https://github.com/webrecorder/browsertrix) | AGPL-3.0 | TypeScript (GitHub's label) | v1.27.3, 2026-12-17 | 441 | Kubernetes + Helm 3 required ([source](https://github.com/webrecorder/browsertrix/blob/main/frontend/docs/docs/deploy/index.md)) | No |
| [Browsertrix Crawler](https://github.com/webrecorder/browsertrix-crawler) | AGPL-3.0 | TypeScript | v1.15.6, 2026-12-11 (1.16.0-beta.0 on 12-19) | 207 | Yes; "designed to run ... in a single Docker container" | Only through Docker |
| [Heritrix 3](https://github.com/internetarchive/heritrix3) | Apache-2.0 (per README; some files differ) | Java 17+ | 3.20.0, 2026-12-15 | 418 | Yes (iipc/heritrix) | "Primarily used on Linux ... not regularly tested or supported" elsewhere ([source](https://github.com/internetarchive/heritrix3/blob/master/docs/getting-started.rst)) |
| [changedetection.io](https://github.com/dgtlmoon/changedetection.io) | Apache-2.0 | Python | 0.71.5, 2026-12-22 | 1,000 | Yes | Has a Windows install wiki page (not read) |
| [Crawlab](https://github.com/crawlab-team/crawlab) | BSD-3-Clause | Go | v0.6.4, 2026-12-07 | 5 | Yes; needs MongoDB and SeaweedFS | v0.6.4 patch is Linux AMD64 only ([source](https://github.com/crawlab-team/crawlab/releases/tag/v0.6.4)) |
| [scrapyd](https://github.com/scrapy/scrapyd) | BSD-3-Clause | Python | tag 1.6.0 (GitHub Releases page stops at 1.4.1, 2023-02) | 23 | Not checked | Reads `c:\scrapyd\scrapyd.conf` ([source](https://scrapyd.readthedocs.io/en/latest/config.html)); support level not checked |
| [Zimit](https://github.com/openzim/zimit) | GPL-3.0 | Python | v3.2.0, 2026-11-24 | 111 | Yes; "intended to be run in Docker" | Only through Docker |
| [Zeno](https://github.com/internetarchive/Zeno) (Internet Archive) | AGPL-3.0 | Go | v2.0.29, 2026-12-04 | 81 | Not checked | Publishes a Windows amd64 binary, but "mainly focused on linux/amd64" |
| [grab-site](https://github.com/ArchiveTeam/grab-site) | MIT-style text ([LICENSE](https://github.com/ArchiveTeam/grab-site/blob/master/LICENSE)) | Python 3.12-3.14 | tag 3.0.0 | 55 | Yes | "Native Windows (outside WSL) is not supported" |
| [doc-scraper](https://github.com/Sriram-PR/doc-scraper) | Apache-2.0 | Go | v2.30.0, 2026-12-09 | not measured | Yes (ghcr) | Yes: Windows, macOS and Linux binaries, amd64 and arm64 |

- Crawlab looks close to dormant: v0.6.3 dates from 2023-07-26, and v0.6.4 is a credential-exposure security patch on that old line — [release notes](https://github.com/crawlab-team/crawlab/releases/tag/v0.6.4), [releases](https://github.com/crawlab-team/crawlab/releases)
- doc-scraper is small and young: about 112 stars, repo created 2025-04-27, and one author holds 611 commits against 3 for the next human contributor — [repo](https://github.com/Sriram-PR/doc-scraper)

### Inferences
- AGPL-3.0 (Browsertrix, Browsertrix Crawler, Zeno) and GPL-3.0 (Zimit) matter if the new app copies or links their code and is distributed. Calling the crawler as a separate Docker process is commonly treated as lower risk, but that is a licensing question for the user, not something these notes settle.

### Gaps
- What "Unkernel" (ArchiveBox's non-WSL Windows path) is was not established.
- Apache Nutch (Apache-2.0, [repo](https://github.com/apache/nutch), pushed 2026-12-23) was seen but not researched.

## (a2) What do their config files look like, and which are worth borrowing?

### Takeaway
Browsertrix Crawler's YAML is the best scope model to copy: named scope types, include/exclude regex lists, global defaults and per-seed overrides. doc-scraper's YAML is the best project-file model: global defaults plus a `sites:` map.

### Cited Findings

**Browsertrix Crawler (YAML)**
- Passed with `--config file.yaml` or `--config stdin`; a CLI flag overrides the same key in YAML — [YAML config](https://crawler.docs.browsertrix.com/user-guide/yaml-config/)
- `seeds` is a list of plain URLs or objects with their own `url`, `depth`, `scopeType` and `auth` — [YAML config](https://crawler.docs.browsertrix.com/user-guide/yaml-config/)
- `scopeType` values: `page`, `page-spa`, `prefix` (default), `host`, `domain`, `any`, `custom` — [Crawl scope](https://crawler.docs.browsertrix.com/user-guide/crawl-scope/)
- `include` and `exclude` are regex lists; exclude always wins; `extraHops` allows N hops beyond scope; per-seed values override global ones — [Crawl scope](https://crawler.docs.browsertrix.com/user-guide/crawl-scope/)
- `blockRules` filter page resources (not pages) by URL regex, frame URL and frame text, with `block` or `allowOnly` types — [Crawl scope](https://crawler.docs.browsertrix.com/user-guide/crawl-scope/)
- Limits: `pageLimit`, `depth`, `sizeLimit`, `timeLimit`, `diskUtilization`, `maxPageRetries`, `failOnFailedLimit`. Behaviours: `autoplay`, `autofetch`, `autoscroll`, `siteSpecific`, plus custom behaviour files — [CLI options](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/cli-options.md)
- Robots checking is opt-in (`--useRobots`, default false) — [CLI options](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/cli-options.md)
- Distinct exit codes per outcome (0 success, 4 invalid config, 14 size limit, 15 time limit, 18 rate-limited, and so on) — [Exit codes](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/exit-codes.md)

**doc-scraper (YAML)**
- One `config.yaml` holds global defaults (`default_delay_per_host`, `num_workers`, `max_requests_per_host`, `max_retries`, timeouts, size caps, `output_base_dir`, `state_dir`, `enable_incremental`) and a `sites:` map keyed by name. Each site has `start_urls`, `allowed_domain`, `allowed_path_prefix`, `disallowed_path_patterns`, `max_depth`, `delay_per_host` and image-domain rules — [config.yaml](https://github.com/Sriram-PR/doc-scraper/blob/main/config.yaml)

**Others**
- ArchiveBox: INI-style `ArchiveBox.conf`, environment variables or `archivebox config --set`. Precedence runs defaults < file < env < Machine < Persona < Crawl < Snapshot. Scope settings are single regexes (`URL_ALLOWLIST`, `URL_DENYLIST`; deny wins) plus `CRAWL_MAX_URLS`, `CRAWL_MAX_SIZE`, `CRAWL_TIMEOUT` and `--depth` — [Configuration wiki](https://github.com/ArchiveBox/ArchiveBox/wiki/Configuration)
- Heritrix: a per-job Spring XML file (`crawler-beans.cxml`) or a Groovy equivalent; scope is an ordered list of DecideRules returning ACCEPT or REJECT — [Configuring jobs](https://github.com/internetarchive/heritrix3/blob/master/docs/configuring-jobs.rst)
- scrapyd: INI, covering the server only and not crawl rules — [scrapyd config](https://scrapyd.readthedocs.io/en/latest/config.html)
- Zimit: CLI parameters, accepting any Browsertrix Crawler or warc2zim option — [README](https://github.com/openzim/zimit)
- grab-site: named, reusable ignore sets (`--igsets=`), editable in files while a crawl is running — [README](https://github.com/ArchiveTeam/grab-site)

### Inferences
- Ideas worth borrowing: Browsertrix scope types and separate page rules versus resource rules; doc-scraper's defaults-plus-`sites:` layout; grab-site's named ignore sets; "CLI flag overrides file"; meaningful exit codes for CI.
- Heritrix's ordered rules are the most expressive, but Spring XML is a poor fit for "human-editable".

### Gaps
- Crawlab's crawl config format was not verified (its docs URL returned 404). Its README describes tasks as shell commands, with state held in MongoDB.
- changedetection.io's on-disk watch format was not verified.

## (a3) Do they have scheduling, routines, hooks or run-as-service?

### Takeaway
Several have cron-style scheduling, but only while their own server is running. In the docs read, none offers user-defined ordered routines ("mirror A, run a command, mirror B") or installs itself as an OS service. That part of the app would be new work whichever base is chosen.

### Cited Findings
- ArchiveBox: `archivebox schedule --every=daily|<cron>` stores schedules in its database. It no longer uses host cron. Schedules fire only while `archivebox server` or `archivebox schedule --foreground` is running — [Scheduled Archiving](https://github.com/ArchiveBox/ArchiveBox/wiki/Scheduled-Archiving)
- ArchiveBox plugins are hook scripts named by event and number (`on_CrawlSetup__...`, `on_Snapshot__35_wget...`) that emit JSONL. They are capture extractors rather than user pre/post commands — [abx-plugins README](https://github.com/ArchiveBox/abx-plugins)
- Browsertrix: daily, weekly, monthly or custom cron in UTC; a run is skipped if the previous one is still going. The workflow settings page describes no commands or ordering between workflows — [Workflow setup](https://docs.browsertrix.com/user-guide/workflow-setup/)
- Browsertrix sends webhooks for events such as `crawlStarted` and `crawlFinished` — [models.py](https://github.com/webrecorder/browsertrix/blob/main/backend/btrixcloud/models.py)
- Browsertrix Crawler has no scheduling or command-hook option in its CLI list; it runs one crawl and exits — [CLI options](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/cli-options.md)
- changedetection.io: re-check schedules by weekday, time and timezone, notifications through many services, and "Browser Steps" before a check — [README](https://github.com/dgtlmoon/changedetection.io)
- Crawlab: cron jobs through its web UI; a task is a shell command run on a worker — [README](https://github.com/crawlab-team/crawlab)
- scrapyd: `schedule.json` queues a job immediately; the config docs describe no timed scheduling — [scrapyd config](https://scrapyd.readthedocs.io/en/latest/config.html)
- Heritrix: checkpoints, resume and an "action directory" that is polled for files, but no scheduler in the operating guide — [Operating Heritrix](https://heritrix.readthedocs.io/en/latest/operating.html)
- doc-scraper: `watch -interval 24h` re-crawls at a fixed interval. The CLI page mentions no cron expressions, service install or hooks — [CLI reference](https://sriram-pr.github.io/doc-scraper/reference/cli/)

### Inferences
- "Skip if still running" (Browsertrix) and "same command runs once or as a daemon" (ArchiveBox `--foreground`) are good scheduler behaviours to copy.

### Gaps
- Crawlab workflow or dependency support (including any paid edition) could not be verified.
- Absence claims here mean "not in the docs or option lists read", not proof of absence.

## (a4) What do they output, and can it become a SiteSucker-style folder?

### Takeaway
Archival crawlers write WARC/WACZ, which needs a replay viewer. One open-source tool, `iipc/warc2html`, converts WARC to a browsable static folder with rewritten links, so "Browsertrix Crawler + warc2html" is a real prototype route, with limits.

### Cited Findings
- Browsertrix Crawler writes a collection directory of gzipped WARC files, CDXJ indexes, `pages.jsonl` and logs, with optional WACZ. Saved crawl state is YAML and can restart an interrupted crawl — [Outputs](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/outputs.md)
- `warc2html` "converts WARC files to static html while rewriting links to relative paths suitable for browsing offline". Limits: links in JavaScript are not rewritten, it assumes one snapshot per URL, and resource records are not handled. It also documents file renaming: `?` removal, extensions from Content-Type, `index.html`, `~1` suffixes for collisions — [README](https://github.com/iipc/warc2html)
- `warc2html` is Apache-2.0, Java 17+, about 61 stars, last release v0.1.0 (2021-11-08), last commit 2025-09-18 — [repo](https://github.com/iipc/warc2html)
- `warcat extract` unpacks WARC files to a folder but does not rewrite links — [warcat docs](https://docs.rs/crate/warcat/0.3.0/source/doc/cli_reference.md) (from search results, page not opened)
- Zimit runs Browsertrix Crawler, then warc2zim, and produces one ZIM file — [Zimit README](https://github.com/openzim/zimit). warc2zim rewrites HTML, CSS and JS for offline use — [warc2zim README](https://github.com/openzim/warc2zim)
- ArchiveBox stores each page as its own snapshot folder (`.../example.com/SNAPSHOT_UUID/`) holding several formats, including a wget clone — [README](https://github.com/ArchiveBox/ArchiveBox)
- Heritrix contains a `MirrorWriterProcessor` that writes one file per URI in a directory tree matching URI paths. It handles long names, forbidden characters (with a recommended Windows character map) and case-insensitive file systems — [source](https://github.com/internetarchive/heritrix3/blob/master/modules/src/main/java/org/archive/modules/writer/MirrorWriterProcessor.java)
- Zeno and grab-site write WARC — [Zeno](https://github.com/internetarchive/Zeno), [grab-site](https://github.com/ArchiveTeam/grab-site)
- doc-scraper writes Markdown and JSONL, not mirrored HTML — [README](https://github.com/Sriram-PR/doc-scraper)

### Inferences
- ArchiveBox's per-page snapshot folders are not one site mirror: links between pages would not form a single browsable tree without extra work.
- A keyword search of Heritrix's mirror writer found no link-rewriting code, so its output is probably not directly browsable. Its file-naming rules are still a useful checklist.
- `warc2html`'s naming and collision rules are the best small, permissively licensed reference found for the mirroring step.

### Gaps
- Output quality of Browsertrix Crawler + warc2html on real sites was not tested.
- changedetection.io stores page-change history rather than site copies (from its README's description); its storage was not examined.

## (b1) Which crawler libraries are healthy, and what do they provide out of the box?

### Takeaway
Crawlee (Node) and Scrapy (Python) are the most complete and best-maintained crawl engines. Rust's `spider` has the longest built-in feature list of the compiled options but depends on one maintainer. Go has healthy parts, but its general crawler library, Colly, moves slowly.

### Cited Findings

**Health**

| Library | Licence | Latest release | 12-mo commits | Notes |
|---|---|---|---|---|
| [Crawlee JS](https://github.com/apify/crawlee) | Apache-2.0 | v4.0.2, 2026-12-18 (v3.18.4 same day) | 899 | v4 is a new major; v3 still gets releases |
| [Crawlee Python](https://github.com/apify/crawlee-python) | Apache-2.0 | v1.11.9, 2026-12-22 | 872 | Python 3.10+ |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | v1.66.1, 2026-12-18 | 2,991 | Browser driver, not a crawler |
| [Scrapy](https://github.com/scrapy/scrapy) | BSD-3-Clause | 2.20.0, 2026-11-06 | 830 | Python 3.11+ |
| [Katana](https://github.com/projectdiscovery/katana) | MIT | v1.9.0, 2026-12-02 | 800 | Go; security-recon focus |
| [Colly](https://github.com/gocolly/colly) | Apache-2.0 | tag v2.3.0, 2025-12-04 (GitHub Releases page stops at v2.2.0, 2025-03) | 44 | Several recent commits only update sponsors |
| [chromedp](https://github.com/chromedp/chromedp) | MIT | v0.24.8, 2026-12-08 | 179 | Go browser driver |
| [rod](https://github.com/go-rod/rod) | MIT | v0.116.2, 2024-07-12 | 4 | Slow; Katana uses its own fork ([go.mod](https://github.com/projectdiscovery/katana/blob/main/go.mod)) |
| [playwright-go](https://github.com/mxschmitt/playwright-go) | MIT | v0.6401.0, 2026-11-05 | 54 | Ships a Node.js-based driver, about 50 MB |
| [spider](https://github.com/spider-rs/spider) | MIT | v2.54.10, 2026-12-13 | 888 | One author has 2,250 commits; the next has 60 |
| [lol-html](https://github.com/cloudflare/lol-html) | BSD-3-Clause | v3.0.3, 2026-10-28 | 96 | Cloudflare's streaming HTML rewriter |
| [reqwest](https://github.com/seanmonstar/reqwest) | MIT/Apache-2.0 | v0.13.5, 2026-09-08 | 76 | Rust HTTP client, rustls by default |
| [scraper](https://github.com/rust-scraper/scraper) | ISC | v0.29.0, 2026-10-21 | 40 | Rust HTML parsing with CSS selectors |

**Features**

| Need | Crawlee JS v4 | Scrapy | Colly | Katana | spider (Rust) |
|---|---|---|---|---|---|
| Queue persistence / resume | File-system storage by default when `persistStorage` is on | `JOBDIR`; clean shutdown and same version needed | In-memory by default; pluggable storage | `-resume` file | `disk` feature (SQLite); process-restart resume not verified |
| robots.txt | `respectRobotsTxtFile` | `ROBOTSTXT_OBEY` | On unless `IgnoreRobotsTxt` | Used to discover URLs; no "obey" flag listed | `respect_robots_txt` |
| Per-host limits | `sameDomainDelaySecs` (whole site) | Not checked on the pages read | `LimitRule` by domain glob or regex | `-host-rate-limit` | `delay`, auto-throttle |
| Retries | 3 by default | 2 by default | No automatic policy seen in the options read | `-retry` | `retry` |
| Proxies, cookies, auth | Proxies, sessions, cookies | Proxy and Basic auth middleware; cookies | Cookies, proxies | Proxy, headers, headless auto-login | Proxies, cookies, auth challenge |
| Conditional requests (ETag / Last-Modified) | No code-search match | Yes, with `RFC2616Policy` cache | None in the two source files read | Not checked in detail | Yes, `etag_cache` feature |
| JavaScript rendering | Playwright or Puppeteer crawlers | Separate plugin needed (not checked) | None listed | Built in, marked experimental | `chrome` and `smart` features |

Sources: Crawlee [options](https://crawlee.dev/js/api/basic-crawler/interface/BasicCrawlerOptions) and [v4 upgrade guide](https://crawlee.dev/js/docs/upgrading/upgrading-to-v4); Scrapy [jobs](https://docs.scrapy.org/en/latest/topics/jobs.html) and [middleware](https://docs.scrapy.org/en/latest/topics/downloader-middleware.html); Colly [colly.go](https://github.com/gocolly/colly/blob/master/colly.go), [http_backend.go](https://github.com/gocolly/colly/blob/master/http_backend.go) and [storage docs](https://go-colly.org/docs/best_practices/storage/); Katana [README](https://github.com/projectdiscovery/katana); spider [features](https://github.com/spider-rs/spider/blob/main/docs/features.md) and [configuration.rs](https://github.com/spider-rs/spider/blob/main/spider/src/configuration.rs).

- Crawlee v4 needs Node 22.15+ and is a native ES module package — [upgrade guide](https://crawlee.dev/js/docs/upgrading/upgrading-to-v4)
- Crawlee v4's default storage and HTTP client depend on native add-ons, `@crawlee/fs-storage-native` and `impit`. Both publish prebuilt packages for Windows, macOS and Linux (glibc and musl), x64 and arm64 — [fs-storage-native](https://registry.npmjs.org/@crawlee/fs-storage-native/latest), [impit](https://registry.npmjs.org/impit/latest)
- Crawlee Python's `ThrottlingRequestManager` handles 429 backoff and robots.txt crawl-delay, but only for domains listed up front — [Request throttling](https://github.com/apify/crawlee-python/blob/master/docs/03_concepts/19_request_throttling.mdx)
- Colly's storage interface covers visited request IDs and cookies only; the request queue is a separate package with its own in-memory default — [storage.go](https://github.com/gocolly/colly/blob/master/storage/storage.go), [queue.go](https://github.com/gocolly/colly/blob/master/queue/queue.go)
- Katana can be used as a Go library with an `OnResult` callback. Its stored responses are hash-named `.txt` files containing request and response, not a mirror — [README](https://github.com/projectdiscovery/katana), [responses.go](https://github.com/projectdiscovery/katana/blob/main/pkg/output/responses.go)
- spider also lists cron scheduling and WARC 1.1 output — [README](https://github.com/spider-rs/spider). Its CLI `download` command writes response bytes to a path built from the URL path; the code read passes neither host nor query string and rewrites no links — [main.rs](https://github.com/spider-rs/spider/blob/main/spider_cli/src/main.rs)
- spider's README steers users towards the paid Spider Cloud service — [README](https://github.com/spider-rs/spider)

### Inferences
- Colly does not remove much work for a mirroring tool. A mirror needs a durable record per URL (status, ETag, local path, discovery depth), which Colly's storage does not hold.
- Katana's goals (endpoint discovery, form filling, secrets) differ from mirroring. It is better as a reference for Go crawl scope and rate-limit options than as a base.

### Gaps
- Memory use, speed and correctness were not benchmarked. spider's "100,000 pages in 3.9 seconds" is its own loopback figure.
- "No code-search match" for Crawlee conditional requests is weak evidence; a custom header hook may be enough.

## (b2) What would still have to be written for folder mirroring?

### Takeaway
None of the libraries examined documents folder mirroring with rewritten links. The mirroring core has to be written in any language; the languages differ in how good the parsing and rewriting parts are.

### Cited Findings
- Rust: `lol-html` is a streaming HTML rewriter with a CSS-selector API, built to modify HTML with minimal buffering; its README example rewrites `a[href]` — [README](https://github.com/cloudflare/lol-html). For CSS, `lightningcss` (MPL-2.0, v1.33.0, 2026-07-20) is a "browser-grade" parser — [repo](https://github.com/parcel-bundler/lightningcss)
- Go: `golang.org/x/net/html` has a streaming tokenizer whose `Raw()` returns each token's unmodified bytes, while `Parse` + `Render` is "best effort" and may not reproduce the original markup — [docs](https://pkg.go.dev/golang.org/x/net/html). `goquery` (BSD-3-Clause, v1.14.0, 2026-11-15) adds selectors — [repo](https://github.com/PuerkitoBio/goquery)
- Go: `tdewolff/parse` (MIT, v2.25.0, 2026-11-16) has streaming HTML5 and CSS3 lexers, with a dedicated `URLToken` for CSS `url(` — [README](https://github.com/tdewolff/parse), [CSS README](https://github.com/tdewolff/parse/blob/master/css/README.md)
- lol-html has an unofficial Go binding, "not coming from Cloudflare" — [README](https://github.com/cloudflare/lol-html)
- Node: Crawlee's utilities already depend on `cheerio`, `sax` and `robots-parser` — [package.json](https://github.com/apify/crawlee/blob/master/packages/utils/package.json)

### Inferences
Work needed in every stack:
1. Rewriting links in HTML attributes, `srcset`, inline styles, `<base>`, meta refresh, CSS `url()` and `@import`, after final local paths are known (so usually a second pass).
2. File naming: query strings, missing extensions, reserved Windows names and characters, case-insensitive collisions, path length. `warc2html` and Heritrix's mirror writer are good references.
3. Incremental update rules: conditional requests, "replace if newer", handling of deleted pages, and atomic publishing so a failed run never damages the last good copy. doc-scraper advertises that last behaviour ("staged output that never clobbers the last good copy") — [README](https://github.com/Sriram-PR/doc-scraper).
4. Project file, routines, scheduler, service install and any GUI.
5. A saved form of JavaScript-rendered pages that still works offline.

In Go, a token-by-token rewrite using `Raw()` for untouched tokens should preserve original markup, giving much of what lol-html gives in Rust, but the app has to build it.

### Gaps
- No ready-made, maintained `srcset` parser was looked up in any language.

## (b3) How well does each ecosystem ship small cross-platform binaries and Docker images?

### Takeaway
Go is simplest: one machine can build all targets as long as no C code is used. Rust is close but needs linkers per target. Node can now ship single executables, with caveats around native add-ons. Python cannot cross-compile with PyInstaller.

### Cited Findings
- Go: set `GOOS` and `GOARCH`; cgo is disabled when cross-compiling unless a C cross-compiler is supplied — [Go wiki](https://go.dev/wiki/WindowsCrossCompiling)
- Go in practice: Katana ships Windows, macOS and Linux builds including arm64 — [release](https://github.com/projectdiscovery/katana/releases/tag/v1.9.0). doc-scraper ships six OS/arch builds and a container image, using pure-Go SQLite — [release](https://github.com/Sriram-PR/doc-scraper/releases/tag/v2.30.0), [README](https://github.com/Sriram-PR/doc-scraper)
- Go services: `kardianos/service` (Zlib, tag v1.3.0) installs a program as a service on Windows, Linux (systemd, Upstart, SysV) and macOS launchd — [README](https://github.com/kardianos/service). Options include per-user services and `RunAtLoad` — [service.go](https://github.com/kardianos/service/blob/master/service.go). Activity is low: 2 commits in 12 months, 139 open issues
- Go scheduling: `gocron` (MIT, v2.23.2, 2026-11-18) — [repo](https://github.com/go-co-op/gocron)
- Go YAML: the long-used `go-yaml/yaml` repo is archived — [repo](https://github.com/go-yaml/yaml). Its successor `yaml/go-yaml` is maintained by the YAML organisation, released stable v4.0.0 on 2026-11-04, and can work with comments — [repo](https://github.com/yaml/go-yaml)
- Rust: rustup supplies target standard libraries but not linkers — [rustup book](https://rust-lang.github.io/rustup/cross-compilation.html). `cargo-zigbuild` (MIT, v0.25.1, 2026-12-19) uses zig as the linker — [repo](https://github.com/rust-cross/cargo-zigbuild). `serde-yaml`, the common Rust YAML crate, is archived — [repo](https://github.com/dtolnay/serde-yaml)
- Node: single executable applications are "Active development" (Stability 1.1). macOS is arm64 only, Alpine is unsupported, and native add-ons must be unpacked to a temp file before loading — [Node docs](https://nodejs.org/api/single-executable-applications.html)
- Bun: `bun build --compile` cross-compiles to Windows, macOS and Linux (glibc and musl), x64 and arm64, and can embed `.node` files — [Bun docs](https://github.com/oven-sh/bun/blob/main/docs/compiler/executables.mdx)
- Deno: `deno compile --target` covers Windows, macOS and glibc Linux, x64 and arm64 — [Deno docs](https://docs.deno.com/runtime/reference/cli/compile/)
- Python: PyInstaller output is "specific to the active operating system and the active version of Python"; other systems need a build on that system — [PyInstaller docs](https://pyinstaller.org/en/stable/operating-mode.html)
- Browser rendering: Playwright's Docker images are Ubuntu-based and Alpine/musl is not supported — [Playwright Docker](https://playwright.dev/docs/docker). rod can find or download a browser itself — [rod README](https://github.com/go-rod/rod)

### Inferences
- JavaScript rendering breaks "small self-contained binary" in every language, because Chromium stays a separate, large download. Two Docker images (a slim one and one with a browser) would keep CI use light.
- A CI build matrix (GitHub Actions on three systems) largely removes the cross-compilation gap for Rust, Node and Python. Go's advantage is convenience, not a hard blocker for the others.

### Gaps
- Binary and image sizes were not measured.
- Whether Crawlee v4 with its native add-ons works inside a Bun, Deno or Node single executable was not tested or found documented.

## Conclusion: which stack suits this app, and the strongest case against it

### Takeaway
Recommendation (judgement, moderate confidence): build a new app in **Go** with its own small mirroring core, and borrow ideas rather than code from the platforms in part (a). The strongest argument against it is that Go gives the least ready-made crawl engine, and Crawlee on Node already supplies most of what would be rewritten, including browser rendering.

### Cited Findings
- Closest working precedent: doc-scraper is a Go, Apache-2.0 crawler with a multi-site YAML file, resume, per-host limits, incremental re-crawls, an interval watch mode, Docker, and Windows/macOS/Linux binaries. It uses goquery, BadgerDB, pure-Go SQLite and a YAML library — [README](https://github.com/Sriram-PR/doc-scraper), [config.yaml](https://github.com/Sriram-PR/doc-scraper/blob/main/config.yaml)
- Go has a single library for installing services on all three systems — [kardianos/service](https://github.com/kardianos/service)

### Inferences
**Suggested parts**
- `net/http`, `x/net/html` or `tdewolff/parse` for rewriting, and a SQLite crawl-state file per project.
- `chromedp` as optional rendering: it is more actively released than rod.
- `gocron` for the in-process scheduler, `kardianos/service` for service install, and `yaml/go-yaml` v4 for config.
- Skip Colly, or use it only for a quick prototype.

**Why not build on a platform from part (a)**
- None combines native Windows, a folder mirror, ordered routines and service install.
- The best crawler among them (Browsertrix Crawler) is AGPL-3.0, Docker-bound and WARC-first.

**Strongest argument against Go**
- The hard part is crawl quality on modern sites, not packaging. Crawlee v4 already has a persistent queue, retries, robots.txt, same-site delay, sessions, proxies, and HTTP and Playwright crawling in one framework, with a full-time vendor behind it. In Go all of that is assembled or written by hand. If most target sites need JavaScript rendering, Node/TypeScript + Crawlee is the better choice, and Docker or CI users would barely notice the packaging cost.

**Strongest argument for Rust instead**
- `lol-html` is the best rewriting tool found, and `spider` already has ETag re-crawls, retries, cron, WARC and "HTTP first, Chrome when needed". The counter-arguments are single-maintainer risk in `spider` and slower development.

**Cheaper test before committing**
- Browsertrix Crawler plus `warc2html`, driven by a small wrapper, would show how good a browser-based mirror can be, with no crawler code written.

**What would change the recommendation**
- Mostly JavaScript-heavy sites, or a team fluent in TypeScript: choose Crawlee.
- A team fluent in Rust: choose Rust with `lol-html`, treating `spider` as optional.
- If the parallel research on dedicated mirroring tools finds one that is a good engine to wrap, a thin config, scheduler and routine layer over it may beat writing a new core in any language.

### Gaps
- The user's language experience and the share of JavaScript-heavy target sites are unknown; both could flip the choice.
- GUI options (desktop or web interface) were outside this assignment and could also affect the language choice.
