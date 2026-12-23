# Scheduling, services, routines and version-controllable config

Checked 23-24 December 2026. Nothing was installed, executed or scheduled. Versions, licences and dates come from the GitHub API and the crates.io / npm / PyPI registries on that date. Source files marked "source" were read directly on the default branch.

## 1. Which native mechanism does each OS offer for schedule / startup / login / service, and what are the gotchas?

### Takeaway
Every OS can cover all four needs without a third-party scheduler, but the three behave differently on missed runs, logged-out users and file access. The one portable pattern is: the OS entry only launches `app run <routine>`, and the app itself owns locking, timeouts, catch-up and history.

### Cited Findings

**Mapping (what to use for what)**

| Need | Linux (systemd) | macOS (launchd) | Windows |
|---|---|---|---|
| Schedule | `.timer` with `OnCalendar=` | `StartCalendarInterval` | Task Scheduler time trigger |
| At startup | system unit, or user unit + lingering | LaunchDaemon with `RunAtLoad` | Task Scheduler boot trigger, or a service |
| At login | user unit | LaunchAgent with `RunAtLoad` | Task Scheduler logon trigger, or `Run` registry key |
| Always-on service | system or user `.service` | LaunchDaemon / LaunchAgent with `KeepAlive` | Service Control Manager |
| Needs admin | system units yes; user units no | daemon yes; agent no | boot trigger and services yes; own time-based tasks no |

**Linux / systemd**
- `Persistent=true` stores the last trigger time on disk and runs the job immediately if a run was missed while the timer was inactive (for example powered off). It only works with `OnCalendar=` and defaults to false — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- A calendar timer that elapses during sleep fires after resume; several elapses during one sleep produce one activation — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- `WakeSystem=` is generally only available in the system service manager because it needs privileges — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- `loginctl enable-linger` starts a user's manager at boot and keeps it after logout, so users who are not logged in can run long-running services — [loginctl](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)
- User units (`~/.config/systemd/user/`) need no sudo and run only while logged on unless lingering is enabled; a system unit with `User=` runs any time but needs root to install — [resticprofile systemd docs](https://creativeprojects.github.io/resticprofile/schedules/systemd/index.html)
- PATH gotcha: the system manager uses a built-in `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin`; the user manager's path may differ by distribution — [systemd.exec](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html)

**macOS / launchd**
- A daemon is system-wide; an agent runs per user. Running as a LaunchAgent (or per-user XPC service) is "the only way to run a process with a complete identity of that user" — launchd(8) man page, read locally on macOS (Darwin 27.3)
- Asleep: a `StartCalendarInterval` job runs at next wake, and multiple missed intervals are coalesced into one. `StartInterval` firings during sleep are missed — [launchd.plist(5) mirror](https://keith.github.io/xcode-man-pages/launchd.plist.5.html)
- Powered off: the job "does not execute until the next designated time occurs". So launchd has no equivalent of systemd's `Persistent=` — [Apple, Scheduling Timed Jobs (archived guide)](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html)
- If both `Day` and `Weekday` are set, the job starts when either matches (same as cron) — [launchd.plist(5) mirror](https://keith.github.io/xcode-man-pages/launchd.plist.5.html)
- `RunAtLoad` launches once when the job is loaded; Apple's man page says it "should be avoided" because speculative launches slow boot and login — [launchd.plist(5) mirror](https://keith.github.io/xcode-man-pages/launchd.plist.5.html)
- Since macOS 13, `SMAppService` is the API for login items, agents and daemons, but only for helper executables "that live inside an app's main bundle" — [Apple SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice)
- A LaunchDaemon registered through `SMAppService` is not started until an admin approves it in System Settings; agents may start immediately; a user can revoke consent later (`requiresApproval`) — [Apple register()](https://developer.apple.com/documentation/servicemanagement/smappservice/register())
- Registered items are listed in System Settings > General > Login Items. On macOS 26 or later, background tasks started by an app that stay active after the user quits the app trigger an allow / not-allow prompt — [Apple Platform Deployment](https://support.apple.com/guide/deployment/manage-login-items-background-tasks-mac-depdca572563/web)
- A plain plist should set `AssociatedBundleIdentifiers` so that the Login Items UI attributes it to the app — [launchd.plist(5) mirror](https://keith.github.io/xcode-man-pages/launchd.plist.5.html)
- Privacy: jobs managed by launchd are subject to macOS user privacy protections; naming privacy-sensitive folders in the plist "may prevent the job from running" — [launchd.plist(5) mirror](https://keith.github.io/xcode-man-pages/launchd.plist.5.html)
- After granting folder access the job works "until you update" the binary, per resticprofile's experience — [resticprofile launchd docs](https://creativeprojects.github.io/resticprofile/schedules/launchd/index.html)
- Local network: daemons, root programs and tools run from Terminal are exempt from the Local Network prompt, but LaunchAgents are not. Mirroring an intranet or NAS site can therefore work in Terminal and fail when scheduled — [Apple TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy); same symptom ("no route to host") in [resticprofile docs](https://creativeprojects.github.io/resticprofile/schedules/launchd/index.html)
- Keychain: a launchd daemon cannot use the data protection keychain; its search list has only the System keychain, not the user's login keychain — [Apple TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)

**Windows**
- "Only a member of the Administrators group can create a task with a boot trigger" — [BootTrigger](https://learn.microsoft.com/en-us/windows/win32/taskschd/boottrigger)
- A non-admin can register a task under their own account without a password when using the S4U or interactive logon type — [Security Contexts for Tasks](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks)
- S4U ("run whether logged on or not", no stored password) has no access to the network or to encrypted files. The interactive-token type runs only in an existing session — [Principal.LogonType](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype)
- S4U and password tasks need the "log on as batch" right, which Administrators and Backup Operators have by default — [Security Contexts for Tasks](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks)
- Missed runs are not caught up by default (`StartWhenAvailable` = false); when enabled the late start is delayed, 10 minutes by default — [StartWhenAvailable](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable)
- Defaults that would break a long crawl: tasks do not start on battery, stop when switching to battery, and ignore a new instance while one runs — [settingsType schema](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-settingstype-complextype); tasks are stopped after 72 hours — [ExecutionTimeLimit](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-executiontimelimit)
- All services run in session 0 and cannot directly interact with a user since Vista — [Interactive Services](https://learn.microsoft.com/en-us/windows/win32/services/interactive-services)
- LocalSystem is not tied to any logged-on user; `HKEY_CURRENT_USER` is the default user — [LocalSystem](https://learn.microsoft.com/en-us/windows/win32/services/localsystem-account)
- A service can run as a named user, but SCM does not maintain the password: if it expires, the service fails to start — [Service User Accounts](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts)
- `Run` key: per-user entry runs at logon; command line limited to 260 characters; no guarantee how promptly it runs — [Run and RunOnce](https://learn.microsoft.com/en-us/windows/win32/setupapi/run-and-runonce-registry-keys)
- Interactive-token tasks run in the foreground (a console window appears); resticprofile offers a `conhost.exe --headless` wrapper, confirmed on Windows 11 24H2 but not on Windows 10 1607 — [resticprofile schedule config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)

### Inferences
- S4U's "no network access" most likely refers to authenticated Windows network access using the user's credentials rather than outbound HTTP, but Microsoft's wording is "no access to either the network or encrypted files". This must be tested on a real machine before choosing S4U as the default for a crawler.
- On macOS, catch-up after power-off has to be done by the app: add `RunAtLoad` to the scheduled agent and let the app compare "last successful run" with "last due time", exiting at once if nothing is due.
- Default output folder should avoid `~/Documents`, `~/Desktop` and `~/Downloads` on macOS for scheduled runs, to avoid privacy prompts.
- Per-user mechanisms (user unit, LaunchAgent, logon-token task) are the right default: no admin rights, the user's own files, keychain and network identity. System-wide should be an explicit opt-in.
- A pure CLI binary cannot use `SMAppService` unless it is shipped inside an app bundle, so a CLI must write a plist and call `launchctl bootstrap`. A signed GUI bundle can switch to `SMAppService` later.

### Gaps
- Behaviour of launchd jobs that touch protected folders without a visible prompt is only described in Apple Developer Forum threads that could not be opened (bot check). Treat as unverified.
- Whether a non-admin can create a logon trigger limited to their own account was not confirmed in Microsoft's docs (the docs state the admin-only rule for boot triggers).

## 2. Built-in daemon with internal scheduler vs. OS-scheduler entries: which suits desktops, Docker and GitHub Actions?

### Takeaway
Support both, on top of one shared command. Desktops: install OS entries. Docker: run `app daemon` in the foreground with an internal scheduler. GitHub Actions: use neither; the workflow's `schedule:` calls `app run` once.

### Cited Findings
- resticprofile does the first model on all three systems: launchd on macOS, Task Scheduler on Windows, systemd on Linux with crond as fallback — [resticprofile schedules](https://creativeprojects.github.io/resticprofile/schedules/index.html)
- For containers resticprofile cannot use its native model; its docs write a crontab and run supercronic — [resticprofile in containers](https://creativeprojects.github.io/resticprofile/schedules/non-root-schedule-in-container/index.html)
- Dagu does the second model: one long-running process owns `schedule:`. Slots that pass while no scheduler runs are not run unless `catchup_window` replays them — [Dagu scheduling](https://docs.dagu.sh/writing-workflows/scheduling)
- Dagu's installers register that daemon as a systemd unit, a LaunchAgent or a Windows service — [Dagu installation](https://docs.dagu.sh/getting-started/installation/)

**Docker**
- `docker stop` sends SIGTERM to the main process, then SIGKILL after a grace period — [docker stop](https://docs.docker.com/reference/cli/docker/container/stop/)
- `--init` inserts a small init process that reaps children, for main processes that do not handle that themselves — [Docker multi-process docs](https://docs.docker.com/engine/containers/multi-service_container/)
- Restart policies (`unless-stopped`, `always`) replace run-at-startup in containers; Docker advises against combining them with host process managers — [Docker restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/)
- Behaviours worth copying from supercronic: keeps the container's environment for jobs, logs to stdout/stderr, graceful shutdown on SIGTERM, reload on SIGUSR2 or file change, no overlapping runs by default, `-test` to validate config — [supercronic README](https://github.com/aptible/supercronic)

**GitHub Actions**
- `schedule` can be delayed at high load (start of every hour is worst) and "some queued jobs may be dropped"; shortest interval 5 minutes; runs only from the default branch; disabled in public repos after 60 days without activity — [GitHub: schedule event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- An IANA `timezone:` field next to `cron:` is now supported; UTC is the default. `@daily`, `@reboot` etc. are not supported — [GitHub: schedule event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- Job limit 6 hours on GitHub-hosted runners, 5 days on self-hosted; workflow run limit 35 days — [Actions limits](https://docs.github.com/en/actions/reference/limits)
- Cache: entries not accessed for over 7 days are removed; 10 GB per repository by default, extra is billed — [Dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)
- Artifacts are kept 90 days by default (1-90 for public, 1-400 for private repos) — [Retention settings](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization)
- Committing results: files over 100 MB are blocked, pushes over 2 GB are blocked, 10 GB on-disk recommended maximum, 3,000 entries per directory recommended maximum — [Repository limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits)
- Pushes made with `GITHUB_TOKEN` do not start other workflows and do not trigger a GitHub Pages build — [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
- `concurrency` groups prevent overlapping runs — [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency)

### Inferences

| | OS-scheduler entries | Built-in daemon |
|---|---|---|
| Idle cost | none | one process always running |
| Survives app crash / upgrade | yes | needs a supervisor |
| Missed runs | differs per OS | uniform, app-controlled |
| Overlap, history, per-routine locks | app must do it | app must do it |
| Schedule expressiveness | lowest common denominator | anything, including time zones |
| Config edits take effect | only after re-install (`schedule sync`) | on reload |
| Docker | poor fit (no init system) | natural fit |
| Main cost | three back ends to write and test | one scheduler, plus service install |

- Order of work: (1) `run`, (2) `daemon`, (3) `schedule install/status/remove` for the OS back ends. `daemon` + "install the daemon as a service or login item" already satisfies all four user requirements on all systems, and the native back ends can follow.
- In CI the state needed for incremental updates (ETags, hashes) can live in the cache, but the cache is evictable, so the crawl must also be correct from an empty state.
- The app should give scheduled GitHub runs a non-zero minute in any generated example, because of the top-of-hour delays.

### Gaps
- No measured figures for typical GitHub schedule delay were collected.

## 3. Which libraries can be reused?

### Takeaway
No single library covers services, login items and timers on all three systems in any language. Go has the best service library (kardianos/service) but it has no timers; the timer back ends must be written (three small templates), with resticprofile as a design reference only because it is GPL-3.0.

### Cited Findings

Status on 23-24 December 2026:

| Library | Licence | Latest release | Last commit | Does | Does not |
|---|---|---|---|---|---|
| [kardianos/service](https://github.com/kardianos/service) (Go) | Zlib | v1.3.0, Jul 2026 (tag) | Aug 2026 | Install/run service: Windows SCM, systemd/Upstart/SysV/OpenRC, launchd; `UserService` for POSIX; custom unit templates | No timers. `UserService` is not used by the Windows back end (source) |
| [go-co-op/gocron](https://github.com/go-co-op/gocron) v2 (Go) | MIT | v2.23.2, Nov 2026 | Dec 2026 | In-process cron, daily/weekly/monthly, one-time; singleton mode; event listeners | No persistence or catch-up mentioned in README |
| [robfig/cron](https://github.com/robfig/cron) (Go) | MIT | v3.0.1, Jan 2020 | Jan 2021 | Cron parsing and in-process schedule, time zones | Effectively unmaintained: 177 open issues |
| [service-manager](https://github.com/chipsenkbeil/service-manager-rs) (Rust) | MIT OR Apache-2.0 | 0.11.0, Feb 2026 | Nov 2026 | sc.exe, WinSW, launchd, systemd, OpenRC, rc.d; user level for systemd and launchd; restart policy | No timers; pre-1.0 with breaking changes |
| [windows-service](https://github.com/mullvad/windows-service-rs) (Rust) | MIT OR Apache-2.0 | 0.8.1, May 2026 | Jul 2026 | Makes a Rust program a real Windows service | Windows only |
| [tokio-cron-scheduler](https://github.com/mvniekerk/tokio-cron-scheduler) (Rust) | MIT/Apache-2.0 | 0.15.1, Oct 2025 | Oct 2025 | In-process cron; optional PostgreSQL/NATS persistence; time zones | No commits for 14 months |
| [auto-launch](https://github.com/zzzgydi/auto-launch) (Rust) | MIT | 0.6.1, Dec 2026 | Dec 2026 | Login items: Windows `Run` keys, macOS LaunchAgent / AppleScript / SMAppService, Linux XDG autostart or systemd user | No services, no schedules |
| [node-windows](https://github.com/coreybutler/node-windows) (Node) | MIT, bundles third-party binaries | 1.0.0-beta.8, Aug 2022 | Oct 2024 | Windows service via winsw wrapper | Stale; siblings node-mac (2020) and node-linux (2019) older still |
| [node-schedule](https://github.com/node-schedule/node-schedule) (Node) | MIT | 2.1.2, Oct 2026 | Oct 2026 | In-process cron-like jobs | Jobs exist only while the script runs |
| [croner](https://github.com/Hexagon/croner) (Node/Deno/Bun) | MIT | 11.2.0, Dec 2026 | Dec 2026 | Zero dependencies, time zones, overrun protection, validation | No persistence |
| [APScheduler](https://github.com/agronholm/apscheduler) (Python) | MIT | 3.11.4, Dec 2026 | Dec 2026 | Persistent job stores, `misfire_grace_time`, coalescing, `max_instances` | No OS integration; 4.x still alpha (4.0.0a6, Apr 2025) |
| [WinSW](https://github.com/winsw/winsw) (tool) | MIT | v2.15.0, Dec 2026 | Dec 2026 | Wraps any program as a Windows service, XML config | Windows only |

(Figures: GitHub API, [crates.io](https://crates.io), [npm](https://www.npmjs.com), [PyPI](https://pypi.org/project/APScheduler/).)

- kardianos/service: `KeepAlive` defaults to true, `RunAtLoad` to false, systemd `Restart` to `always` with a 120-second wait; launchd paths are `~/Library/LaunchAgents` or `/Library/LaunchDaemons` — [service.go](https://github.com/kardianos/service/blob/master/service.go), [service_systemd_linux.go](https://github.com/kardianos/service/blob/master/service_systemd_linux.go)
- Its custom templates no longer use Go's text/template syntax; older snippets found online will fail — [service.go](https://github.com/kardianos/service/blob/master/service.go)
- APScheduler documents the misfire and coalescing model clearly; good wording to copy for our `missed:` option — [APScheduler 3.x user guide source](https://github.com/agronholm/apscheduler/blob/3.x/docs/userguide.rst)

### Inferences
- Go: kardianos/service + gocron + own timer back ends. Rust: service-manager + windows-service + auto-launch + a cron parser. Node and Python: good in-process schedulers but weak or stale service installation, which is a real point against them for this requirement.
- robfig/cron still works as a cron-expression parser (Ofelia uses its format), but should not be chosen for new scheduling code when gocron is active.

### Gaps
- A web search found no permissively licensed cross-platform library for timers across systemd, launchd and Task Scheduler. Absence is not proven.

## 4. Which reference projects should we model on? (resticprofile and Dagu in detail)

### Takeaway
Use resticprofile as the model for scheduling and OS integration, and Dagu's `chain` mode as the model for routine steps. Both are GPL-3.0, so take the design, not the code, unless our app is GPL too. Dagu's JSON Schemas and examples are MIT and can be reused.

### Cited Findings

**resticprofile** — GPL-3.0, v0.35.0 (20 Nov 2026), Go, 1.5k stars — [repo](https://github.com/creativeprojects/resticprofile)
- Wraps the restic CLI: named profiles in TOML, YAML, HCL or JSON, with `schedule` as a property of the profile — [schedule config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)
- One schedule syntax everywhere: systemd `OnCalendar`, translated for launchd and Task Scheduler. Dividers (`/`), `~` and time zones are not supported on macOS and Windows — [schedule config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)
- Permission model of three values: `system`, `user` (runs when logged off; asks for the Windows password; needs sudo on Linux) and `user_logged_on` (no password, no sudo) — [schedule config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)
- Commands: `schedule`, `unschedule`, `status`, `run-schedule job@profile`, with `--all`. The OS entry calls `run-schedule`, so the same command can be tested by hand — [schedule commands](https://creativeprojects.github.io/resticprofile/schedules/commands/index.html)
- Since v0.30.0 it tracks installed state so that deleted or renamed profiles are cleaned up — [schedule commands](https://creativeprojects.github.io/resticprofile/schedules/commands/index.html)
- Code shape: a small `Handler` interface (`CreateJob`, `RemoveJob`, `DisplayJobStatus`, `Scheduled`, `DetectSchedulePermission`, …) with one implementation per scheduler — [handler.go](https://github.com/creativeprojects/resticprofile/blob/master/schedule/handler.go)
- How it installs: writes a plist and runs `launchctl bootstrap`; writes `.service`/`.timer` files with `Persistent=true`; generates task XML and runs `schtasks /create /xml` — [handler_darwin.go](https://github.com/creativeprojects/resticprofile/blob/master/schedule/handler_darwin.go), [generate.go](https://github.com/creativeprojects/resticprofile/blob/master/systemd/generate.go), [schtasks.go](https://github.com/creativeprojects/resticprofile/blob/master/schtasks/schtasks.go)
- Environment: captures the current PATH into the plist at install time and keeps the plist (mode 0600) and the systemd environment file readable by the owner only, because they can hold secrets — [handler_darwin.go](https://github.com/creativeprojects/resticprofile/blob/master/schedule/handler_darwin.go), [generate.go](https://github.com/creativeprojects/resticprofile/blob/master/systemd/generate.go)
- Locks: a lock file per profile, `lock-mode` (default / fail / ignore), `lock-wait`, and stale-lock removal by checking the recorded PID — [locks](https://creativeprojects.github.io/resticprofile/usage/locks/index.html)
- Hooks: `run-before`, `run-after`, `run-after-fail`, `run-finally`, with `ERROR_MESSAGE`, `ERROR_EXIT_CODE`, `ERROR_STDERR` in the environment — [run hooks](https://creativeprojects.github.io/resticprofile/configuration/run_hooks/index.html)
- Groups: an ordered list of profiles run one after another, with `continue-on-error`; config format v2 can schedule the group — [configuration v2](https://creativeprojects.github.io/resticprofile/configuration/v2/index.html)
- Limits for us: a group is only a list of profiles, so a shell command in between has to be attached as a hook; schedules cover calendar times, with no startup or login trigger documented — [schedule config](https://creativeprojects.github.io/resticprofile/schedules/configuration/index.html)
- Windows lesson: running the schedule command can make Windows treat the unsigned exe as a threat and delete it, so code signing matters — [Task Scheduler page](https://creativeprojects.github.io/resticprofile/schedules/task_scheduler/index.html)
- Docs/source difference: the docs say catch-up (`schedule-start-when-available`) works only on Windows, while the systemd template always sets `Persistent=true`, so systemd catches up as well.

**Dagu** — GPL-3.0-or-later, v2.31.1 (20 Dec 2026), Go, 4.9k stars, now at `dagucloud/dagu` — [repo](https://github.com/dagucloud/dagu)
- Single binary, no database, file-based state; Linux, macOS, Windows; optional web UI — [README](https://github.com/dagucloud/dagu)
- `type: chain` runs steps in file order; a nested list inside `steps` runs in parallel; `type: graph` (default) orders by `depends` — [YAML spec](https://docs.dagu.sh/writing-workflows/yaml-specification)
- Step features: `continue_on`, `retry_policy` (limit, interval, backoff, exit codes), `repeat_policy`, `preconditions`, `timeout_sec`, `env`, `working_dir`, `signal_on_stop`, sub-workflows — [DAG JSON Schema](https://github.com/dagucloud/dagu/blob/main/internal/cmn/schema/dag.schema.json)
- Lifecycle hooks `handler_on`: init, success, failure, abort, wait, exit. Built-in actions include `wait.duration`, `wait.until`, `http.request`, `mail.send`. History kept 30 days by default — [YAML spec](https://docs.dagu.sh/writing-workflows/yaml-specification)
- Missed runs: `catchup_window` (off by default) and `overlap_policy` of `skip` / `all` / `latest`, applied to replayed slots — [scheduling](https://docs.dagu.sh/writing-workflows/scheduling)
- No `@reboot` or login trigger is mentioned; run-at-startup means running the Dagu service — [scheduling](https://docs.dagu.sh/writing-workflows/scheduling)
- Licence: importing the Go package makes the whole product GPL; running the `dagu` program separately does not. `schemas/`, `examples/` and the OpenAPI file are MIT — [LICENSING.md](https://github.com/dagucloud/dagu/blob/main/LICENSING.md)

**Others**

| Project | Licence, latest | Sequence | Schedule | What to borrow |
|---|---|---|---|---|
| [Task](https://taskfile.dev/docs/reference/schema) | MIT, v3.55.0 (Dec 2026) | `cmds` in order, `deps` in parallel | None | `defer` cleanup, `ignore_error`, per-command `timeout` (exit code 124), `platforms`, `preconditions` |
| [just](https://github.com/casey/just) | CC0-1.0, 1.60.0 (Dec 2026) | Recipe dependencies, `[parallel]` | None | Per-OS attributes; own file format, not YAML |
| [Ofelia](https://github.com/mcuadros/ofelia) | MIT, v0.3.23 (Nov 2026) | None | Cron, daemon | `no-overlap`, "only on error" notifications; INI or Docker labels |
| [supercronic](https://github.com/aptible/supercronic) | MIT, v0.2.52 (Nov 2026) | None | Crontab, foreground | Container behaviour (see section 2) |
| [Kestra](https://github.com/kestra-io/kestra) | Apache-2.0, v2.1.2 (Dec 2026) | YAML flows | Cron with time zone | `recoverMissedSchedules: ALL / LAST / NONE`, no overlap by default ([docs](https://kestra.io/docs/workflow-components/triggers/schedule-trigger)); a server platform, too heavy to embed |
| [Backrest](https://github.com/garethgeorge/backrest) | GPL-3.0, v1.15.1 (Dec 2026) | None | Cron, daemon + web UI | Hook error policies `IGNORE` / `CANCEL` / `FATAL` ([hooks](https://garethgeorge.github.io/backrest/docs/hooks)) |
| [rclone](https://rclone.org/install/#autostart) | MIT, v1.76.1 (Dec 2026) | None | None; docs point to OS tools and NSSM/WinSW | Shows the support burden of leaving scheduling to users |
| [Watchtower](https://github.com/containrrr/watchtower) | Apache-2.0, archived | Lifecycle hooks | Daemon | Nothing essential; "no longer maintained" |
| [GitHub Actions syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) | n/a | `steps` in order | `on.schedule` | Familiar names: `steps`, `run`, `env`, `if`, `continue-on-error`, `timeout-minutes`, `concurrency` |

### Inferences
- Best fit: resticprofile's surface (profiles, permission values, `schedule/unschedule/status`, `run-schedule`, locks) plus Dagu chain steps, written with GitHub Actions-like key names that users already know.
- Do not embed or require Dagu: it is a full orchestration server, and importing it forces GPL. Advanced users can still call our CLI from Dagu, Kestra or cron.

### Gaps
- resticprofile and Dagu were assessed from docs and source only, not by running them.

## 5. Which config format?

### Takeaway
YAML (1.2 rules), with a published JSON Schema and single-quoted regexes. TOML is the runner-up and becomes the better choice only if the app is written in Rust and the GUI must edit files in place.

### Cited Findings

| | Regex without double escaping | Comments | Nested ordered steps | Schema / editor | Comment-preserving edits |
|---|---|---|---|---|---|
| YAML | Yes, in single quotes | Yes | Best | Strong | JS good, Go good, Rust young |
| TOML | Yes, in single quotes | Yes | Verbose (`[[a.b.steps]]`) | Good | Rust excellent |
| JSON | No | No | OK | Strong | n/a |
| JSONC / JSON5 | No (JSONC) | Yes | OK | Good | Depends on library |
| KDL | Raw strings | Yes | Good | Weak | Limited ecosystem |
| Pkl | Raw strings | Yes | Good | Own tooling | Needs Pkl evaluator |

- YAML: escapes are interpreted only in double-quoted scalars; single quotes are "useful when escaping is not needed" — [YAML 1.2.2](https://yaml.org/spec/1.2.2/)
- Tested locally: `"\.zip$"` in double quotes is a parse error in both YAML and TOML, so the mistake fails loudly instead of changing the rule. Single quotes work in both.
- YAML 1.2 core schema treats only `true/false` variants as booleans — [YAML 1.2.2](https://yaml.org/spec/1.2.2/). Tested locally: a YAML 1.1 parser (PyYAML) turns the key `on:` into `true` and `no` into `false`, so avoid a key called `on` and use a 1.2 parser with strict typing.
- TOML literal strings have no escaping at all — [TOML 1.0](https://toml.io/en/v1.0.0). TOML 1.1 (18 Dec 2025) allows multi-line inline tables with trailing commas, which makes step lists more bearable, but parsers must support 1.1 — [TOML changelog](https://github.com/toml-lang/toml/blob/main/CHANGELOG.md)
- Editor support: the YAML language server takes `# yaml-language-server: $schema=…` at the top of a file, with relative paths allowed — [yaml-language-server](https://github.com/redhat-developer/yaml-language-server). resticprofile uses the same for YAML and `#:schema` for TOML — [resticprofile JSON schema](https://creativeprojects.github.io/resticprofile/configuration/jsonschema/index.html)
- Includes and inheritance: resticprofile has `includes: ["profiles.d/*.yaml"]`, `inherit: base` and mixins, plus a `show` command that prints the merged result — [includes](https://creativeprojects.github.io/resticprofile/configuration/include/index.html), [inheritance](https://creativeprojects.github.io/resticprofile/configuration/inheritance/index.html)
- Round-trip editing:
  - JS: [eemeli/yaml](https://github.com/eemeli/yaml) (ISC, 2.9.1, Sep 2026) parses, modifies and writes comments and blank lines
  - Go: [yaml/go-yaml v4](https://github.com/yaml/go-yaml) (Apache-2.0, 4.0.0 stable, Nov 2026), maintained by the YAML organisation, retains comments and styles but not byte-for-byte. The old `go-yaml/yaml` (`gopkg.in/yaml.v3`) is archived. [goccy/go-yaml](https://github.com/goccy/go-yaml) (MIT, 1.19.2, Jan 2026) also supports reversible edits
  - Rust: [yaml-edit](https://github.com/jelmer/yaml-edit) (Apache-2.0, 0.3.6, Oct 2026) is lossless but pre-1.0; `serde_yaml` is deprecated; [serde-saphyr](https://github.com/bourumir-wyngs/serde-saphyr) 3.1.0 (Dec 2026) is an active reader
  - TOML in Rust: [toml_edit](https://docs.rs/toml_edit) (0.25.22, Dec 2026) preserves comments, spaces and order
- Secrets: [go-keyring](https://github.com/zalando/go-keyring) (MIT, 0.2.9, Dec 2026) covers macOS Keychain, Windows and Linux Secret Service over D-Bus. The Linux back end needs D-Bus, so it will not work in most containers or CI.

### Inferences
- Secrets: allow only references in config (`${env:NAME}`, `${keychain:NAME}`, `${file:/run/secrets/x}`), and refuse to save plain passwords from the GUI. Env vars are the baseline because keychains are unavailable in Docker, CI and system daemons.
- KDL and Pkl are attractive but would cost users a new language and weaker tooling; not worth it for this audience. (Pkl ships native executables — [Pkl CLI](https://pkl-lang.org/main/current/pkl-cli/index.html) — so it could generate our YAML for power users.)
- Keep run state (history, ETags, locks) out of the config file, so that Git diffs only show intent.
- Provide `config validate` and `config show --resolved`.

### Gaps
- The table cells for KDL, Pkl and JSONC rest on general format knowledge rather than a checked source for each cell.

## 6. Which routine semantics are worth supporting, and who supports them?

### Takeaway
Start with a sequential step list, four step types, stop-on-failure by default, `finally`, timeouts, retries and named locks. Leave general DAGs out.

### Cited Findings

| Feature | resticprofile | Dagu | Task | GitHub Actions | v1 for us |
|---|---|---|---|---|---|
| Ordered steps | Group of profiles | `type: chain` | `cmds` | `steps` | Yes |
| Shell command between | Via hooks | `run` | Yes | `run` | Yes |
| Wait / notify step | HTTP hooks | `wait.*`, `mail.send`, `http.request` | No | No | Yes |
| On failure | `continue-on-error` | `continue_on` | `ignore_error` | `continue-on-error` | Yes |
| Always-run cleanup | `run-finally` | `handler_on.exit` | `defer` | `if: always()` | Yes |
| Conditions | Not found | `preconditions` | `if`, `preconditions`, `status` | `if` | Small set |
| Timeout | Not found | Per step and run | Per command | `timeout-minutes` | Yes |
| Retry | Lock retry only | Limit, backoff, exit codes | None | None built in | Yes |
| Parallel | No | Nested list, DAG | `deps` | Jobs | Later |
| Overlap lock | Lock file, wait, stale check | Queues, `overlap_policy` | No | `concurrency` | Yes |
| Run history | [JSON status file](https://creativeprojects.github.io/resticprofile/monitoring/status/index.html), latest run only | Files, 30 days | No | Yes | Yes |

Sources: [resticprofile hooks](https://creativeprojects.github.io/resticprofile/configuration/run_hooks/index.html), [locks](https://creativeprojects.github.io/resticprofile/usage/locks/index.html), [groups](https://creativeprojects.github.io/resticprofile/configuration/v2/index.html); [Dagu YAML spec](https://docs.dagu.sh/writing-workflows/yaml-specification); [Task schema](https://taskfile.dev/docs/reference/schema), [Task errors](https://taskfile.dev/docs/guide/errors-and-cleanup); [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).

### Inferences (recommended behaviour)
- **Steps:** `mirror`, `run`, `wait`, `notify`. Later: `routine` (call another routine), `parallel`.
- **Failure:** stop at the first failed step, run `finally`, exit non-zero. `continue_on_error: true` per step.
- **Mirror result:** separate "completed", "completed with some broken pages" and "failed". Broken links are normal on the web and must not stop a routine by default; let the user set a threshold.
- **Exit codes:** documented and stable, e.g. 0 ok, 1 failed, 2 invalid config, 3 finished with page errors, 4 lock not acquired, 124 timeout (matches Task and GNU timeout), 130 cancelled.
- **Locks:** one automatic lock per output folder plus optional named locks; store PID and start time; `lock_wait`; detect stale locks. Keep them inside the app because launchd, systemd, Task Scheduler and manual runs do not know about each other.
- **Missed runs:** `skip` or `run_once` (never replay every slot; a mirror only needs the latest state).
- **Environment for `run` steps:** `MIRROR_ROUTINE`, `MIRROR_RUN_ID`, `MIRROR_PREV_STATUS`, `MIRROR_OUTPUT_DIR`, `MIRROR_CHANGED_COUNT`, `MIRROR_ERROR`. Show the resolved PATH in `doctor`, since scheduled PATH differs from the terminal.
- **Shell:** `sh` on Unix, PowerShell on Windows, overridable per step, with a `platforms:` filter for cross-platform configs.
- **Security:** a config can run arbitrary commands, so opening a downloaded project in the GUI must ask before running its `run` steps, and system-level schedules should refuse config files that non-admins can write.
- **History:** one JSON record plus log per run in the app's state folder, with retention by count and age.

### Gaps
- "Not found" means not found in the pages read, not proven absent.

## 7. Recommendation and config sketch

### Takeaway
One YAML project file → one `run` command → three thin ways to trigger it: OS scheduler on desktops, `daemon` in Docker, the workflow's own schedule in GitHub Actions.

### Cited Findings
- The two ideas combined here are resticprofile's native scheduling with a testable `run-schedule` command — [commands](https://creativeprojects.github.io/resticprofile/schedules/commands/index.html) — and Dagu's sequential steps — [YAML spec](https://docs.dagu.sh/writing-workflows/yaml-specification)

### Inferences

Illustrative config (parsed successfully as YAML and all regexes compiled; the key names are proposals, not an existing format):

```yaml
# yaml-language-server: $schema=https://example.com/schema/v1.json
version: 1

include:
  - ./shared/*.yaml

defaults:
  mirror:
    user_agent: "ExampleMirror/1.0"
    max_connections: 4
    delay: 500ms

projects:
  docs:
    start_urls:
      - https://docs.example.com/
    output: ./mirrors/docs
    max_depth: 6
    rules:                       # evaluated top to bottom, first match wins
      - exclude: '\.(zip|dmg|iso)(\?.*)?$'
      - exclude: '/login\b'
      - include: '^https://docs\.example\.com/'
    auth:
      username: ${env:DOCS_USER}
      password: ${keychain:docs-password}

  blog:
    start_urls: [https://blog.example.com/]
    output: ./mirrors/blog

routines:
  nightly:
    lock: mirrors                # shared lock name; other routines using it wait
    lock_wait: 30m
    timeout: 4h
    on_failure: stop             # stop | continue
    env:
      ARCHIVE_DIR: ./archive
    steps:
      - id: docs
        mirror: docs
        retry: { attempts: 3, delay: 5m, backoff: 2 }
      - id: snapshot
        run: ./scripts/snapshot.sh   # shell command in between
        timeout: 10m
        if: docs.changed
      - wait: 2m
      - id: blog
        mirror: blog
        continue_on_error: true
    finally:
      - notify: desktop
        when: failure

schedules:
  nightly-3am:
    routine: nightly
    cron: "17 3 * * *"
    missed: run_once             # skip | run_once
    run_as: user                 # user | user_background | system
  at-login:
    routine: nightly
    trigger: login               # login | startup
    delay: 5m
```

Command surface: `app run <routine|project>`, `app schedule install|status|remove|sync`, `app daemon`, `app service install|remove`, `app config validate|show`.

- **Schedule syntax:** five-field cron, because users, Docker and GitHub Actions already use it. Add `trigger: login|startup`, which cron cannot express portably. Reject at install time any expression the chosen OS back end cannot represent, and offer `app daemon` instead. Per-schedule time zones only in daemon mode, since resticprofile found them unsupported on macOS and Windows native schedulers.
- **`run_as` mapping:** `user` = user unit / LaunchAgent / interactive-token task (default); `user_background` = lingering or `User=` unit / Background-session agent / password or S4U task; `system` = system unit / LaunchDaemon / SYSTEM task.
- **Windows task defaults to override:** battery rules off, `ExecutionTimeLimit` equal to the routine's timeout, `StartWhenAvailable` on when `missed: run_once`.
- **Make the scheduled PATH visible:** record the PATH at install time (as resticprofile does) and print it in `schedule status`.

### Gaps
- Main items to prototype before committing: Windows S4U tasks doing outbound HTTPS; a macOS LaunchAgent writing to a chosen folder after a binary update; catch-up after power-off on macOS.
