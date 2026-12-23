# Build the app, borrow the crawler

**Build a new app that owns project files, routines, processing steps, schedules and run history, and start with [SiteOne Crawler](https://github.com/janreges/siteone-crawler) as its first crawl engine.** SiteOne is MIT-licensed Rust, ships binaries for Windows, macOS and Linux, renders JavaScript pages, and already exports a site with links rewritten for offline use. No existing open-source tool covers your whole must-have list. SiteOne and HTTrack each meet the first two items (multi-platform and CLI) and partly meet text configuration, but neither has scheduling, service mode or routines. SiteOne can take page screenshots and HTTrack can run a command per saved file, but neither can chain tools such as OCR and text-to-speech. That missing layer is new work whichever base you pick, so it should be the core of the app, with the crawler replaceable behind an interface. Screenshots, thumbnails, OCR and audio then become routine steps that call local tools, not features you build in. Write the app in Rust if your team can: SiteOne runs as a subprocess at first, and its link-rewriting code can be reused in your own engine later. You will eventually need that engine to match SiteSucker's ordered URL rules, real pause/resume and always/never/newer file replacement. Nothing was installed or run for this report, so try SiteOne and HTTrack on 5–10 of your real target sites before committing.

Versions and dates are as of 24 December 2026. The full SiteSucker feature list is in section 5, and what remains unverified is in section 6.

## 1. No tool covers more than about half the must-haves

| Must-have | SiteOne Crawler | HTTrack | What is missing |
|---|---|---|---|
| 1. Multi-platform | Yes: Windows, macOS, Linux, x64 and arm64 ([release](https://github.com/janreges/siteone-crawler/releases/tag/v2.5.1)) | Yes, but the official macOS build is Apple Silicon only ([downloads](https://www.httrack.com/page/2/en/index.html)) | Little |
| 2. CLI, Docker, GitHub Actions | CLI and documented CI use ([README](https://github.com/janreges/siteone-crawler/blob/main/README.md#-cicd-integration)); no Dockerfile in its repo | CLI; only an [unofficial image](https://github.com/randomcontainers/httrack) was found | Official image and Action |
| 3. Editable, versionable config | Partly: a text file with one CLI option per line ([README](https://github.com/janreges/siteone-crawler/blob/main/README.md#basic-settings)) | Partly: `.httrackrc`, also CLI options ([guide](https://github.com/xroche/httrack/blob/master/html/fcguide.html)) | A structured project file |
| 4. Schedule, startup, login, service | No | No | All of it |
| 5. Ordered routines | No | No | All of it |
| 6. Processing with external tools | Partly: built-in [screenshots](https://github.com/janreges/siteone-crawler/blob/v2.5.1/README.md); no hook for other tools documented | Partly: `-V` runs a shell command per saved file ([scripting guide](https://github.com/xroche/httrack/blob/master/html/scripting.html)) | Tool definitions, chaining, change tracking, safety |

SiteSucker does not have most of this either. Its manual describes no command line, login start or service mode, and its answer to scheduling is an Automator Calendar Alarm ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)). It does have a narrow form of item 6: a script that runs before or after each HTML file is analysed ([Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html)). It covers HTML only, not images or audio.

**The strongest argument against this recommendation:** SiteOne is mainly an SEO and site-audit tool in which mirroring is one feature, and it depends on one person. About 766 of the roughly 770 commits by its listed top contributors are theirs ([contributors](https://github.com/janreges/siteone-crawler/graphs/contributors)). Since you will need your own engine anyway, the SiteOne stage could turn out to be throwaway work. I still prefer it, because it gives you a working app while you build the part nobody else has, and the MIT licence means its code stays usable if the project stops.

**The processing requirement supports starting with SiteOne.** Its published release already captures a screenshot of every rendered page ([2.5.1 README](https://github.com/janreges/siteone-crawler/blob/v2.5.1/README.md)), while HTTrack cannot render pages at all. SiteOne's weakness here is that it gives you no list of saved files, so your app must build one itself. HTTrack does write such a list, with each file's URL, type and hashes ([format](https://github.com/xroche/httrack/blob/master/html/output.html)).

**Rust or Go.** Go would be my choice if SiteOne did not exist:

- It is the easiest to [cross-compile](https://go.dev/wiki/WindowsCrossCompiling).
- [kardianos/service](https://github.com/kardianos/service) installs services on all three systems, and [gocron](https://github.com/go-co-op/gocron) covers in-process schedules.
- [go-yaml v4](https://github.com/yaml/go-yaml) can edit YAML while keeping comments.

Rust wins only because SiteOne's code can be reused directly. If your team knows Go and not Rust, a Go app that calls SiteOne as a subprocess is a reasonable alternative. If most of your target sites are JavaScript-heavy, consider Node with [Crawlee](https://github.com/apify/crawlee), which already has a persistent queue, retries, robots.txt support and Playwright crawling.

## 2. Two engines are worth using; most others are references or traps

SiteOne and HTTrack are the two strongest active, cross-platform command-line mirrors, and they are strong in opposite places. SiteOne runs JavaScript but is weak at updating. HTTrack updates well but [cannot run JavaScript](https://github.com/xroche/httrack/blob/master/html/cmdguide.html).

### Comparison of the serious candidates

Entries come from project docs or source code, not from tests. "?" means not checked. None of them offers ordered routines.

| Project | Licence, language | Latest release | Platforms | JavaScript | Regex rules | Resume / update | Text config | Scheduling |
|---|---|---|---|---|---|---|---|---|
| [SiteOne Crawler](https://github.com/janreges/siteone-crawler) | MIT, Rust | [2.5.1](https://github.com/janreges/siteone-crawler/releases/tag/v2.5.1), Jun 2026 (tags 2.6.0 and 2.6.1 have no release) | Windows, macOS, Linux | Yes, drives Chrome | Yes, PCRE-style | HTTP cache only | One option per line | No |
| [HTTrack](https://github.com/xroche/httrack) | GPL-3.0-or-later, C | [3.52.0](https://github.com/xroche/httrack/releases), Nov 2026 | Windows, macOS (arm64), Linux | No | No, wildcards | Yes, both | `.httrackrc` | No |
| [Wget2](https://github.com/rockdaboot/wget2) | GPL-3.0+ (library LGPL-3.0+), C | 2.3.0, Sep 2026 | Source only; [no Windows binary](https://github.com/rockdaboot/wget2/issues/398) | None found | Yes | Yes | ? (GNU Wget has `.wgetrc`) | No |
| [website-scraper](https://github.com/website-scraper/node-website-scraper) | MIT, Node | 6.1.1, Dec 2026 | Wherever Node 22.12+ runs | Via [plugin](https://github.com/website-scraper/website-scraper-puppeteer) | JS function | No | Code | No |
| [goscrape](https://github.com/cornelk/goscrape) | MIT, Go | 0.3.0, Jan 2025 | Windows, macOS, Linux | No | Yes | Skips existing assets | ? | No |
| [website-downloader](https://github.com/PKHarsimran/website-downloader) | MIT, Python | 2.7.0, Oct 2026 | Python | Yes, Playwright | Exclude option only | Yes, ETag | ? | No |
| [WebScoop](https://github.com/MIDILLI-Tech/WebScoop) | MIT, TypeScript/Electron | 0.95.0, Dec 2026 | Desktop app; [CLI](https://github.com/MIDILLI-Tech/WebScoop/blob/master/README.md#cli-usage) needs Node 26+ and a source checkout | Yes, Puppeteer | Yes | Yes | No, SQLite | Cron, only while the app is open |
| [Browsertrix Crawler](https://github.com/webrecorder/browsertrix-crawler) | AGPL-3.0, TypeScript | 1.15.6, Dec 2026 | Docker only | Yes, full browser | Yes | Restarts from saved state | [YAML](https://crawler.docs.browsertrix.com/user-guide/yaml-config/) | No |
| [Crawlee](https://github.com/apify/crawlee) (library) | Apache-2.0, Node | 4.0.2, Dec 2026 | Wherever Node 22.15+ runs | Yes, Playwright | In your code | Persistent queue | Code | No |

### What to use each one for

- **SiteOne: first engine.** Its converter, [offline_url_converter.rs](https://github.com/janreges/siteone-crawler/blob/main/src/export/utils/offline_url_converter.rs), is about 57 KB. Its only external crates are `regex` and `once_cell`. It also needs SiteOne's own `parsed_url`, `utils` and `target_domain_relation` modules, and `utils` pulls in one type from `types`. That makes it practical to lift out.
- **HTTrack: optional second engine and behavioural reference.** It has real update and continue modes, a file manifest, an event log and a JSON command file ([output guide](https://github.com/xroche/httrack/blob/master/html/output.html)). Run it only as a separate process.
- **Browsertrix Crawler: config reference.** Its [scope model](https://crawler.docs.browsertrix.com/user-guide/crawl-scope/) (named scope types, include/exclude lists, per-site overrides) is the best one to copy. Its output is an [archive format](https://github.com/webrecorder/browsertrix-crawler/blob/main/docs/docs/user-guide/outputs.md), not a browsable folder.
- **[ArchiveBox's plugin suite](https://github.com/ArchiveBox/abx-plugins): processing reference.** It is MIT, so you can reuse code as well as ideas (section 3).
- **[resticprofile](https://github.com/creativeprojects/resticprofile) and [Dagu](https://github.com/dagucloud/dagu): scheduling and routine references** (section 3).
- **[warc2html](https://github.com/iipc/warc2html) and [Heritrix's mirror writer](https://github.com/internetarchive/heritrix3/blob/master/modules/src/main/java/org/archive/modules/writer/MirrorWriterProcessor.java): file-naming references** for collisions, forbidden characters and long names.
- **[doc-scraper](https://github.com/Sriram-PR/doc-scraper) (Go, Apache-2.0): project-file layout reference**, with global defaults plus a `sites:` map. It outputs Markdown, not a mirror.

### SiteOne traps to handle in the adapter

These come from SiteOne's [README](https://github.com/janreges/siteone-crawler/blob/main/README.md) and its source on the main branch.

- **"Include" works the other way round.** In SiteSucker, Include *widens* the crawl beyond the host. In SiteOne, any `--include-regex` *narrows* it to matching URLs, and ignore rules always win ([crawler.rs](https://github.com/janreges/siteone-crawler/blob/main/src/engine/crawler.rs)). Extra hosts are separate options.
- **Browser mode ignores logins.** HTTP auth, custom headers and cookies are not passed to the browser, so it cannot render or screenshot pages behind a login. Rendered pages are not cached either.
- **It gives you no list of saved files.** The main branch adds `--events-file`, but the [2.5.1 README](https://github.com/janreges/siteone-crawler/blob/v2.5.1/README.md) does not mention it. Its per-URL event also lacks the saved path ([EVENTS.md](https://github.com/janreges/siteone-crawler/blob/main/docs/EVENTS.md)). Your app must scan the output folder, or you can patch the MIT exporter to print paths.
- **It changes pages by default.** Analytics and social code are removed unless you pass `--offline-export-remove-unwanted-code=0`.
- **Its defaults limit large mirrors.** They are 10,000 URLs, a 9,000-URL queue, a 5-second timeout and results held in memory. Use `--result-storage=file` for large sites.
- **Its HTTP cache lasts 24 hours.** A scheduled run can reuse old responses unless you set the cache lifetime or turn the cache off.
- **Credentials on a command line can be seen by other local processes.** Write them to a private temporary config file for SiteOne instead.
- **Politeness gaps.** I found no `nofollow`, `Crawl-delay` or conditional-request handling in its crawler, HTTP client and robots source files. This was a keyword search, not a full audit.
- **Known offline gaps.** Images with query strings can be missed ([#115](https://github.com/janreges/siteone-crawler/issues/115)), and configurable folder and file naming is still an open request ([#32](https://github.com/janreges/siteone-crawler/issues/32)).

### What to avoid, and the licence traps

| Project | Why |
|---|---|
| [Cyotek WebCopy](https://docs.cyotek.com/cyowcopy/current/licenseagreement.html) | Free of charge but proprietary; Windows only |
| [Crystal](https://github.com/davidfstr/Crystal-Web-Archiver) | Non-commercial licence, so not open source |
| [voila-voila-dev/sitesucker](https://github.com/voila-voila-dev/sitesucker) | No licence, so you have no right to reuse it |
| [suckit](https://github.com/Skallwar/suckit) | README says it does not work on Windows; last release 2022 |
| [pywebcopy](https://github.com/rajatomar788/pywebcopy), [wpull](https://github.com/ArchiveTeam/wpull) | No commits since May 2025 and January 2023 |
| [goclone](https://github.com/goclone-dev/goclone) | No depth, include/exclude or resume options in its usage text |
| [ArchiveBox](https://github.com/ArchiveBox/ArchiveBox), [monolith](https://github.com/Y2Z/monolith), [single-file-cli](https://github.com/gildas-lormeau/single-file-cli), [Zimit](https://github.com/openzim/zimit), [grab-site](https://github.com/ArchiveTeam/grab-site) | Good tools, wrong output for a base: per-page snapshots, single files or archives instead of one linked folder |

- **HTTrack (GPL).** Linking `libhttrack` or forking it makes your app GPL. Calling the executable is normally treated as using a separate program ([GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation)). If you put its binary in your Docker image or installer, you must meet the GPL for that binary. The same applies to any GPL processing tool, such as Piper.
- **resticprofile and Dagu (GPL).** Copy their design, not their code. Dagu's `schemas/` and `examples/` are MIT ([licensing](https://github.com/dagucloud/dagu/blob/main/LICENSING.md)).
- **Browsertrix Crawler and single-file-cli (AGPL).** Changing one and offering it over a network adds source-sharing duties.
- **TLS checks are off by default** in website-scraper ([defaults.js](https://github.com/website-scraper/node-website-scraper/blob/master/lib/config/defaults.js)) and in HTTrack ([history.txt](https://github.com/xroche/httrack/blob/master/history.txt)). Turn them on explicitly.

This is an engineering reading of the licences, not legal advice.

## 3. Meet the six must-haves with one file, one command and three triggers

The design is **one YAML project file, one `run` command, and three thin ways to trigger that command**. External tools plug in as a step type inside a routine. All command names, config keys and exit codes in this section are proposals.

### Multi-platform

Ship one binary per system from a GitHub Actions build matrix, which avoids most cross-compiling problems. Three points need work from the start:

- **Windows file names.** SiteOne's sanitiser replaces forbidden characters but shows no handling of reserved names such as `CON` ([source](https://github.com/janreges/siteone-crawler/blob/main/src/export/utils/offline_url_converter.rs)). SiteSucker's manual does not cover Windows at all.
- **Regex dialect.** SiteSucker uses ICU patterns ([URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html)). Rust's standard `regex` crate has [no look-around or backreferences](https://docs.rs/regex/latest/regex/). Use `fancy-regex`, which SiteOne also [depends on](https://github.com/janreges/siteone-crawler/blob/main/Cargo.toml), if you want SiteSucker patterns to carry over.
- **Browser size.** Chromium stays a separate download in any language, so JavaScript support should be optional.

### CLI, Docker and GitHub Actions

`app run <routine|project>` must never prompt when it is not attached to a terminal, and must return stable exit codes. I suggest 0 for success, 1 for failure, 2 for invalid config, 3 for finished with page errors, 4 for locked, 124 for timeout and 130 for cancelled. Broken links are normal on the web, so "finished with some page errors" must be distinct from "failed".

- **Docker:** publish a slim image and a separate "tools" image that adds Chromium and the common processing tools. Run `app daemon` in the foreground, log to stdout, and stop cleanly on SIGTERM, which [`docker stop` sends before killing](https://docs.docker.com/reference/cli/docker/container/stop/). [supercronic](https://github.com/aptible/supercronic) is a good model.
- **GitHub Actions:** use the workflow's own `schedule:` to call `app run` once. GitHub can [delay or drop scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), and hosted jobs [stop at 6 hours](https://docs.github.com/en/actions/reference/limits). The [cache is evictable](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), so a crawl must also work from an empty state.

### Editable, version-controlled configuration

**Use YAML with a published JSON Schema.** It handles nested steps best, allows comments, and takes regexes in single quotes without double escaping. Use a [YAML 1.2](https://yaml.org/spec/1.2.2/) parser, and avoid a key named `on`: a YAML 1.1 parser reads it as `true`.

The main argument against YAML is Rust tooling. `serde_yaml` is [archived](https://github.com/dtolnay/serde-yaml), and [yaml-edit](https://github.com/jelmer/yaml-edit), which preserves comments, is not yet at 1.0. If a GUI must edit the files in place, TOML with [toml_edit](https://docs.rs/toml_edit) is the safer choice.

Three rules keep the file safe to commit:

- Secrets are only references, such as `${env:NAME}`.
- History, ETags, locks and resume state live outside the file. SiteSucker instead saves paused-download state in the same document as the settings ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).
- `config validate` fails if the chosen engine cannot honour a key. It must never ignore one silently.

**Proposed format, covering must-haves 3 to 6. It does not exist yet, and the ordered `rules` need your own engine:**

```yaml
version: 1

projects:
  docs:
    start_urls: [https://docs.example.com/]
    output: ./mirrors/docs
    engine: siteone              # siteone | httrack | native (later)
    scope: host                  # host | subdomains | directory | list | any
    rules:                       # first match wins, then scope decides
      - exclude: '/logout\b'
      - include: '^https://cdn\.example\.com/'
    auth:
      username: ${env:DOCS_USER}
      password: ${env:DOCS_PASSWORD}
  blog:
    start_urls: [https://blog.example.com/]
    output: ./mirrors/blog

tools:                           # programs you install yourself
  thumbs:
    command: [vipsthumbnail, "{input}", --size, 400x, --path, "{output}"]
    select: { mime: [image/png, image/jpeg, image/webp] }
    output: "{source_path}.thumb.jpg"
    concurrency: 4
  ocr:
    command: [tesseract, "{input}", "{output_base}", -l, eng, txt]
    select: { mime: [image/png, image/jpeg] }
    output: "{source_path}.txt"
    concurrency: 2
  narrate:
    command: [./scripts/narrate.sh, "{input}", "{output}"]
    select: { glob: "**/*.txt" }
    output: "{source_path}.wav"
    concurrency: 1
    timeout: 5m                  # per file
    max_items: 200               # per run

routines:
  nightly:
    lock: mirrors                # routines sharing a lock never overlap
    timeout: 4h
    steps:                       # run in order, stop at the first failure
      - { id: docs, mirror: docs }
      - { id: shots, screenshot: docs, mode: full-page }
      - { id: thumbs, process: thumbs, input: shots, only: changed }
      - { id: text, process: ocr, input: docs, only: changed }
      - { id: audio, process: narrate, input: text, only: changed }
      - { id: publish, run: ./scripts/publish.sh, timeout: 10m }
      - { id: blog, mirror: blog, continue_on_error: true }
    finally:
      - { run: ./scripts/notify.sh }

schedules:
  nightly-3am: { routine: nightly, cron: "17 3 * * *", missed: run_once }
  at-login: { routine: nightly, trigger: login }     # login | startup
```

`{output_base}` is the output path without its extension, because Tesseract adds that itself.

### Schedules, startup, login and service

**Support three trigger modes over the same `run` command:**

| Mode | Best for | How it works |
|---|---|---|
| OS scheduler entries | Desktops | `app schedule install` writes systemd timers, launchd plists or Task Scheduler tasks that call `app run` |
| Built-in daemon | Docker, always-on servers | `app daemon` schedules in-process; `app service install` registers it with the OS |
| External scheduler | GitHub Actions, cron, CI | The outside system calls `app run` once |

Build the daemon and its service install first. Together they already cover scheduling, startup, login and service on every system. The native entries can follow; they avoid a process that is always running.

**[resticprofile](https://github.com/creativeprojects/resticprofile) is the model to copy.** It keeps schedules in the profile file and installs them into launchd, systemd or Task Scheduler ([docs](https://creativeprojects.github.io/resticprofile/schedules/index.html)). It also separates `system`, `user` and `user_logged_on` permissions ([config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)). Its documented schedules cover calendar times only, so login and startup triggers are yours to add.

No permissively licensed library was found that creates timers on all three systems. In Rust, [service-manager](https://github.com/chipsenkbeil/service-manager-rs) installs services, [windows-service](https://github.com/mullvad/windows-service-rs) makes your program a real Windows service, and [auto-launch](https://github.com/zzzgydi/auto-launch) handles login items. You write the three timer back ends yourself.

The main OS gotchas are:

| System | Gotcha | What to do |
|---|---|---|
| Linux | User units run only while you are logged in, unless [lingering](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html) is enabled | Offer lingering as an explicit choice |
| Linux | Missed runs are skipped unless [`Persistent=true`](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html) | Set it when `missed: run_once` |
| macOS | A job missed while asleep runs at wake, but one missed while [powered off is lost](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html) | Also run at load, and exit at once if nothing is due |
| macOS | [Local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) applies to LaunchAgents but not to tools run from Terminal, so intranet mirrors can fail only when scheduled | Test scheduled runs, not just manual ones |
| macOS | launchd jobs are subject to [folder privacy rules](https://keith.github.io/xcode-man-pages/launchd.plist.5.html) | Avoid Documents, Desktop and Downloads as default output |
| Windows | Task defaults [skip battery power](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-settingstype-complextype), [stop after 72 hours](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-executiontimelimit) and [do not catch up](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable) | Override all three |
| Windows | [Startup tasks need an administrator](https://learn.microsoft.com/en-us/windows/win32/taskschd/boottrigger) | Default to per-user, at login |
| Windows | Tasks that run while logged off without a stored password are documented as having [no network access](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype) | Test outbound HTTPS before relying on this mode |
| Windows | resticprofile reports Windows [deleting its unsigned program](https://creativeprojects.github.io/resticprofile/schedules/task_scheduler/index.html) as a suspected threat | Sign the binary |
| All | Scheduled jobs often have a different PATH from your terminal, so external tools may not be found | Record PATH at install and show it in `schedule status` |

### Routines

**Use a plain ordered list of steps, not a dependency graph.** [Dagu](https://github.com/dagucloud/dagu)'s `chain` mode is the model: steps run in file order, with per-step timeouts, retries and continue-on-error, plus lifecycle handlers ([spec](https://docs.dagu.sh/writing-workflows/yaml-specification)). Do not embed Dagu itself; it is a full orchestration server, and importing it makes your app GPL.

For the first version I suggest:

- **Six step types:** `mirror`, `screenshot`, `process`, `run`, `wait` and `notify`.
- **Failure:** stop at the first failed step, always run `finally`, and exit non-zero.
- **Locks inside the app:** one per output folder plus named ones, because launchd, systemd, Task Scheduler and manual runs do not know about each other.
- **Shell:** `sh` on macOS and Linux and PowerShell on Windows, with a per-step override, so one project file can work on every system.
- **History:** one JSON record and log per run, with retention.
- **A safety prompt:** a project file can run any command, so a GUI must ask before running steps from a project it has not seen before.

### Processing with external tools

**The app should ship no OCR, image or audio features of its own.** It defines one contract for calling any local command-line program. You declare a tool once under `tools:` and use it in a `process` step. Steps can be chained: in the example above, screenshots feed the thumbnail step, and OCR text feeds the narration step.

**Screenshots and thumbnails:**

- **SiteOne already takes screenshots.** `--browser --screenshots` captures every rendered page, as the visible area or the full page, in PNG, JPG or WebP, into a folder you choose ([2.5.1 README](https://github.com/janreges/siteone-crawler/blob/v2.5.1/README.md)). It needs Chrome or Chromium, and it cannot capture pages behind a login.
- **Take them in the same crawl where you can.** If a project already uses browser rendering, the app should capture during the mirror. Otherwise the `screenshot` step is a second pass over the live site.
- **[shot-scraper](https://github.com/simonw/shot-scraper) covers the login gap.** It is a separate command-line tool that works on live URLs or local HTML files, and it can [reuse a saved login session](https://github.com/simonw/shot-scraper/blob/main/docs/authentication.md).
- **[vipsthumbnail](https://www.libvips.org/API/current/using-vipsthumbnail.html) makes thumbnails** of both the screenshots and the site's own images.

**The contract I propose:**

- **Input:** the tool gets the input path, output path, source URL and media type. It reports success by exit code, and can optionally print JSON lines with details.
- **Two modes:** one call per file, or `batch`, where the tool gets one JSON-lines list of all files. Batch suits tools with slow start-up. [Piper's docs](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/CLI.md), for example, say its command line is slow for repeated use because it reloads the voice model each time.
- **Only new or changed files:** skip a file if its content, the tool command and the tool version are all unchanged. Local OCR and speech are slow, so this is what keeps nightly runs short.
- **A concurrency limit per tool,** because OCR, speech and the browser compete for the same processor. `timeout` and `max_items` stop one run from taking all night.
- **Hash what the server sent, not the rewritten page.** Rewritten links can change a saved page when its content has not changed. HTTrack's manifest has a separate `payload_hash` for this, and an `unchanged` flag ([format](https://github.com/xroche/httrack/blob/master/html/output.html)). With SiteOne you can only hash the saved file. That should be fine for images, but it will reprocess some HTML pages needlessly.
- **Separate output folder:** write results next to the mirror, never inside it, so a new mirror run cannot delete them. Keep an index from source URL to mirrored file to derived file.

**Reference to copy:** [ArchiveBox's plugin suite](https://github.com/ArchiveBox/abx-plugins). Its hooks are standalone scripts you can run by hand. Each writes to its own folder, declares the programs it needs, and reports `succeeded`, `noresults`, `skipped` or `failed`.

| Example tool | Use | Licence | Latest release |
|---|---|---|---|
| [vipsthumbnail](https://github.com/libvips/libvips) (part of libvips) | Thumbnails | LGPL-2.1 | 8.19.0, Nov 2026 |
| [shot-scraper](https://github.com/simonw/shot-scraper) | Screenshots | Apache-2.0 | 1.12, Sep 2026 |
| [Tesseract](https://github.com/tesseract-ocr/tesseract) | Text from images | Apache-2.0 | 5.5.6, Dec 2026 |
| [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) | Text layer for scanned PDFs | MPL-2.0 | 17.15.1, Dec 2026 |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) | Text to speech | GPL-3.0 | 1.9.2, Dec 2026 |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | Speech to text | MIT | 1.9.6, Nov 2026 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Embedded video | Unlicense | 2026.12.12 |

A script that calls a cloud service would fit the same contract, but the design does not depend on one.

**Safety matters more here than in the other steps**, because file names and file contents come from websites you do not control:

- Pass commands as argument lists, never as shell strings, and use absolute paths so a file name cannot be read as an option.
- Give tools a temporary output name with plain characters, then move the result into place. This also avoids half-written files. `vipsthumbnail`, for example, treats `%s`, `%d`, `%c` and square brackets in its `--path` value as [special](https://www.libvips.org/API/current/using-vipsthumbnail.html), and names taken from URLs can contain all of them.
- Set time, size and count limits, and allow a tool to run in a container.
- Offer a dry run that shows how many files would be processed.

**Installing the tools is the user's job on desktops.** `app doctor` checks that each one is present. For Docker, Chromium, Tesseract, a speech tool with voice files and libvips together would make a much larger image (sizes not measured), so keep them in the separate "tools" image. GitHub Actions can use that image or an install step. If the tools image includes Piper, the GPL duties in section 2 apply to it.

**Processing after a mirror works with any engine.** Scripts that change HTML *before* its links are followed, as SiteSucker's pre-analysis script does, need a hook inside the crawl. Those wait for your own engine.

## 4. Build the missing layer first, your own engine later

This order gives you a usable tool after phase 1 and delays the hardest work until real use has shown what you need.

- **Phase 0: trial and decisions.** Run SiteOne and HTTrack on 5–10 real sites, including one that needs login, one built with JavaScript and one large one. Compare missing assets, broken offline links and the result of a second run. Choose the language and your app's licence. Test the Windows logged-off task and the macOS LaunchAgent early.
- **Phase 1: project file and one-shot CLI.** YAML loader, schema, `run`, `config validate` and `config show`, the engine interface, the SiteOne adapter and exit codes. Publish a Docker image and a GitHub Actions example. Support only exclude rules and extra-host lists at this stage, because SiteOne cannot express ordered rules.
- **Phase 2: routines.** Ordered steps, commands, `finally`, timeouts, retries, locks and run history.
- **Phase 3: processing with external tools.** The file index, the `screenshot` and `process` steps, per-file and batch modes, change tracking, concurrency and other limits, dry run, `doctor` and the "tools" Docker image. It comes after routines because it is a step type on top of them. Start with screenshots and thumbnails, since SiteOne already does the first half, then OCR, then audio. Until this phase, a plain `run` step can already call a script over the whole mirror folder.
- **Phase 4: triggers.** `daemon` and `service install` first, then native schedule, login and startup entries for each OS. Swap phases 3 and 4 if unattended runs matter more to you than processing.
- **Phase 5: your own engine.** A crawl-state database per project, ordered scope rules, never/always/newer replacement, true pause and resume, and robots and per-host delays. Make link rewriting a separate, repeatable pass, starting from SiteOne's converter. SiteSucker localizes a page only after trying all its links, so stopping early leaves pages unfinished ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)); a separate pass avoids that.
- **Phase 6: SiteSucker parity extras.** HTML patterns, path and media-type replacement, scripts that run during the crawl, logged-in browser rendering and PDF export.
- **Optional: a GUI** that edits the same files and calls the same core.

Add the HTTrack adapter as early as phase 1 if the trial shows that updating large sites matters, or if you want its file manifest for processing.

## 5. Appendix: the complete SiteSucker 6.2 feature list

SiteSucker 6.2 has ten settings panes. **Only video features, plus Pro's own registration, trial and update functions, are Pro-only.** The list covers the whole 6.2 manual, with some items from the [version history](https://ricks-apps.com/osx/sitesucker/history.html).

**How to read the marks**

- **Defaults:** [M] = stated in the manual text. [S] = seen only in a manual screenshot, so probable but not confirmed as a factory default. [H] = stated only in the version history. n/s = not stated.
- **Pro** = SiteSucker Pro only. Everything else is in both editions.
- **Mac** = tied to the macOS GUI, with no direct equivalent in a CLI.
- *(hist.)* = behaviour described in the version history, assumed but not confirmed to hold in 6.2.

### 5.1 General pane

Sources: [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png).

| Setting | Values | What it does | Default |
|---|---|---|---|
| Delete robots.txt | on/off | Deletes robots.txt after reading it, so no near-empty site folders remain. Also stops sitemaps being downloaded. | on [S] |
| Ignore Robot Exclusions | on/off | Ignores robots.txt, the robots META tag and X-Robots-Tag. Rules that name SiteSucker are still obeyed. The manual advises against it. | off [M] |
| Ignore rel="nofollow" | on/off | Follows links marked nofollow. | off [M] |
| Include Supporting Files | on/off | Fetches non-HTML files (CSS, images, fonts, scripts) even from other hosts or beyond the level limit. Exclude still wins. | off [M] |
| Always Download HTML and CSS | on/off | Fetches HTML and CSS again whatever File Replacement says. Also acts as an allow rule (5.5). | off [S] |
| Download Error Pages | on/off | Saves the server's error page. Existing error pages are always retried and never scanned for links. When off, nothing is saved on error. | off [S] |
| Ask For Destination (**Mac**) | on/off | Asks for a folder at each start. | off [S] |
| Connections | number | Simultaneous connections. | 6 [S]; maximum 99 [H, v2.8] |
| Login Dialog (**Mac**) | Never / Always / When Necessary | When to ask for basic-auth credentials. *Never* uses recent or Keychain credentials or skips the file, and refuses servers with bad certificates without asking. *When Necessary* asks unless credentials were recently entered or exactly one Keychain entry fits. | When Necessary [S] |
| File Replacement | Never / Always / With Newer | Fetch only missing files, replace everything, or replace when the server copy is newer. Even *Never* can replace HTML/CSS, for example when File Modification is None but the local copy was localized. | Never [S] |
| File Modification | None / Localize / Delete After Analysis | Leave content alone (an extension may still be added), rewrite links for offline use, or delete HTML/CSS after scanning (for image-only downloads and link checks). | Localize [M] |
| Destination Folder | path | Where sites and logs go. Can be changed while paused. | `~/Downloads/us.sitesucker.mac.sitesucker` [M] |

### 5.2 Log pane

Sources: [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png). Each document has its own log file in the destination folder, created only if an option is on and there is something to log.

| Setting | What it logs | Default |
|---|---|---|
| Log Errors | Download errors | on [S] |
| Log Warnings | Redirects, corrupt files, deletions, lost connections, why files were skipped or not analysed, and pages that [use JavaScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html) | off [S] |
| Log Final Status | Levels, files downloaded and remaining, errors, connections, elapsed time | off [S] |
| Log Media Types | Each file's media type, to help set up the File Type pane | off [S] |
| Log Download History | Every file downloaded or deleted, with its URL; useful for [finding logout links](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html) | off [S] |

### 5.3 Limit pane

Sources: [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png). Each limit has its own on/off checkbox and applies only when ticked.

| Setting | What it does | Default |
|---|---|---|
| Maximum Number of Levels | Link depth. The start page is level 1, so 2 means the start page plus what it links to. | off, 4 [S] |
| Maximum Number of Files | Total files downloaded | off, 100 [S] |
| Minimum File Size | Skips smaller files, except HTML/CSS | off, 0 KB [S] |
| Maximum File Size | Skips larger files, except HTML/CSS | off, 1000 KB [S]; field maximum 9,999,999 KB [H, v2.3.2] |
| Minimum Image Size | Deletes small images *after* download, so it saves no bandwidth. Measured as a percentage of the main screen's area (**Mac** unit). | off, 25% [S] |

### 5.4 Request pane

Sources: [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png).

| Setting | Values | What it does | Default |
|---|---|---|---|
| Identity | SiteSucker, Web View, listed browsers, custom | User-agent string for all requests. *Web View* uses the web view's own. Custom ones are added in Preferences. | Web View [H, v6.1.1]; the 6.2 screenshot shows SiteSucker, so the two conflict |
| Attempts | number | Tries per file. Retries happen only for timeouts, connection errors, 429, 502 and 504, and for the Retry patterns in 5.7. | 2 [S] |
| Timeout | seconds | Wait for a server response | 60 [S]; maximum 120 [H, v5.0] |
| Delay | seconds, decimal | Minimum gap between requests to the same host. If robots.txt sets a longer Crawl-delay, that applies. | 0.0 [S]; maximum 999.9 [H, v2.5.1] |
| Delay Range | ± percent | Randomises the delay; 4 s ± 50% gives 2–6 s | ± 0% [S]; other choices n/s |
| Domains to Delay | Host / Subdomains / All Domains | Which hosts the delay applies to: the original host, its second-level domain with all subdomains, or everything | All Domains [S] |

### 5.5 URL pane

Sources: [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), screenshots of [options](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) and the [Exclude tab](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/ExcludedURLs.png).

| Setting | Values | What it does | Default |
|---|---|---|---|
| Check All Links | on/off | Link checker: tests every link in downloaded HTML, even ones it will not download, and logs errors. Fastest with Allow Specified File Types (nothing ticked) plus Delete After Analysis. | off [S] |
| Scan Sitemaps for URLs | on/off | Takes URLs from sitemaps named in robots.txt | off [S] |
| Scan Comments for URLs | on/off | Also scans HTML comments | off [S] |
| Treat Ambiguous URLs as Folders | on/off | A URL with no trailing slash or extension is saved as `/directory/index.html` (on) or `/directory.html` (off). Also affects the Directory constraint. | off [M] |
| Download Links in PDFs | on/off | Follows links inside PDFs if other settings allow. PDFs are never modified. | off [S] |
| URL Constraint | six values, below | Crawl scope | Host [M] |
| Include table | rows of regex flag + URL or pattern | Allows URLs outside the constraint | empty (n/s) |
| Exclude table | rows of regex flag + URL or pattern | Blocks URLs; beats everything except the start URL | empty (n/s) |

**Constraint values**, for a start URL of `https://www.example.com/directory/home.html`:

| Value | Allows |
|---|---|
| None | Everything reachable on any site; the manual warns of huge downloads |
| Host | `www.example.com` only, over http and https. The bare domain and `www.` count as [different hosts](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html). |
| Host + 1 | The host plus one level of files on other domains it links to |
| Subdomains | The second-level domain and all its subdomains |
| Directory | The start URL's directory. A start URL of `/directory` without a slash means the whole host, unless ambiguous URLs are treated as folders. |
| URL Settings | Only the start file plus what Include and Exclude allow |

**Decision order; the first rule that applies wins:**

1. The start URL is always downloaded.
2. A match in Exclude blocks the URL.
3. Meeting the URL Constraint allows it.
4. A match in Include allows it.
5. If Always Download HTML and CSS is on, HTML and CSS are allowed.
6. If Include Supporting Files is on, non-HTML files are allowed.
7. Anything else is blocked.

An allowed URL must still pass robots, Limit and File Type settings. Read literally, rule 5 lets HTML in from any host, which would undo Host scoping, so test it in the app before copying it.

**Matching:** a plain entry matches URLs that *begin with* it. A regex must match the *whole* URL and uses ICU syntax. Entries are absolute URLs written as Safari shows them: unencoded, except spaces and extended ISO-8859-1 characters. Order within a table does not matter.

### 5.6 Path pane

Sources: [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html), [File Names](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html), screenshots of [options](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Path.png) and the [Replace tab](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/PathsToReplace.png).

| Setting | What it does | Default |
|---|---|---|
| Ignore Filename in Headers | Ignores file names from Content-Disposition headers | off [M] |
| Replace Special Characters with '_' | Turns illegal or browser-troublesome characters (`/ : \` and `# % ? \|`) into `_`. When off, they become Unicode look-alikes. | off [S] |
| Replace table | Regex rewrite of the output path, relative to the destination. The pattern must match the whole path. *All* matching rows apply, top to bottom, and rows can be reordered. `$0` is the match, `$1` onwards the groups. | empty (n/s) |

Uses shown in the manual: moving a folder to the top level, removing a doubled extension, and [folding a `www` host into the bare domain](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html).

### 5.7 Webpage pane

Sources: [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), screenshots of [options](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png), [attributes](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/CustomDataAttributes.png), [patterns](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Patterns.png) and [JavaScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/JavaScript.png).

| Setting | Values | What it does | Default |
|---|---|---|---|
| Text Encoding | auto-detect or a chosen encoding | Encoding for reading and saving pages; ignored for pages downloaded earlier | auto-detect [S]; list n/s |
| Format HTML | on/off | Tidies HTML before localizing: whitespace, lowercase tag and attribute names, quoted values, missing and stray closing tags. No effect if not localizing or already formatted. New in 6.2 [H]. | off [S] |
| Download Using Web Views | on/off | Loads pages in a hidden browser and saves the resulting HTML; for JavaScript pages or XML that the view turns into HTML | off (inferred from the [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html); the screenshot shows on) |
| Create PDF | on/off, needs web views | Saves the site as one PDF, one PDF page per webpage, in roughly random order. Internet links are kept, and links between downloaded pages become internal. Includes only content a browser can show; settings that do not apply are ignored. | off [S] |
| Add Headers and Footers | on/off, needs Create PDF | Adds URL, title or name, date and time, and page number | off [S] |
| Save Delay | seconds, needs web views | Extra wait before saving, for late content | 0.0 [S] |
| Web View Size | menu, needs web views | Width affects layout and PDF width; height is the minimum PDF page height | Screen Size [S] (**Mac** unit); other choices n/s |
| Attributes table | unique `data-*` names | Extra data attributes to scan for URLs, such as `data-lazyload` | empty (n/s) |
| Patterns table | ordered rows of action, regex, template | The seven actions below | empty (n/s) |
| JavaScript | script, needs web views | Injected after the page loads but before other sub-resources finish. Can click buttons, trigger lazy loading, extract URLs and rename files. | empty (n/s) |

**Pattern actions.** Patterns search *within* the page text, unlike the URL and path tables, and use ICU syntax with `$0`, `$1` and so on in templates.

| Action | What it does |
|---|---|
| Substitute Early | Replaces text before links are scanned; an empty template deletes the match. *(hist.)* Applies whatever File Modification is set to. |
| Substitute Late | Replaces text after localizing |
| Extract URL | Builds a URL from the match, makes it absolute and tries to download it, subject to other settings |
| Include URL | Adds the built URL to the Include table for this run only; saved settings do not change |
| Exclude URL | The same, for the Exclude table |
| Retry If Found | Downloads the page again if the pattern is present |
| Retry If Missing | Downloads the page again if the pattern is absent |

- For the three URL actions, a blank result or one identical to the template is ignored.
- For both Retry actions, once Attempts is used up the file is deleted and error 259 (corrupt file) is logged. *(hist.)* Retry also works on files already on disk.
- The manual's two examples extract a URL from a JavaScript pop-up call and strip a tracking query from links.

**Order of work on each page:**

1. Pre-analysis script.
2. Retry patterns.
3. Extract, Include, Exclude and Substitute Early.
4. Link scan, then localizing.
5. Substitute Late.

Within a group, rows run in table order and can be reordered.

**Messages injected JavaScript can send to the app** (through `window.webkit.messageHandlers`):

| Message | Effect |
|---|---|
| `delay` | Overrides Save Delay for this page, in seconds |
| `log` | Writes to the log file |
| `progress` | Shows a 0–1 value as a percentage (**Mac**) |
| `rename` | Adds a temporary row to the path Replace table until the download stops |
| `save` / `saveLast` | Saves the current view under a unique name, for views that change without changing URL. Ignores the level limit. Saved pages are analysed after the last one. |
| `url` | Asks the app to download a URL, absolute or relative; the link in the page is not localized |

### 5.8 File Type pane

Sources: [File Type](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), screenshots of the [filter](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/FileType.png), [HTML types](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/HTMLTypes.png) and [replacements](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/MediaTypeReplacement.png).

| Setting | What it does | Default |
|---|---|---|
| Filter | Allow All, Allow Specified or Disallow Specified, by HTTP media type rather than extension. HTML and CSS are always downloaded. | n/s; the screenshot shows Allow Specified, but Allow All is more likely |
| Groups: Archives, Audio Files, Images, Custom Types | Media-type groups for the filter: zip, tar, stuffit and similar; aiff, mp3, wav, au and similar; jpeg, gif, tiff, png and similar; your own list | n/s |
| Group: Video Files (**Pro**) | avi, mpg, x-ms-asf and similar | n/s |
| Custom Types table | Your own media types, each with an on/off box | n/s |
| HTML Types table | Media types treated as HTML and scanned. Visible choices: `application/x-ftp-directory`, `application/x-webarchive`, `application/xhtml+xml`, `application/xml`, `image/svg+xml`, `multipart/x-mixed-replace`, `text/html`, `text/livescript`, `text/xml`, `text/xsl`. The list scrolls, so there may be more. Turning off `text/html` stops the crawl. | only `text/html` on [S, and H v2.4.4] |
| Replace table | Corrects wrong media types by regex on the whole response URL, for example for `.epub` files. Rows are ordered; only the *first* matching row applies. | empty (n/s) |

### 5.9 Script pane

Sources: [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Script.png). This is SiteSucker's existing, HTML-only form of must-have 6.

| Setting | What it does | Default |
|---|---|---|
| Pre-analysis Script | Runs an executable before each HTML file is analysed | n/s |
| Post-analysis Script | Runs an executable after each HTML file is analysed. Its order relative to localizing is n/s. | None [S] |
| Open Scripts Folder (**Mac**) | Opens the folder scripts must be in, `~/Library/Application Scripts/us.sitesucker.mac.sitesucker`; scripts must be executable | – |

**Contract:** argument 1 is the HTML file path and argument 2 its source URL. The script may edit the file. It may also print UTF-8 URLs, one per line, for the app to download if settings allow. URLs that are quoted in the HTML should be printed with their quotes, which makes localizing more reliable. Relative URLs returned are not localized. Shell, Perl and Python work; AppleScript does not.

### 5.10 Video pane (Pro)

| Setting | What it does | Default |
|---|---|---|
| Preferred Resolution (**Pro**) | Picks the available video closest to the chosen resolution, or the highest ([Video](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Video.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Video.png)) | Highest [M]; other choices n/s |

### 5.11 Application preferences

Sources: [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Preferences.png).

| Preference | What it does | Default |
|---|---|---|
| Source of bookmarks (**Mac**) | None, Brave, Firefox, Chrome, iCab or Safari. Firefox needs its bookmark auto-export preference on. | Safari [S] |
| Clear document changes (**Mac**) | Clears the unsaved-changes flag when a download ends | on [S] |
| Drag triggers download (**Mac**) | Dropping a URL or file on the URL field starts the download | on [S] |
| Show All (**Mac**) | Restores suppressed warnings | – |
| Settings files | Add, remove, rename, import and export named settings presets with unique names | – |
| Identities | Add and remove custom user agents: name, version, platform, string | – |

### 5.12 Finding links

- Scans only HTML and CSS files, and stops by itself when no links remain ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).
- Reads URLs from the `style` attribute and from these tags: a, area, audio, base, body, embed, form, frame, iframe, img, input, link, meta, object, script, source, style, table, tbody, td, tfoot, th, thead, tr, track, video ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- From forms, fetches only the form's `action` URL and an input's `src` URL ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- Does not see URLs inside JavaScript code. Workarounds are patterns, injected JavaScript or a script ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- Optional extra sources: sitemaps, HTML comments, PDF links, `data-*` attributes and extra media types treated as HTML (5.5, 5.7, 5.8).
- *(hist.)* Supports `srcset`. Always scans `data-image`, `data-src` and `data-srcset`, and any `data-*` value that is a valid absolute URL. Follows CSS `@import` and meta refresh ([history](https://ricks-apps.com/osx/sitesucker/history.html)).
- **Local seed file:** an HTML file you wrote, containing absolute links, can start a crawl. Settings apply only to the pages downloaded from it, and your file is not changed ([Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html)).
- **Restart from an earlier download:** a downloaded HTML or CSS file, still in its original place, can be a start point. Settings then apply to its URLs, and it may be changed. This allows staged downloads with different settings ([Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html)).

### 5.13 Request timing and limits

- Levels count link distance from the start URL ([Status](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html)).
- Per-host delay with optional randomness; the longer of Delay and Crawl-delay applies ([Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html)).
- Delays automatically after 429, 430, 202 and 502 responses. The status text marks each delay's source with a letter: Request delay, Save Delay, Crawl-delay, 429/430/202, 502, or a JavaScript `delay` message ([Status](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html)).
- Keeps much of its state in memory and pauses all downloads at critical memory pressure ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- *(hist.)* Always fetches robots.txt before a site's first file, and sends a Referer header ([history](https://ricks-apps.com/osx/sitesucker/history.html)).
- Keeps the display on during downloads ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)); *(hist.)* 6.1.3 lets it turn off (**Mac**).

### 5.14 Rewriting links for offline use

- A URL whose file was downloaded becomes a relative link. A relative URL with no local file becomes absolute ([General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html)).
- A page is rewritten only after all its allowed links have been downloaded or tried, so stopping early leaves some links unrewritten. Stop Adding Files (5.16) avoids this ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)).
- Links are relative within the destination folder, so the whole folder can be moved if nothing is renamed ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).
- Not rewritten: links in PDFs, URLs sent by the `url` message, and relative URLs returned by scripts ([URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html)).
- *(hist.)* Removes `crossorigin` and `integrity` attributes so pages work offline, and adds "Localized" and "NoFollow" marker keywords ([history](https://ricks-apps.com/osx/sitesucker/history.html)).

### 5.15 File names and folders

Source: [File Names](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html), unless linked otherwise.

- The path is destination, then host, then URL path.
- A URL ending in `/` becomes `index` plus an extension, usually html.
- An ambiguous URL becomes `directory.html`, or `directory/index.html` with the folder option on.
- A Content-Disposition name wins unless Ignore Filename in Headers is on.
- Special characters become look-alikes or `_`. Names over 255 characters are cut to 255.
- Wrong media types can cause wrong extensions; the media-type Replace table fixes this ([File Type](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html)).
- The path Replace table rewrites the whole normal path ([Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html)).
- Empty folders are deleted ([General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html)).
- Each file gets the macOS "Where from" attribute with its source URL (**Mac**) ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).
- Each site folder may hold `_downloads.html`, listing the first file of each download, up to 40 ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).

### 5.16 Pause, resume, skip and stop

| Action | What it does |
|---|---|
| Pause / Resume | Settings such as the destination can be changed while paused: move the files, repoint, resume ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)) |
| Save during a download | Pauses it and stores its state; reopen the document and press Resume to continue ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)) |
| Skip | Skips one file in progress ([Status](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html)) |
| Next | Abandons the current site and starts the next in the queue ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)) |
| Stop | Ends the download *and clears the queue* ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)) |
| Stop and Create PDF | With the Option key and Create PDF on, makes a PDF from what has been downloaded so far ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)) |
| Stop Adding Files | Looks for no new links but finishes and localizes what is already found. Affects only the current download and keeps the queue ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)). |
| Long pause on a logged-in site | You may need to log in again in the built-in browser before resuming ([Protected sites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html)) |

### 5.17 Replacement, errors and suggestions

- File Replacement has overrides for HTML/CSS and for error pages (5.1).
- Files marked with an "Error" keyword are always fetched again. You can add the keyword by hand to files that downloaded badly ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)).
- Retries cover only timeouts, connection errors, 429, 502 and 504, plus the Retry patterns ([Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html)).
- *(hist.)* 502 is retried after 1.5 seconds, and a successful retry deletes the old error page ([history](https://ricks-apps.com/osx/sitesucker/history.html)).
- **Suggested Settings** detects problems during a crawl and offers fixes: Ignore Robot Exclusions, Ignore nofollow, Include Supporting Files, Identity = Web View, Download Using Web Views, or turning `text/html` scanning on. You apply them, delete the old files and run again. It is available only when something is recommended ([Suggested Settings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html)).
- **archive.org preset**, offered there for Wayback Machine URLs, changes Connections, the URL settings, the path Replace table and the Patterns table. Exact values n/s ([Suggested Settings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)).
- **Documented recipes:** images only, Squarespace sites, archive.org sites, embedded video, moving to a bigger disk mid-download, and including the `www` host ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)).

### 5.18 Robots, login, proxy and certificates

- Honours robots.txt, Crawl-delay, the robots META tag, X-Robots-Tag and nofollow by default ([Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html), [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html)).
- Downloads sitemaps named in robots.txt unless Delete robots.txt is on; scans them only if that option is on ([Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html)).
- **Basic auth:** uses Keychain credentials if found, otherwise asks, subject to Login Dialog ([Protected sites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html)).
- **Form login (Mac):** you log in with the built-in browser and then press Download. The manual says to turn on web views for this. The browser can also submit other forms or navigate to a start page ([Protected sites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html), [Browser](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Browser.html)).
- **Password AutoFill (Mac)** from the Keychain, with an offer to save new passwords ([Protected sites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html)).
- The manual warns you to exclude logout and other state-changing links before crawling while logged in ([Protected sites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html)).
- Uses the macOS system proxy; there is no proxy setting in the app ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)).
- Shows a trust panel for bad certificates, or refuses the server if Login Dialog is Never ([General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html)) (**Mac**).

### 5.19 Documents, queue and history

| Item | Behaviour |
|---|---|
| Document | One window is one document: URL, a full copy of the settings, the queue and, if saved mid-download, its state ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)) |
| Settings layers | Factory defaults, user defaults, named settings files, then the document's own. New documents start from the user defaults. Applying a preset copies it in, and matching presets are ticked ([Settings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Settings.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)). |
| Saving | No auto-save, so unsaved settings are lost. The developer offers a sample AppleScript that saves every minute ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)). |
| Queue | URLs entered during a download are queued and run one after another; duplicates and the current URL are rejected ([Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html)) |
| Queue settings | One set of settings for the whole queue; different settings need separate windows ([Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html)) |
| Queue editing (**Mac**) | Reorder, delete, add without starting, drag in from text or other documents. Opens only when idle or paused ([Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html)); *(hist.)* read-only viewing during a download since 3.1. |
| Several sites at once (**Mac**) | Open several windows ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)) |
| Accepted URLs | `http://`, `https://` and `file://` (local HTML or CSS), in UTF-8. `http://` is added if no scheme is given ([URL field](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html)). |
| Several URLs | Paste or drag a list, one URL per line, or several HTML or CSS files: the first is current and the rest are queued. A text file of URLs can be dropped on the app icon ([URL field](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html), [Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html)). |
| History (**Mac**) | The 40 most recent URLs, which can be cleared ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)) |
| Bookmarks (**Mac**) | Read from a chosen browser; picking one fills the URL field ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)) |
| Status display | Level, files downloaded, files remaining (a rough estimate), errors, and per-connection status, URL, progress and Skip ([Status](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html), [screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/SiteSuckerActive.png)) |
| Transfer to iOS (**Mac**) | Documents and zipped downloads move to and from the iOS app by AirDrop, iCloud Drive, Dropbox or Finder ([Transferring](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/TransferringFiles.html)) |

"Template" in the manual means the substitution half of a regex rule. There is no URL-template feature.

### 5.20 Automation

There is no command line and no built-in scheduler. Apart from the per-page hooks, everything here is macOS-only.

| Mechanism | What it does |
|---|---|
| AppleScript (**Mac**) | A scripting dictionary and [sample scripts](https://ricks-apps.com/osx/sitesucker/scripts.html) ([AppleScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/AppleScript.html)). *(hist.)* Commands: download (optionally without queuing), stop, next, pause, resume; make and save documents; read status; set settings and preferences. |
| Automator action, Download Sites (**Mac**) | Downloads from a chosen document, in workflows, services and calendar alarms ([AppleScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/AppleScript.html)) |
| Scheduling recipe (**Mac**) | Save a document, make an Automator Calendar Alarm, set the repeat in Calendar; one per site ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)) |
| Services menu (**Mac**) | Sends a selected URL from another app, using current settings; queued if busy ([Services](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ServicesMenu.html)) |
| Share menu (**Mac**) | Sends the browser's current page ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)) |
| URL scheme (**Mac**) | `sitesucker:<url>`, or `sitesuckerpro:<url>` for Pro; carries only a URL ([SiteSucker URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SiteSuckerURL.html)) |
| Drops on the app icon (**Mac**) | URLs, web location files or text lists start a download ([URL field](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html)) |
| Shortcuts action (**Mac**) *(hist.)* | Download URL, added in 5.4.2; not in the 6.2 manual ([history](https://ricks-apps.com/osx/sitesucker/history.html)) |
| Per-page hooks | Pre- and post-analysis scripts (5.9) and injected JavaScript (5.7). There is no hook before or after a whole site. |

*(hist.)* An old Schedules tab (1.5), later moved to the Script menu (1.6.4), is not in 6.2 ([history](https://ricks-apps.com/osx/sitesucker/history.html)).

### 5.21 Menus, toolbar and other interface items (Mac)

All of these are **Mac** ([Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [Toolbar](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Toolbar.html)).

- **File:** New, Open, Open Recent, Close, Close All, Save, Save As, Open File, Open Log, Open Destination Folder, Open Downloads (a submenu of downloaded sites), Add Error Keyword to File. The Option key lets you pick the app that opens a file or log.
- **Edit and View:** standard editing commands, Reset Status, Add to Queue, tab bar and tab overview, show or hide queue and toolbar, Customize Toolbar, full screen.
- **Control:** Open Browser, Download, Next, Pause/Resume, Stop, Stop Adding Files.
- **Settings:** saved presets, User Defaults, Factory Defaults, Edit Settings, Save As User Defaults, Suggested Settings, previous and next pane.
- **Toolbar buttons:** History, Settings, Queue, Log, File, Folder, Download, Next, Pause, Resume, Stop.
- **App, History, Bookmarks and Window menus:** About, Preferences, Services, hide/show, Quit, Clear Menu, keyboard cycling through recent URLs, and the window list. Pro adds Registration and Check for Updates.
- **URL field:** accepts dropped URLs, text, HTML/CSS files and web location files; its text can be dragged out to other apps ([URL field](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html)).

**Some Mac features hide a need the CLI must meet another way. My suggestions:**

| Mac feature | CLI equivalent |
|---|---|
| Built-in browser login | An interactive login command, or cookie/session import |
| Keychain, login dialog, certificate panel | Credentials from environment or a secret store; an explicit TLS option |
| Ask For Destination, warning alerts | None; never prompt when non-interactive |
| Skip, Next, Pause buttons | Signals or a control command, plus resumable state |
| Suggested Settings window | Diagnostics printed at the end of a run |
| "Where from" attribute | A manifest file that works on every system |
| Screen-based image and view sizes | Explicit pixel sizes |
| Open File, Log, Folder, Downloads | Print the paths; optionally a `serve` command |
| Drag and drop, URL lists | URL arguments, a list file or standard input |
| AppleScript, Automator | The CLI, schedules and routines |

Toolbar customisation, tabs, history, bookmarks, the Services and Share menus, the URL scheme and iOS transfer need no equivalent.

### 5.22 Pro-only features

- Downloads videos, including embedded YouTube, Vimeo, WordPress and Wistia. The standard edition downloads no video ([Pro features](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html), [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- Preferred Resolution and the Video Files filter group ([Video](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Video.html), [File Type](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html)).
- Wistia works only for iframe embeds; others need a pattern that rewrites them. Include Supporting Files should be on, because the videos sit on other servers ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)).
- Registration window, Check for Updates, an update check at launch and manual install from a disk image ([Pro features](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html)) (**Mac**).
- A 14-day trial, limited to 100 files at a time ([Pro features](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html)).
- *(hist.)* HLS video, using ffmpeg if installed; Adobe Portfolio video; Tor sites. Current Tor status is unknown ([history](https://ricks-apps.com/osx/sitesucker/history.html)).

### 5.23 Limitations the manual admits

- Scans only HTML, CSS and the listed tags; ignores most form content; cannot see URLs in JavaScript, so some pages may not work offline ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)). With web views on, JavaScript does run and the result is scanned.
- Does not download JavaScript rollover images ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)).
- No video in the standard edition, and only certain embeds in Pro ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- Very large sites can exhaust memory, disk space or file-system limits ([Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)).
- Skips robots-excluded content by default; rules naming SiteSucker cannot be overridden ([Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html)).
- Stopping early leaves some links unlocalized ([Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)).
- PDF page order is roughly random, and PDF links are never localized ([Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html)).
- No auto-save, and only a rough count of files remaining ([FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html), [Status](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html)).
- One set of settings per queue ([Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html)).

### 5.24 Current version and price

- The current version is 6.2.2 for both editions. It needs macOS 14 or later, on Intel or Apple silicon ([product page](https://ricks-apps.com/osx/sitesucker/index.html)).
- Changes after 6.2 are small: a YouTube fallback in Pro and no more registration email (6.2.1); bookmark access and AppleScript deletion of saved settings (6.2.2) ([history](https://ricks-apps.com/osx/sitesucker/history.html)). The 6.2 manual is still a sound specification.
- The standard edition costs $5.99 on the [US Mac App Store](https://apps.apple.com/us/app/sitesucker/id442168834?mt=12). Pro costs $6.99 before tax from the [developer's store](https://ricksapps.onfastspring.com/sitesucker-pro), and its [licence](https://ricks-apps.com/osx/sitesucker/license.html) is personal, one per user, usable on several Macs.
- Older builds stay available: Pro 6.2.1 for macOS 12 and later, Pro 3.2.7 for 10.14–11, and standard 2.4.6 for 10.9 and later. The interface comes in English, French, German, Italian, Portuguese, Spanish and Traditional Chinese ([product page](https://ricks-apps.com/osx/sitesucker/index.html)).
- The manual looks out of date in four places: the Identity default, display sleep, viewing the queue during a download, and a Connections preference that [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) mentions but [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) no longer has.

## 6. Open questions and what is unverified

### Questions only you can answer

- **Which sites will you mirror, and how many need JavaScript or a login?** This decides more than anything else. Mostly JavaScript sites favour Node with Crawlee, and login plus JavaScript is exactly where SiteOne's browser mode falls short.
- **Does your team know Rust, Go or TypeScript best?** Strong Go or TypeScript skills could reasonably outweigh the benefit of reusing SiteOne's code.
- **Should processing results be linked back into the mirrored pages,** for example a transcript or an audio player on the page? I have assumed not. If so, page editing becomes another step after the mirror, and it must be redone after each update.
- **Will the app be closed source, permissive or GPL?** This decides how you can use HTTrack and which tools you can bundle.
- **Do you need a desktop GUI, and when?** GUI frameworks were not researched, and the answer could affect the language and the YAML-or-TOML choice.
- **Do you need to import existing SiteSucker documents?** The manual does not describe their file format, so it does not confirm that they are binary. You would need sample files to study.

### Not verified

- **Nothing was run.** Mirror quality, screenshots, speed, memory use, binary sizes and Docker image sizes are unmeasured. Feature claims come from docs and source code.
- **The processing design is untested.** The example tools were checked for licence, release and command-line use only, not for output quality or speed.
- **SiteSucker defaults marked [S]** come from screenshots, and at least two of those (Identity and web views) appear to differ from the factory defaults. Check them in the app with Factory Defaults if exact parity matters.
- **The SiteSucker manual leaves several points open:**
  - how "newer" is decided
  - how redirects are named and scoped
  - whether plain URL matching is case-sensitive
  - how domains such as `example.co.uk` are handled
  - whether passwords or cookies are saved in documents
  - the choices in several pop-up menus
- **Three OS behaviours need a prototype:** Windows logged-off tasks making HTTPS requests, a macOS LaunchAgent writing to a chosen folder after the program is updated, and catch-up after a Mac was powered off.
- **"None found" is not proof of absence.** This applies to a cross-platform timer library, routine support in the tools checked, and an official GitHub Action for SiteOne or HTTrack. The GitHub Marketplace was not searched.
