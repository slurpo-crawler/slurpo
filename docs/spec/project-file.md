# Project file, version 1

This is the specification of `slurpo.yaml`, the file that describes a Slurpo project. It lists every key of format version 1, its type, its default and how the layers of settings are merged. Section 5 of `docs/plan.md` is the outline; where the two disagree, fix both in the same change.

The code that enforces this document is `src/core/config/`. The JSON Schema that editors use, `schema/project-v1.json`, is generated from that code.

## Contents

1. Rules of the format
2. Value types
3. Top-level keys
4. Files pulled in with `include`
5. Site settings
6. How site settings are merged
7. Tools
8. Routines and steps
9. Schedules
10. Secret references
11. Checks across keys
12. Keys that are valid but not built yet
13. The resolved form
14. Provisional parts

## 1. Rules of the format

- The project file is named `slurpo.yaml` and is written in YAML 1.2. The folder that holds it is the project folder.
- `version: 1` is required. A newer Slurpo reads older versions. An older Slurpo refuses a newer one with exit code 2.
- An unknown key is an error. So is a key written twice in one map. `slurpo validate` reports the file, line and column and never ignores a key silently.
- A key that is valid here but whose feature is not built yet is accepted with a notice (section 12).
- The file holds no secrets. Passwords and tokens are references (section 10).
- The file holds no state. History, validators, locks and resume data live in the state folder.
- No key is named `on`, `yes`, `no` or `off`, which older YAML parsers read as true or false.
- YAML anchors and aliases work, but `presets` are the supported way to share settings. Merge keys (`<<`) are not supported.
- An empty value (`key:` with nothing after it) is an error, not "use the default". Leave the key out to get the default.

## 2. Value types

| Type | Written as | Notes |
|---|---|---|
| name | `docs`, `page-text`, `nightly-3am` | Lower-case letters, digits, `-` and `_`. Starts with a letter or digit. At most 63 characters. Not a reserved Windows name (`con`, `prn`, `aux`, `nul`, `com1` to `com9`, `lpt1` to `lpt9`). Names become folder names, which is why they are this strict. |
| duration | `500ms`, `30s`, `5m`, `4h`, `7d` | A whole number and one unit. `0s` is allowed. No spaces, no fractions, no combined forms such as `1h30m`. |
| size | `512B`, `20KB`, `50MB`, `2GB` | A whole number and one unit. `KB` is 1,024 bytes, `MB` is 1,024 KB, `GB` is 1,024 MB. |
| percent | `50%`, `2.5%` | From `0%` to `100%`. |
| dimensions | `1280x800` | Width `x` height in pixels, both at least 1. |
| path | `mirrors/docs`, `scripts/narrate.sh` | Uses `/` on every system. A backslash is an error. A relative path is relative to the project folder, in every file of the project. An absolute path is allowed everywhere except `include`, but it makes the project less portable. |
| URL | `https://docs.example.com/` | An absolute `http:` or `https:` URL without user name or password. |
| regex | `'/wp-(admin\|login)\b'` | JavaScript syntax, compiled with the `u` flag. It searches anywhere in the URL unless anchored with `^` and `$`. Write it in single quotes so backslashes need no doubling. For a case-insensitive part use `(?i:…)`. |
| matcher | `{ prefix: 'https://cdn.example.com/docs/' }` or `{ regex: '/chapter/' }` | A map with exactly one of `prefix` and `regex`. `prefix` matches when the URL starts with the text, compared exactly. |
| argument list | `[magick, "{input}", -thumbnail, 400x, "{output}"]` | A list of at least one string. The first item is the program. It is never passed to a shell. A program written with a `/` is a path (relative to the project folder unless absolute); otherwise it is looked up on `PATH`. |
| secret string | `${env:COPY_PASSWORD}` | A string that may contain secret references (section 10). |

In placeholders such as `{input}`, write `{{` and `}}` for literal braces. An unknown placeholder is an error.

## 3. Top-level keys

| Key | Type | Default | Meaning |
|---|---|---|---|
| `version` | the number `1` | required | Format version. Required in every file, including included ones. |
| `include` | list of paths | `[]` | More files to merge into the project (section 4). |
| `state_dir` | path | `.slurpo` | Where state lives. Only allowed in `slurpo.yaml` itself. The command-line option `--state-dir` wins over the environment variable `SLURPO_STATE_DIR`, which wins over this key. |
| `defaults` | site settings | `{}` | Values every site starts from (section 6). Takes every site key except `start_urls`, `output` and `use`. |
| `presets` | map of name to site settings | `{}` | Named groups of settings that a site pulls in with `use`. Takes every site key except `start_urls`, `output` and `use`. |
| `sites` | map of name to site settings | `{}` | The sites to mirror (section 5). |
| `tools` | map of name to tool | `{}` | Programs run on mirrored files (section 7). |
| `routines` | map of name to routine | `{}` | Ordered lists of steps (section 8). |
| `schedules` | map of name to schedule | `{}` | When routines run by themselves (section 9). |

A file with only `version: 1` is valid.

## 4. Files pulled in with `include`

`include` lets a large project be split, for example one file per site, or a presets file shared by several projects.

- Each entry is a relative path to another YAML file. Like every path it is relative to the project folder, also when it appears inside an included file. There are no wildcards.
- An included file has the same format as `slurpo.yaml` and must carry `version: 1`. It may have its own `include`. It may not have `state_dir`.
- A file may be included once. A second inclusion, or a loop, is an error.
- **Nothing is overridden between files.** Each preset, site, tool, routine and schedule name, and each key directly under `defaults`, may be defined in one file only. A second definition is an error that names both places. This keeps "where is this set?" a one-answer question and keeps git diffs local.
- The order of entries in `include` therefore has no effect on the result.
- Errors and notices name the file they are in, as a path relative to the project folder.

## 5. Site settings

These keys are valid under `sites.<name>`. All except `start_urls`, `output` and `use` are also valid under `defaults` and `presets.<name>`.

"Phase" is the build phase of `docs/plan.md` that makes the key work. Until then the key is accepted with a notice (section 12). The "Merge" column is explained in section 6.

### What to fetch and where to put it

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `use` | list of preset names | `[]` | 1 | – | Presets to apply, in this order. |
| `start_urls` | list of URLs, at least one | required | 2 | – | Where the crawl starts. Start URLs are depth 0 and are always allowed. An entry of the form `file:<path>` names a local HTML or text file of links (phase 9). |
| `output` | path | `mirrors/<site name>` | 2 | – | The folder of the browsable copy. |
| `scope` | `host`, `subdomains`, `directory`, `any`, `rules-only` | `host` | 2 | replace | Which URLs belong to the site. `host`: the start URL's host, with and without `www.`, over http and https. `subdomains`: the registrable domain and everything under it. `directory`: the start URL's folder and below. `any`: no limit; needs `max_depth` or `limits.max_files`. `rules-only`: only what `rules` include. |
| `assets` | `in-scope`, `anywhere` | `anywhere` | 2 | replace | `anywhere` also fetches files a page needs in order to display (images, stylesheets, fonts, scripts, media) from outside the scope. |
| `rules` | list of rules | `[]` | 2 | join | Each rule is a map with exactly one key, `include` or `exclude`, whose value is a matcher. Rules are read top to bottom and the first match decides. |
| `max_depth` | whole number, 0 or more | no limit | 2 | replace | The longest chain of links from a start URL. `0` fetches only the start URLs and what they need to display. |
| `limits` | map | see below | 2 | merge | |
| `limits.max_files` | whole number, 1 or more | no limit | 2 | replace | Stop adding files after this many. |
| `limits.max_file_size` | size | no limit | 2 | replace | A larger file is skipped. |
| `limits.max_error_rate` | percent | `5%` | 3 | replace | Above this share of failed URLs the run ends with exit code 3. |
| `limits.min_file_size` | size | none | 9 | replace | A smaller file is skipped. |
| `limits.min_image_size` | dimensions | none | 9 | replace | A smaller image is deleted after download. |
| `external_depth` | whole number, 0 or more | `0` | 9 | replace | How many links to follow out of the scope. `1` is SiteSucker's "Host + 1". |

How a URL is decided, in order (the full rules are in `docs/spec/urls-and-rules.md`, written in phase 2):

1. A start URL is always allowed.
2. The first matching entry of `rules` allows or blocks it.
3. A URL inside `scope` is allowed.
4. A URL that a page needs in order to display is allowed when `assets: anywhere`.
5. Anything else is blocked.

An allowed URL must still pass `robots.txt`, unless `robots: ignore`. With `robots: pages-only`, a URL fetched only because a page needs it to display (the kinds in rule 4) skips the `robots.txt` check; pages and followed links are still checked.

### How to ask

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `user_agent` | string | `Slurpo/<major>.<minor>` of the running program | 2 | replace | The `User-Agent` header. Add a link that explains your mirror, as the example does. |
| `connections` | whole number, 1 or more | `4` | 2 | replace | Open connections across the whole site. |
| `per_host` | map | see below | 2 | merge | |
| `per_host.connections` | whole number, 1 or more | `1` | 2 | replace | Open connections to one host. |
| `per_host.delay` | duration | `1s` | 2 | replace | The gap between requests to one host. A longer `Crawl-delay` or `Retry-After` from the server wins. |
| `per_host.jitter` | percent | `50%` | 2 | replace | Random variation added to the delay, as a share of it. |
| `per_host.applies_to` | list of host names | every host | 9 | replace | The hosts the delay covers. `*.example.com` covers subdomains. |
| `timeout` | duration | `60s` | 2 | replace | For one request. |
| `attempts` | whole number, 1 or more | `3` | 2 | replace | Tries per URL, counting the first. |
| `robots` | `obey`, `pages-only`, `ignore` | `obey` | 2 | replace | Whether `robots.txt` and robots tags are followed. `obey` applies them to every URL. `pages-only` applies them to pages and followed links, but not to a file fetched only because a page needs it to display. `ignore` applies them to nothing. Rules addressed to `Slurpo` by name are obeyed in every mode. |
| `nofollow` | `obey`, `ignore` | `obey` | 2 | replace | Whether `rel="nofollow"` links are skipped. |
| `proxy` | secret string holding a URL | none | 9 | replace | A proxy for this site. |
| `tls` | map | `{}` | 9 | merge | |
| `tls.ca_file` | path | none | 9 | replace | An extra certificate authority, in PEM form. |
| `tls.insecure_hosts` | list of host names | `[]` | 9 | replace | Hosts whose certificate may fail verification. |

### How to update, and naming

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `refetch` | `never`, `always`, `if-changed` | `if-changed` | 2 (`never`), 3 | replace | `never` fetches only missing files. `always` refetches everything. `if-changed` uses validators and the `revisit` ages. |
| `revisit` | map | see below | 3 | merge | How old a saved file may get before it is checked again under `refetch: if-changed`. Start URLs and sitemaps are checked on every run. |
| `revisit.pages` | duration or `never` | `7d` | 3 | replace | For HTML pages. |
| `revisit.assets` | duration or `never` | `never` | 3 | replace | For every other file. |
| `prune` | true or false | `false` | 3 | replace | Delete local files whose URLs have gone. |
| `sitemaps` | true or false | `false` | 2 | replace | Seed the crawl from the site's sitemaps. |
| `ambiguous_as_folder` | true or false | `false` | 2 | replace | Save a page URL with no extension as `name/index.html`, not `name.html`. |
| `modify` | `localize`, `none`, `delete-after-analysis` | `localize` | 2 (`localize`), 9 | replace | What happens to saved HTML and CSS. |
| `save_error_pages` | true or false | `false` | 9 | replace | Keep the body of error answers. |
| `log` | list of `errors`, `warnings`, `summary`, `media-types`, `history` | `[errors, warnings, summary]` | 3 | replace | What goes into the run log. |
| `naming` | map | see below | 9 | merge | |
| `naming.content_disposition` | `ignore`, `use` | `ignore` | 9 | replace | `use` takes file names from response headers. |
| `naming.replace` | list of replacements | `[]` | 9 | join | Path rewriting. Each row is a map with `with` (the new text) and exactly one of `text` and `regex` (what to find). All matching rows are applied in order. |
| `encoding` | string | detected | 9 | replace | A character-set label that overrides detection, for example `windows-1258`. |
| `tidy` | true or false | `false` | 9 | replace | Tidy HTML before localizing. |

### Browser rendering

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `render` | map | see below | 4 | merge | |
| `render.mode` | `http`, `browser` | `http` | 4 | replace | `browser` loads pages in a browser and saves them after scripts ran. |
| `render.only` | list of matchers | every page | 4 | replace | With `mode: browser`, the pages to load in the browser. Other pages use plain HTTP. |
| `render.viewport` | dimensions | `1280x800` | 4 | replace | The browser window size. |
| `render.save_delay` | duration | `0s` | 4 | replace | Wait this long after the page loaded before saving. |
| `render.script` | path | none | 4 | replace | A JavaScript file injected into each page. |
| `render.materialize` | list of `canvas`, `blob`, `data` | `[]` | 4 | replace | Save drawn or in-memory images as files. |
| `render.scripts` | `keep`, `remove` | `keep` | 4 | replace | Whether `<script>` elements stay in the saved page. |

### Logins

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `auth` | map | none | 2 | replace | Exactly one of the four methods below, plus `check` if wanted. |
| `auth.basic` | map with `username` and `password` | – | 2 | – | For a browser password prompt. Both are secret strings; `password` must be a reference. |
| `auth.headers` | map of header name to secret string | – | 2 | – | Extra request headers. Each value must contain a reference. |
| `auth.cookies_file` | path | – | 2 | – | A cookie file in Netscape `cookies.txt` form. |
| `auth.session` | name | – | 4 | – | A browser login captured with `slurpo login <site>` and kept in the state folder. |
| `auth.check` | map | none | 4 | – | How to tell a logged-in answer: `url` (required), `status` (a number, default `200`), `contains` and `not_contains` (strings looked for in the body). |

### Page processing

| Key | Type | Default | Phase | Merge | Meaning |
|---|---|---|---|---|---|
| `attach` | list of attach rules | `[]` | 7 | join | Links tool results into pages when localizing. Each rule has `from` (a tool name), `as` (`text-after-image`, `text-replaces-image`, `alt-text`, `audio-player` or `link`) and, for `audio-player` and `link`, `position` (`top` or `bottom`, default `top`). |
| `file_types` | map | see below | 9 | merge | |
| `file_types.mode` | `allow-all`, `allow`, `disallow` | `allow-all` | 9 | replace | Whether `groups` lists what may or may not be saved. |
| `file_types.groups` | list of `archives`, `audio`, `images`, `video`, `custom` | `[]` | 9 | replace | Media-type groups the mode applies to. |
| `file_types.custom` | list of media types | `[]` | 9 | replace | The members of the `custom` group. |
| `file_types.html` | list of media types | `[]` | 9 | replace | Extra media types read as HTML. |
| `file_types.replace` | list of corrections | `[]` | 9 | join | Each row is a matcher (`prefix` or `regex`) plus `media_type`. The first matching row sets the media type of a URL. |
| `transforms` | list of transforms | `[]` | 9 | join | Each has `action` (`substitute-early`, `substitute-late`, `extract-url`, `include-url`, `exclude-url`, `retry-if-found` or `retry-if-missing`), `regex`, and `with` (required for the two substitutions, optional for `extract-url`, not allowed otherwise). |
| `hooks` | map | `{}` | 9 | merge | |
| `hooks.before_analysis` | argument list | none | 9 | replace | A program run for each HTML file before links are read. |
| `hooks.after_analysis` | argument list | none | 9 | replace | The same, after. |
| `hooks.timeout` | duration | `30s` | 9 | replace | For one hook call. |
| `scan` | list of `comments`, `pdf` | `[]` | 9 | replace | Extra places to look for links. |
| `scan_attributes` | list of attribute names | `[]` | 9 | replace | Extra HTML attributes that hold URLs. `data-src`, `data-srcset` and `data-image` are built in. |

## 6. How site settings are merged

A site's final settings come from four layers. A later layer wins over an earlier one:

1. Slurpo's built-in defaults (the "Default" column above).
2. `defaults`.
3. Each preset named in the site's `use`, in the order written.
4. The site itself.

`slurpo config show --resolved` prints the result.

How two layers combine depends on the key. The "Merge" column says which rule applies:

| Rule | Applies to | What happens |
|---|---|---|
| replace | Single values, and lists that are one value (a set of choices such as `log` or `render.materialize`) | The later layer's value is used whole. |
| merge | Maps with fixed keys: `limits`, `per_host`, `revisit`, `render`, `naming`, `file_types`, `hooks`, `tls` | The maps are combined key by key, each key by its own rule. |
| join | Lists of rules that are read in order: `rules`, `attach`, `transforms`, `naming.replace`, `file_types.replace` | The lists are joined: entries from `defaults` first, then each preset's in `use` order, then the site's own. |
| replace (`auth`) | `auth` | Replaced whole, because it holds one method. A site that sets `auth` drops any `auth` from `defaults` or a preset, including its `check`. |

Because `rules` are joined with the site's own entries last and the first match wins, a rule from a preset cannot be overridden by the site. Use a preset for rules that should always hold.

Presets do not nest: a preset has no `use`.

## 7. Tools

Keys under `tools.<name>`. All arrive in phase 6.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `command` | argument list | – | The program to run. A tool has exactly one of `command` and `builtin`. |
| `builtin` | `text`, `screenshot`, `pdf` | – | A tool that ships with Slurpo. |
| `options` | map of name to string, number or true/false | `{}` | Settings of a built-in tool. Only with `builtin`. |
| `version_command` | argument list | none | Prints the tool's version. Its output is part of the "is this work already done?" check. Only with `command`. |
| `select` | map | every file of the input | Which files to process. All given conditions must hold. |
| `select.media_type` | list of media types | any | For example `[image/png, image/jpeg]`. |
| `select.path` | a glob, or a list of globs | any | Matched against the file's path relative to the input folder, for example `**/_generated/**`. |
| `select.url` | regex | any | Matched against the file's source URL. |
| `select.min_size`, `select.max_size` | size | none | Limits on the file's size. |
| `output` | string | required | Where a result goes, relative to `derived/<site>/<tool>/`. `{path}` is the input file's path relative to its folder, so `"{path}.txt"` puts results beside the names they came from. |
| `mode` | `each`, `batch` | `each` | One call per file, or one call with a list of files. |
| `concurrency` | whole number, 1 or more | `1` | Calls running at once. |
| `timeout` | duration | `5m` | For one call. |
| `max_items` | whole number, 1 or more | no limit | Files processed per run. The rest wait for the next run. |
| `on_error` | `fail`, `skip` | `fail` | `fail` ends the step at the first failed file. `skip` carries on, and the run ends with exit code 3 if any file failed. |

Placeholders in `command`: `{input}`, `{output}`, `{output_base}` (the output without its extension), `{output_dir}`, `{path}`, `{url}`, `{media_type}`. `version_command` takes no placeholders. `output` takes only `{path}`.

## 8. Routines and steps

Keys under `routines.<name>`. All arrive in phase 5, except `process` steps (phase 6).

| Key | Type | Default | Meaning |
|---|---|---|---|
| `steps` | list of steps, at least one | required | Run in order. The routine stops at the first failure. |
| `finally` | list of steps | `[]` | Always run afterwards, even after a failure. |
| `lock` | name | none | Routines that share a lock name never overlap. Each site also has its own lock, taken automatically. |
| `lock_wait` | duration | `0s` | How long to wait for a held lock before ending with exit code 4. |
| `timeout` | duration | no limit | For the whole routine. |
| `env` | map of variable name to secret string | `{}` | Extra environment variables for `run` steps and tools. |

### Steps

A step is a map with exactly one action key and any of the common keys.

| Action key | Value | Meaning |
|---|---|---|
| `mirror` | a site name | Crawl and localize the site. |
| `process` | a tool name | Run the tool. Needs `input`. |
| `localize` | a site name | Regenerate the site's browsable pages. |
| `run` | an argument list, or a string | Run a command. A list is run without a shell. A string is run by `sh`, or by PowerShell on Windows. |
| `wait` | duration | Pause. |

| Common key | Type | Default | Meaning |
|---|---|---|---|
| `id` | name | `step-<n>` in `steps`, `finally-<n>` in `finally`, counting from 1 | Unique within the routine. |
| `input` | a step id or a site name | required for `process`, not allowed otherwise | What the tool works on. An earlier `mirror` step means that site's mirror; an earlier `process` step means that step's results; otherwise the name is a site. Step ids are looked up first. |
| `if` | `success`, `failure`, `always`, `changed(<step id>)` | `success` in `steps`, `always` in `finally` | When the step runs. `changed(x)` runs it when the earlier step `x` changed something. |
| `timeout` | duration | no limit | For this step. |
| `retry` | map | no retry | `attempts` (tries counting the first, default `1`) and `delay` (duration between tries, default `30s`). |
| `continue_on_error` | true or false | `false` | A failure of this step does not stop the routine. |
| `platforms` | list of `linux`, `macos`, `windows` | every system | The step is skipped elsewhere. |

Placeholders in a `run` argument list: `{project_dir}`, `{run_id}`, `{routine}`, `{step}`, `{status}`. A `run` string takes no placeholders; it reads the same values from the environment variables `SLURPO_PROJECT_DIR`, `SLURPO_RUN_ID`, `SLURPO_ROUTINE`, `SLURPO_STEP` and `SLURPO_STATUS`.

## 9. Schedules

Keys under `schedules.<name>`. All arrive in phase 8.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `routine` | a routine name | required | What to run. |
| `cron` | string | – | Five fields: minute, hour, day of month, month, day of week. A schedule has exactly one of `cron` and `trigger`. |
| `trigger` | `login`, `startup` | – | Run when the user logs in or the machine starts. |
| `timezone` | an IANA zone name such as `Asia/Ho_Chi_Minh` | the system's zone | Only with `cron`. |
| `missed` | `skip`, `run_once` | `skip` | What to do about runs missed while the machine was off. Only with `cron`. |
| `delay` | duration | `0s` | Wait this long after the moment arrives. |
| `run_as` | `user`, `user_background`, `system` | `user` | Which account and session runs it. |
| `env_file` | path | none | A file of `NAME=value` lines, because scheduled runs do not see your shell's variables. |

A cron field is a list of items separated by commas. An item is `*`, a number, or a range `a-b`, and may end in a step `/n`. Months may be `jan` to `dec` and days of the week `sun` to `sat` (`0` and `7` are both Sunday). Nicknames such as `@daily` and the characters `?`, `L`, `W` and `#` are not supported.

## 10. Secret references

| Form | Meaning |
|---|---|
| `${env:NAME}` | The value of the environment variable `NAME`. |
| `${file:path}` | The content of the file, without one trailing line break. |
| `$${` | A literal `${`. |

- References are allowed only in secret strings: `auth.basic.username`, `auth.basic.password`, the values of `auth.headers`, `proxy`, and the values of a routine's `env`. In any other string, `${env:` or `${file:` is an error, so a reference is never left unexpanded by accident.
- `auth.basic.password` must be exactly one reference. Each `auth.headers` value must contain at least one. A password or token written out in the file is an error.
- A reference is resolved when a command needs the value, not when the file is loaded. `slurpo validate` checks only the syntax and works without the variables set.
- A resolved value is never printed, logged or written into a run record. `slurpo config show --resolved` prints the reference as written.
- A missing variable or file ends the command that needed it with exit code 5 and names the reference, not a value.

Later phases can add providers (an OS keychain, a Pro account) with the same `${provider:…}` shape.

## 11. Checks across keys

`slurpo validate` also checks, and reports with the line and column of the offending value:

- `use` names existing presets.
- A site with `scope: any`, after merging, has `max_depth` or `limits.max_files`.
- `attach[].from` names an existing tool.
- A `mirror` or `localize` step names an existing site, and a `process` step an existing tool.
- `input` names an earlier step of the same routine that is a `mirror` or `process` step, or a site.
- `changed(x)` names an earlier step of the same routine.
- Step ids are unique within a routine, `steps` and `finally` together.
- A schedule's `routine` exists.
- Every regex compiles, and every placeholder is known.
- Two sites do not share an `output` folder.

## 12. Keys that are valid but not built yet

Slurpo is built in phases, and the format was fixed before the features. A key that is valid here but whose feature is not built yet is never ignored silently:

- `slurpo validate` accepts the file, exits 0 and prints one "not available yet" notice per such key, naming the key, where it is used and the phase that will build it.
- `slurpo validate --strict` exits 2 when there is any such notice.
- A command that would have to act on such a key (`mirror`, `run`) exits 2.

The single list of these keys is the table in `src/core/config/not-available.ts`. A phase that builds a feature deletes its rows. When the table is empty, every key in this document works.

Some rows cover only certain values of a key. For example `refetch: never` works from phase 2 and the other two values from phase 3.

## 13. The resolved form

`slurpo config show --resolved` prints the project after loading every file and merging every layer:

- `version` and `state_dir` (as written in the file or defaulted; overrides from the command line and environment are not applied here).
- `sites`: each site with every key that has a value, including defaults. Keys without a default and without a value (for example `max_depth`) are left out. `use` is kept so the origin of settings stays visible.
- `tools`, `routines`, `schedules`: each entry with its defaults filled in, including step ids.
- `defaults` and `presets` are not printed, since they have been applied.

Values keep the form they have in the file (`500ms`, not `500`), so the output reads like a project file. With `--json` it is one JSON object on one line.

## 14. Provisional parts

These parts are specified well enough to validate today, but the phase that builds them may refine them. Any change is made here in the same commit as the code.

| Part | Phase | What may change |
|---|---|---|
| `auth.check` | 4 | Which signs of a logged-in answer are supported. |
| `auth.cookies_file` format | 2 | Whether other cookie file forms are accepted. |
| `tools.<name>.options` | 4, 6 | Each built-in tool will check its own option names. Until then any name is accepted with a string, number or true/false value. |
| `on_error` | 6 | The tool contract may add a failure threshold. |
| The shapes of `naming.replace`, `file_types`, `transforms`, `hooks`, `per_host.applies_to`, `proxy`, `tls` | 9 | Written from section 10 of the plan before SiteSucker's behaviour was checked by experiment. |
| Named user-agent presets | 9 | `user_agent` is a plain string today. |
| `revisit` kinds | 3 | Whether stylesheets count as pages or assets is settled in `docs/spec/state-store.md`. |
