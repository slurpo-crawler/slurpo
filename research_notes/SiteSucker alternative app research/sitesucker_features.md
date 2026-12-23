# SiteSucker 6.2 feature inventory (from the official manual)

**How to read this file**

- Primary source: the 32-page SiteSucker 6.2 manual (all pages read), plus the screenshots embedded in it. Supplementary: the developer's version history [Version history](https://ricks-apps.com/osx/sitesucker/history.html), product page [SiteSucker product page](https://ricks-apps.com/osx/sitesucker/index.html), App Store page [Mac App Store](https://apps.apple.com/us/app/sitesucker/id442168834?mt=12), Pro store page [FastSpring store](https://ricksapps.onfastspring.com/sitesucker-pro).
- **Class** column: `engine` = core engine behaviour, `config` = a setting/config value, `UI` = GUI-only, `automation` = scripting/scheduling/integration. Two values = both apply. These classes are this researcher's judgement, not the manual's.
- **Pro?** column: `Pro` = SiteSucker Pro only, `–` = in both editions.
- **Default** evidence codes (the manual text states few defaults, so the evidence matters):
  - **[M]** = stated in the manual text.
  - **[S]** = value visible in a manual screenshot only. Screenshots are *not* guaranteed to be factory defaults (at least two demonstrably are not: Identity and Download Using Web Views). Treat as "probable".
  - **[H]** = stated in the version history, not in the 6.2 manual.
  - **n/s** = not stated anywhere read.
- Items marked **(history)** come from the version history, not the 6.2 manual; they describe behaviour added in some version up to 6.2 and are assumed, not verified, to still hold.

## 1. What is every setting on each settings pane, its values and its default?

### Takeaway
SiteSucker 6.2 has ten settings panes (General, Log, Limit, Request, URL, Path, Webpage, File Type, Script, Video), of which only Video is Pro-only. "Local" is not a pane; it is a how-to page about local seed files. The manual text states only a handful of defaults, so most defaults below come from screenshots and need confirming in the app if exact parity matters.

### Cited Findings

#### 1.1 General pane

| # | Setting | Type / allowed values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| G1 | Delete robots.txt | on/off | Deletes robots.txt after it is read. Avoids leaving folders that hold only robots.txt (empty folders are removed). Side effect: sitemaps are then not downloaded. | on [S] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G2 | Ignore Robot Exclusions | on/off | Ignores robots.txt rules, the robots META tag and the X-Robots-Tag header. Exception: robots.txt rules aimed at SiteSucker by name are always obeyed. Manual warns against using it. | off [M] (exclusions honoured by default) | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html) |
| G3 | Ignore rel="nofollow" | on/off | Follows links marked nofollow. | off [M] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| G4 | Include Supporting Files | on/off | Downloads non-HTML files (CSS, images, fonts, JS, etc.) even when URL settings disallow them or the level limit is exceeded. For assets on CDNs/subdomains. An Exclude match still wins (see section 3). | off [M] (Suggested Settings page: by default limited to the original host) | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [SuggestedSettings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html), [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html) |
| G5 | Always Download HTML and CSS | on/off | Re-downloads HTML/CSS regardless of File Replacement. Also acts as a URL allow rule (section 3, step 5). | off [S] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G6 | Download Error Pages | on/off | Saves the server's error page when a download fails; existing error pages are always retried regardless of File Replacement; error pages are never scanned for links. Off = nothing saved on error. | off [S] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G7 | Ask For Destination | on/off | Prompts for a destination folder at download start. | off [S] | UI | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G8 | Connections | integer | Number of simultaneous connections. | 6 [S]; max 99 [H, v2.8, may have changed] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| G9 | Login Dialog | Never Display / Always Display / Display When Necessary | When to prompt for HTTP basic auth. *Never*: use recent or Keychain credentials, else skip the file; also suppresses the certificate trust prompt and refuses servers with invalid certificates. *When Necessary*: prompt unless credentials were recently entered or exactly one relevant Keychain item exists. | Display When Necessary [S] | engine, UI | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G10 | File Replacement | Never / Always / With Newer | *Never*: only fetch files not yet present. *Always*: replace local files. *With Newer*: replace only if the server copy is newer. Even with Never, HTML/CSS may be replaced in some cases, e.g. File Modification = None but the local copy was already localized. | Never [S] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [General screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/General.png) |
| G11 | File Modification | None / Localize / Delete After Analysis | *None*: content untouched, but an extension may be added to the name. *Localize*: rewrite URLs for offline browsing (section 2.3). *Delete After Analysis*: delete HTML and CSS once scanned (used for image-only grabs and link checks). | Localize [M] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| G12 | Destination Folder | folder path | Where files, logs and site folders are written. Can be changed while paused (move the files, repoint, resume). | `~/Downloads/us.sitesucker.mac.sitesucker` [M] | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |

#### 1.2 Log pane

Each document has its own log file, in the destination folder. It is created only if at least one log option is on and there is something to log [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [Toolbar](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Toolbar.html).

| # | Setting | Type | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| L1 | Log Errors | on/off | Logs download errors. | on [S] | engine, config | – | [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [Log screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png) |
| L2 | Log Warnings | on/off | Logs redirects, file corruption, file deletion, loss of connection, and why files were not downloaded or analysed. Also warns for each page that uses JavaScript. | off [S] | engine, config | – | [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [Log screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png) |
| L3 | Log Final Status | on/off | At the end writes levels, files downloaded, files remaining, errors, connections and elapsed time. | off [S] | engine, config | – | [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [Log screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png) |
| L4 | Log Media Types | on/off | Logs each file's media type; helps configure the File Type pane. | off [S] | engine, config | – | [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [Log screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png) |
| L5 | Log Download History | on/off | Logs every file downloaded or deleted, including its URL; suggested for finding logout links to exclude. | off [S] | engine, config | – | [Log](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Log.html), [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html), [Log screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Log.png) |

#### 1.3 Limit pane

Each limit has its own enable checkbox and applies only when checked [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html).

| # | Setting | Type | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| M1 | Maximum Number of Levels | enable + integer | Link depth. The start URL is level 1, so 2 = the start page plus what it links to. | disabled, value 4 [S] | engine, config | – | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html), [Limit screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png) |
| M2 | Maximum Number of Files | enable + integer | Total files downloaded. | disabled, value 100 [S] | engine, config | – | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [Limit screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png) |
| M3 | Minimum File Size | enable + KB | Skips smaller files. Not applied to HTML/CSS. | disabled, value 0 KB [S] | engine, config | – | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [Limit screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png) |
| M4 | Maximum File Size | enable + KB | Skips larger files. Not applied to HTML/CSS. | disabled, value 1000 KB [S]; field max 9,999,999 KB [H, v2.3.2] | engine, config | – | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [Limit screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| M5 | Minimum Image Size | enable + % of main screen area | Deletes images below this pixel area *after* download (so it does not save bandwidth). | disabled, value 25 % [S] | engine, config | – | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html), [Limit screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Limit.png) |

#### 1.4 Request pane

| # | Setting | Type / allowed values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| R1 | Identity | SiteSucker (seen in screenshot) / Web View / list of browsers / custom identities | User-agent string for all requests. *Web View* uses the web view's own user agent. Custom entries hold name, version, platform and user-agent string, and are added in Preferences. | Web View [H, v6.1.1]. **Conflict**: the 6.2 screenshot shows "SiteSucker" | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| R2 | Attempts | integer | Number of tries per file. Retries happen only for timeout, network connection error, 429, 502 and 504. The Retry pattern actions (W12, W13) also use this limit. | 2 [S] | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png) |
| R3 | Timeout | seconds | How long to wait for a server response. | 60 s [S]; max 120 s [H, v5.0] | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| R4 | Delay | seconds, decimal | Minimum gap between requests *to the same host*. If robots.txt also sets Crawl-delay, the longer one applies. | 0.0 [S]; max 999.9 s [H, v2.5.1] | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| R5 | Delay Range | ± percentage | Randomises Delay between `Delay × (1 − r/100)` and `Delay × (1 + r/100)`; e.g. 4 s ± 50 % = 2–6 s. ± 0 % = fixed. | ± 0 % [S]; other menu choices n/s | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png) |
| R6 | Domains to Delay | Host / Subdomains / All Domains | Which hosts the Delay applies to: the original host, the second-level domain and all its subdomains, or everything. | All Domains [S] | engine, config | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png) |

#### 1.5 URL pane (tabs: Options, Include, Exclude)

| # | Setting | Type / allowed values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| U1 | Check All Links | on/off | Link checker: tests every link in downloaded HTML, including links it will not download, and logs errors. Fast recipe: Allow Specified File Types with nothing ticked + Delete After Analysis. | off [S] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [URL screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) |
| U2 | Scan Sitemaps for URLs | on/off | Extracts URLs from sitemaps named in robots.txt. | off [S] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html), [URL screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) |
| U3 | Scan Comments for URLs | on/off | Also scans HTML comments, which are normally ignored. | off [S] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [URL screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) |
| U4 | Treat Ambiguous URLs as Folders | on/off | A URL with no trailing slash and no extension is saved as `/directory/index.html` (on) or `/directory.html` (off). Also changes what the Directory constraint covers. | off [M] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| U5 | Download Links in PDFs | on/off | Follows links inside PDFs if other settings allow. PDFs are never modified, so their links are not localized. | off [S] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [URL screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) |
| U6 | URL Constraint | None / Host / Host + 1 / Subdomains / Directory / URL Settings | Crawl scope; see section 3. | Host [M: FAQ says limited to the original host by default] | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html), [URL screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/URL.png) |
| U7 | Include table | rows of (Regex flag, URL or pattern) | Allows URLs outside the constraint. | empty (n/s) | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html) |
| U8 | Exclude table | rows of (Regex flag, URL or pattern) | Blocks URLs; beats everything except the start URL. | empty (n/s) | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [ExcludedURLs screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/ExcludedURLs.png) |

#### 1.6 Path pane (tabs: Options, Replace)

| # | Setting | Type | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| P1 | Ignore Filename in Headers | on/off | Ignores the filename in Content-Disposition headers. | off [M] | engine, config | – | [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html), [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| P2 | Replace Special Characters with '_' | on/off | On: illegal or browser-troublesome characters become `_`. Off: they become Unicode look-alikes. Characters named: `/ : \` and `# % ? \|`. | off [S] | engine, config | – | [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html), [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html), [Path screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Path.png) |
| P3 | Replace table | ordered rows of (file path pattern, substitution template) | Regex rewrite of the output path; see section 3. | empty (n/s) | engine, config | – | [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html), [PathsToReplace screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/PathsToReplace.png) |

#### 1.7 Webpage pane (tabs: Options, Attributes, Patterns, JavaScript)

| # | Setting | Type / allowed values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| W1 | Text Encoding | Default (auto-detect) or a chosen encoding | Encoding used to read and save pages. Ignored for pages downloaded earlier. | Default [S]; list of encodings n/s | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W2 | Format HTML | on/off | Tidies HTML before localizing: whitespace, lowercase tags/attributes, double-quoted values, adds missing and removes stray closing tags. No effect if not localizing or already formatted. New in 6.2 [H]. | off [S] | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| W3 | Download Using Web Views | on/off | Loads each page in a hidden browser view and saves the resulting HTML. For JavaScript-built pages, or XML that the view turns into HTML. | off (inferred: the Squarespace FAQ says to choose Factory Defaults and *then* turn it on; the screenshot shows it on) | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W4 | Create PDF | on/off; needs W3 | Saves the site as one PDF, one PDF page per webpage, in fairly random order. External links kept; links between downloaded pages become internal links. Only browser-displayable content is included. Inapplicable settings are ignored. | off [S] | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W5 | Add Headers and Footers | on/off; needs W4 | Adds URL, title/name, date-time and page number to PDF pages. | off [S] | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W6 | Save Delay | seconds, decimal; needs W3 | Extra wait after load before saving, for late JavaScript content. | 0.0 [S] | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W7 | Web View Size | menu; needs W3 | Viewport size. Width affects layout and PDF page width; height is the minimum PDF page height. | Screen Size [S]; other choices n/s | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) |
| W8 | Attributes table | list of unique `data-*` names | Extra custom data attributes to scan for URLs (examples shown: `data-lazyload`, `data-url`). | empty (n/s) | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [CustomDataAttributes screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/CustomDataAttributes.png) |
| W9 | Patterns: Substitute Early / Substitute Late | regex + template | Text replacement in HTML, before link scanning (Early) or after localizing (Late). Empty template deletes the match. | empty table (n/s) | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Patterns screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Patterns.png) |
| W10 | Patterns: Extract URL | regex + URL template | Builds a URL from matched text, makes it absolute and tries to download it, subject to all other settings. | – | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| W11 | Patterns: Include URL / Exclude URL | regex + URL template | Builds a URL from page text and adds it at run time to the Include or Exclude table; the saved settings are not changed. | – | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| W12 | Patterns: Retry If Found | regex | Re-downloads the HTML file if the pattern *is* present. | – | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| W13 | Patterns: Retry If Missing | regex | Re-downloads if the pattern is *absent*. For both Retry actions, once Attempts is used up the file is deleted and error 259 (corrupt file) is logged. | – | engine, config | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| W14 | JavaScript | free-text script; needs W3 | Injected into the hidden view after the page finishes loading but before other sub-resources finish. Can click buttons, trigger lazy loading, extract URLs, rename files. | empty (n/s) | engine, config, automation | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [JavaScript screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/JavaScript.png) |

JavaScript-to-app messages, called as `window.webkit.messageHandlers.<name>.postMessage(<arg>)` [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html):

| Message | Argument | Effect | Class | Pro? |
|---|---|---|---|---|
| `delay` | number of seconds | Overrides Save Delay for the page | engine | – |
| `log` | string | Writes to the log file | engine | – |
| `progress` | number 0–1 | Shows progress as a percentage | UI | – |
| `rename` | array: pattern, template | Temporarily adds a row to the Path Replace table until the download stops | engine | – |
| `save` / `saveLast` | string: unique page name | Saves the current view content; repeat for paginated views that keep one URL, finishing with `saveLast`. Ignores the level limit. Saved pages are analysed after the last one. | engine | – |
| `url` | string: absolute or relative URL | Asks the app to download the URL; the page link is not localized | engine | – |

#### 1.8 File Type pane (tabs: Filter, Custom Types, HTML Types, Replace)

| # | Setting | Type / allowed values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| F1 | Filter mode | Allow All / Allow Specified / Disallow Specified | Filters by HTTP media type, not extension. HTML and CSS are always downloaded. | n/s (screenshot shows Allow Specified as an example) | engine, config | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), [FileType screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/FileType.png) |
| F2 | Filter groups: Archives, Audio Files, Images, Custom Types | checkboxes | Media-type groups for F1. Archives: zip, tar, stuffit…; Audio: aiff, mp3, wav, au…; Images: jpeg, gif, tiff, png… | n/s | engine, config | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html) |
| F3 | Filter group: Video Files | checkbox | video/avi, video/mpg, video/x-ms-asf… | n/s | engine, config | **Pro** | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), [ProFeatures](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html) |
| F4 | Custom Types table | rows of (on/off, media type) | User-defined media types for the Custom Types group. | n/s | engine, config | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html) |
| F5 | HTML Types table | rows of (on/off, media type) | Media types to treat as HTML and scan for URLs. Visible choices: application/x-ftp-directory, application/x-webarchive, application/xhtml+xml, application/xml, image/svg+xml, multipart/x-mixed-replace, text/html, text/livescript, text/xml, text/xsl (list is scrollable, so there may be more). Turning off text/html stops the crawl. | only text/html on [S, and H v2.4.4] | engine, config | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), [HTMLTypes screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/HTMLTypes.png), [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| F6 | Replace (media type) table | ordered rows of (URL pattern, media type) | Corrects a wrong server media type. Full-URL regex match against the response URL; first match wins. Examples: `.*\.epub` → application/epub+zip. | empty (n/s) | engine, config | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), [MediaTypeReplacement screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/MediaTypeReplacement.png) |

#### 1.9 Script pane

| # | Setting | Values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| S1 | Pre-analysis Script | None or an executable from the scripts folder | Runs before each downloaded HTML file is analysed. | n/s | engine, automation | – | [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html), [Script screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Script.png) |
| S2 | Post-analysis Script | None or an executable | Runs after each HTML file is analysed. | None [S] | engine, automation | – | [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html), [Script screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Script.png) |
| S3 | Open Scripts Folder | button | Opens `~/Library/Application Scripts/us.sitesucker.mac.sitesucker`. Scripts must be there and executable (`chmod +x`). | – | UI | – | [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html) |

Script contract [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html): argument 1 = path to the HTML file; argument 2 = the URL it came from. The script may edit the file, and may print URLs (absolute or relative, UTF-8, newline-separated) for the app to download if other settings allow. URLs that are quoted in the HTML should be printed with their quotes, which makes localizing more reliable. Relative URLs returned are not localized. Shell, Perl and Python are accepted; AppleScript is not.

#### 1.10 Video pane

| # | Setting | Values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| V1 | Preferred Resolution | Highest, or a specific resolution | Picks the available video closest to the preference. | Highest [M] | engine, config | **Pro** | [Video](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Video.html), [Video screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Video.png) |

#### 1.11 Application preferences (not per document)

| # | Preference | Values | Behaviour | Default | Class | Pro? | Source |
|---|---|---|---|---|---|---|---|
| A1 | Source of bookmarks | No Bookmarks, Brave, Firefox, Google Chrome, iCab, Safari | Feeds the Bookmarks menu. Firefox needs `browser.bookmarks.autoExportHTML` = true. | Safari [S] | UI | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html), [Preferences screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Preferences.png) |
| A2 | Clear document changes | on/off | Clears the unsaved-changes flag when a download ends. | on [S] | UI | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html), [Preferences screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Preferences.png) |
| A3 | Drag triggers download | on/off | Dropping a URL or file on the URL field starts the download. | on [S] | UI | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html), [Preferences screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Preferences.png) |
| A4 | Show All (warnings) | button | Restores suppressed warning alerts. | – | UI | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) |
| A5 | Settings files manager | add / remove / rename / drag in or out | Named, reusable settings presets listed in the Settings menu; unique names; can be exported and imported as files via Finder. | – | config | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) |
| A6 | Identities manager | add / remove | Custom user agents (name, version, platform, UA string). | – | config | – | [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) |

### Inferences
- Because F1's default is not stated, "Allow All File Types" is the likely factory default (the FAQ tells users to *change* to Allow Specified to get images only).
- The `|` in P2 and the `?`/`#`/`%` replacements exist because saved files must open from `file://` URLs; a cross-platform tool will also need Windows' reserved names and characters, which the manual does not cover.

### Gaps
- The option lists of these pop-up menus are not given in text or screenshots: Attempts, Timeout, Delay Range, Web View Size, Text Encoding, Identity browsers, Preferred Resolution.
- Factory defaults marked [S] are unconfirmed. Checking them needs the app itself (Settings → Factory Defaults), which was not available here.
- The Custom Types and Include tabs are not shown in any screenshot, so their prefilled contents (if any) are unknown.

## 2. How does the crawl/transfer behave?

### Takeaway
SiteSucker is a multi-connection crawler that parses only HTML and CSS, optionally renders pages in a hidden web view, mirrors the host/path structure on disk, and rewrites links to relative ones after a page's links have been tried. The manual gives clear rules for naming, robots and retries, but is thin on redirects, "newer" detection, cookies and proxy detail.

### Cited Findings

#### 2.1 Link discovery

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Only HTML and CSS files are scanned; new links are queued until none remain, then it stops by itself. | engine | – | [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |
| HTML: URLs are read from the `style` attribute and these tags: a, area, audio, base, body, embed, form, frame, iframe, img, input, link, meta, object, script, source, style, table, tbody, td, tfoot, th, thead, tr, track, video. Links anywhere else are not seen. | engine | – | [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html) |
| Forms: only the form `action` URL and input `src` URL are fetched. | engine | – | [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html) |
| URLs inside JavaScript are not seen. Workarounds: Patterns, injected JavaScript, or a script. | engine | – | [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html) |
| Optional extra sources: sitemaps (U2), HTML comments (U3), PDF links (U5), `data-*` attributes (W8), extra media types as HTML (F5). | engine, config | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html) |
| (history) `srcset` on img/source supported (2.7.3); `data-image`, `data-src`, `data-srcset` always scanned (2.11.1); any `data-*` value that is a valid absolute URL is scanned (5.4.6); CSS `@import` followed, in files and in style tags (1.5.2, 1.6.5); meta refresh URLs parsed (2.10.1). | engine | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| Local seed file: a user-made HTML file of absolute http(s) links can start a crawl. Settings apply only to pages *downloaded from* those links; the user's file is not modified. | engine | – | [Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html) |
| Restart from an earlier download: a previously downloaded HTML/CSS file, still in place, can be a start point. Then settings do apply to its URLs, and it may be modified. Allows staged downloads with different settings. | engine | – | [Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html) |

#### 2.2 Scheduling of requests and limits

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Levels are link distance from the start URL (= level 1). | engine | – | [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html) |
| Per-host minimum delay with optional jitter; robots Crawl-delay honoured; the longer applies. | engine | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html) |
| Automatic delays also follow 429, 430 and 202 responses, and 502. Delay sources are shown by letters in the status text. | engine | – | [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html) |
| Final gate: a URL allowed by the URL settings must still pass robots, Limit and File Type settings. | engine | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html) |
| Memory: the app keeps a lot of state in memory; at critical memory pressure it pauses all downloads. | engine | – | [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html) |
| (history) robots.txt is always fetched/analysed before a site's first file (6.1); a `Referer` header is sent (2.10.1). | engine | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |

#### 2.3 Localisation (link rewriting)

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| In HTML and CSS, each URL whose file was downloaded becomes a relative URL to the local copy; a relative URL with no local file becomes an absolute URL. | engine | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| A page is localized only after all its allowed URLs have been downloaded or tried, so stopping early can leave links unlocalized. Stop Adding Files (section 4) avoids this. | engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| All links are relative within the destination folder, so the folder can be moved as a whole as long as nothing is renamed. | engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |
| PDF links are never localized; URLs passed by the `url` message or relative URLs from scripts are not localized. | engine | – | [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html) |
| (history) `crossorigin` and `integrity` attributes are removed from saved HTML so pages work offline (5.3.2); pages get "Localized" and "NoFollow" marker keywords (2.11, 5.3). | engine | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |

#### 2.4 File naming and folder structure

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Path = `<destination>/<host>/<url path>`. | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| URL ending in `/` → `index` + extension (usually html). | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| Ambiguous URL (no slash, no extension) → `directory.html`, or `directory/index.html` with U4 on. | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| Content-Disposition filename wins by default; P1 turns that off. | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| Special characters → look-alikes, or `_` with P2. Names longer than 255 characters are cut to 255. | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html) |
| Wrong media types can cause wrong extensions; F6 fixes that. | engine | – | [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html) |
| Replace table (P3) rewrites the whole normal path relative to the destination. | engine | – | [FileNames](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileNames.html), [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html) |
| Empty folders are deleted. | engine | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| Each file gets the macOS "Where from" extended attribute with its source URL. | engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |
| Each site folder may hold `_downloads.html`, listing links to the first file of each download, up to 40. | engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |

#### 2.5 Pause, resume, skip, stop

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Pause / Resume. Settings such as the destination can be changed while paused. | engine, UI | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| Saving mid-download pauses it and stores its state; opening the document and pressing Resume continues it. | engine, config | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |
| Skip a single in-progress file. | UI, engine | – | [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html) |
| Next: abandon the current site and start the next queue entry. | UI, engine | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Stop: ends the download *and clears the queue*. | UI, engine | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Stop and Create PDF (Option key, Create PDF on): make a PDF from what is there so far. | UI, engine | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Stop Adding Files: find no new links, but finish downloading, analysing and localizing what is already queued. | engine | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Long pause on a logged-in site: may need to log in again in the built-in browser, then Resume. | UI | – | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html) |

#### 2.6 Replacement, errors and retries

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Never / Always / With Newer (G10), with overrides for HTML/CSS (G5) and error pages (G6). | engine, config | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| "Error" keyword: files marked with it are always re-fetched. The user can add it by hand to files that downloaded badly. | engine, UI | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Retries only for timeout, connection failure, 429, 502 and 504, up to Attempts; plus content-based retry through patterns. | engine | – | [Request](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Request.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| Suggested Settings: detects conditions during a crawl and proposes changes: Ignore Robot Exclusions, Ignore nofollow, Include Supporting Files, Identity = Web View, Download Using Web Views, HTML type text/html, or archive.org settings. User ticks and applies, deletes old files, re-runs. | engine, UI | – | [SuggestedSettings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html) |
| archive.org preset: enabled when the URL is a Wayback snapshot; changes Connections, URL settings, Path Replace table and Patterns table. Exact values not given. | engine, config | – | [SuggestedSettings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| (history) 502 is retried after 1.5 s (2.10.5); a successful re-download deletes the old error page (2.10.5). | engine | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |

#### 2.7 Robots, authentication, network

| Behaviour | Class | Pro? | Source |
|---|---|---|---|
| Honours robots.txt disallow rules, Crawl-delay, robots META tag, X-Robots-Tag header and rel=nofollow by default. | engine | – | [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html), [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| Sitemaps named in robots.txt are downloaded unless Delete robots.txt is on; they are scanned only if U2 is on. | engine | – | [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html), [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html) |
| HTTP basic auth: uses Keychain credentials if found, otherwise prompts, subject to Login Dialog. | engine, UI | – | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html), [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |
| Form login: user logs in with the built-in browser, then clicks Download. Manual says to turn on Download Using Web Views for this. | UI, engine | – | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html), [Browser](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Browser.html) |
| Password AutoFill from the macOS Keychain, with an offer to save new passwords. | UI | – | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html) |
| Manual warns: exclude logout and other state-changing links before crawling while logged in, because every link gets requested. | engine | – | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html) |
| Uses the proxy from macOS network settings; no in-app proxy setting. | engine | – | [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| Invalid certificates: a trust panel is shown, unless Login Dialog = Never, in which case that server is refused. | engine, UI | – | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) |

### Inferences
- The manual never uses the word "cookie". Sessions must be carried from the built-in browser to the crawler for login to work, and the history mentions cookie handling [Version history](https://ricks-apps.com/osx/sitesucker/history.html), but there is no documented cookie import, export or setting.
- "Localize after all of a page's links are tried" means a crash or kill leaves pages half-processed; a new tool could do link rewriting as a separate, repeatable pass.

### Gaps
- How "newer" is decided (Last-Modified, ETag, size) is not stated.
- Redirects: the manual says only that they can appear as warnings. How redirected URLs are named, scoped or localized is not described; the history lists many redirect fixes but no rule [Version history](https://ricks-apps.com/osx/sitesucker/history.html).
- Limits on pages per host, URL-parameter normalisation/deduplication, and handling of URL fragments are not described.

## 3. What do URL constraints, include/exclude rules, patterns and replace features do exactly?

### Takeaway
Scope is decided by a fixed, first-match list in which Exclude beats the constraint, which beats Include. All regexes use ICU syntax. Include, Exclude, media-type and path patterns must match the *whole* string, while HTML patterns search *within* the text.

### Cited Findings

**URL Constraint values** (example start URL `https://www.example.com/directory/home.html`) [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html):

| Value | Allows |
|---|---|
| None | Everything reachable, on any site. Manual warns of huge downloads. |
| Host | `www.example.com` only, both http and https. |
| Host + 1 | Host, plus one level of files on other domains linked from it. |
| Subdomains | The second-level domain and all its subdomains: `www.`, `images.`, `help.en.` and bare `example.com`. |
| Directory | Files in the start URL's directory. A start URL of `/directory` (no slash) means the *whole host*, unless Treat Ambiguous URLs as Folders is on. |
| URL Settings | Only the start file plus whatever Include/Exclude allow. |

**Decision order for each URL** (first rule that applies wins) [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html):

1. The start URL is always downloaded.
2. Matches Exclude → not downloaded.
3. Meets the URL Constraint → allowed.
4. Matches Include → allowed.
5. Always Download HTML and CSS is on and the URL is HTML/CSS → allowed.
6. Include Supporting Files is on and the URL is non-HTML → allowed.
7. Otherwise not downloaded.

"Allowed" URLs must still pass robots, Limit and File Type settings [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html).

**Include/Exclude matching** [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html), [ExcludedURLs screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/ExcludedURLs.png)
- Each row has a Regex checkbox. Off = the URL *begins with* the string. On = the regex must match the *entire* URL (so "contains logout" is `.*logout.*`).
- Entries are absolute `http://` or `https://` URLs. Write them as Safari's address bar shows them: unencoded, except extended ISO-8859-1 characters and spaces (`%20`).
- Syntax is ICU regular expressions.
- Order within a table does not matter as described (any match counts).

**Path Replace table** [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html), [PathsToReplace screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/PathsToReplace.png)
- Regex must match the whole path as shown in Finder, relative to the destination folder.
- `$0` = whole match, `$1`… = capture groups.
- Rows run top to bottom, *all* matching rows apply in turn, and rows can be reordered.
- Manual's examples: `.*/graphics/(.*)` → `graphics/$1` (move a folder to the top), then `(.*)\.php\.html` → `$1.php` (drop a doubled extension).
- FAQ use: fold `www.site.com` into `site.com` with `www\.site\.com(.*)` → `site.com$1` [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html).

**HTML Patterns table: order of execution** [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html)
1. Pre-analysis script.
2. Retry If Found / Retry If Missing.
3. Extract URL, Include URL, Exclude URL, Substitute Early.
4. The app scans the HTML for URLs, then localizes.
5. Substitute Late.
- Within a group, rows run in table order, and rows can be reordered.
- `$0` = matched text, `$1`… = groups. A blank result, or one identical to the template, is ignored for URL actions.
- Manual's examples: `javascript:openWin\(([^,]+),` → `$1` (Extract URL) and `"([^"?]+)\?utm_source=[^"]+"` → `"$1"` (Substitute Early, strips a tracking query) [Patterns screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Patterns.png).
- (history) Early substitution applies whatever File Modification is set to (4.3.2); Retry actions also work on files already on disk (5.6.1) [Version history](https://ricks-apps.com/osx/sitesucker/history.html).

**Media type Replace table** [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html): whole-URL regex on the response URL; only the *first* matching row applies.

All of these are `engine, config` and in both editions.

### Inferences
- The three tables have three different matching rules (all rows / first row / any row). A new config format should state the rule per table rather than imply they are the same.
- Rule 5 read literally means that turning on Always Download HTML and CSS lets the crawler take HTML from *any* host, which would undo Host scoping. The General page describes the setting only as a file-replacement override [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), so this may be loose wording. Test in the app before copying it.
- "Host" allows both http and https and appears to be an exact host match, since the FAQ says `site.com` does not cover `www.site.com` [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html). Ports are not mentioned.

### Gaps
- Whether plain (non-regex) matching is case-sensitive is not stated.
- Where the Post-analysis script falls relative to localizing and Substitute Late is not stated; the Script page says only that it runs after analysis [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html).
- How the second-level domain is worked out for names like `example.co.uk` is not stated.

## 4. What is the queue, bookmark, history and document model, and what is stored in a document?

### Takeaway
One window is one document, holding a URL, a complete copy of the settings, a queue, and optionally the state of a paused download. There is no per-queue-item configuration: everything in a queue uses the same settings. Reusable settings live in separate settings files.

### Cited Findings

| Item | Behaviour | Class | Pro? | Source |
|---|---|---|---|---|
| Document contents | URL, settings and queue; if saved mid-download, also the download status, so it can be resumed later. | config, engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) |
| Document settings | Settings belong to the document. New documents start from the *user defaults*. Unsaved changes are lost. | config | – | [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html), [Settings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Settings.html) |
| Settings layers | Factory defaults → user defaults (Save As User Defaults) → named settings files → the document's own settings. Applying a preset *copies* it into the document; a tick marks presets that match. | config | – | [Settings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Settings.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) |
| No auto-save | Documents are not auto-saved; the developer offers an `Autosave.scpt` sample that saves every minute. | config, automation | – | [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| Queue | URLs entered during a download are added. Duplicates and the current URL are rejected. Runs one after another. | engine | – | [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html) |
| Queue settings | The settings in effect when the download starts apply to every queued URL. Different settings need separate windows. | engine | – | [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html) |
| Queue editing | Reorder by drag, delete, Add to Queue without starting, drag URLs between documents or from text. Can be opened only when idle or paused. | UI | – | [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Several sites at once | Open several windows. | UI, engine | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html) |
| Accepted URLs | `http://`, `https://`, `file://` (local HTML/CSS). `http://` is added if no scheme is given. UTF-8. | engine | – | [URLTextField](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html) |
| Multiple URLs | A pasted or dragged return-separated list: first is current, the rest are queued. Text files of URLs can be dropped on the Dock icon. | engine, UI | – | [URLTextField](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html), [Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html) |
| Seed HTML page | HTML file of links as a fixed download list (section 2.1). | engine | – | [Local](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Local.html) |
| History | 40 most recent URLs; can be cleared. | UI | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [Toolbar](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Toolbar.html) |
| Bookmarks | Read from a chosen browser; picking one fills the URL field. | UI | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) |
| Open Downloads | Submenu of sites in the destination, opening their `_downloads.html`. | UI | – | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) |
| Status shown | Level, files downloaded, files remaining (a rough estimate), errors, and per-connection status, URL, progress and Skip. | UI, engine | – | [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html), [SiteSuckerActive screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/SiteSuckerActive.png) |
| Moving documents | Documents and zipped downloads can be moved to and from SiteSucker for iOS by AirDrop, iCloud Drive, Dropbox or Finder. | UI | – | [TransferringFiles](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/TransferringFiles.html) |

There is no separate "URL template" feature in the manual. "Template" there means the substitution half of a regex rule [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [Path](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Path.html).

### Inferences
- The manual never names the document's file extension or format. It does not say whether it is binary, so the "single binary file" point in the user's brief is not confirmed by the manual.
- The four settings layers map well onto a text config with `extends`/preset support. Resume state should be kept out of the version-controlled config file, unlike in SiteSucker, where both are in one document.

### Gaps
- Whether passwords or cookies are saved in a document is not stated.
- The document format is undocumented, so importing old documents would need sample files to study.

## 5. What automation exists today? Is there any scheduling?

### Takeaway
Automation is macOS-only: AppleScript, an Automator action, the Services menu, a URL scheme, a Share extension and per-page scripts. There is **no command line and no built-in scheduler**; the manual's answer to scheduling is an Automator Calendar Alarm.

### Cited Findings

| Mechanism | What it does | Class | Pro? | Source |
|---|---|---|---|---|
| AppleScript | Scripting dictionary viewable in Script Editor; sample scripts are on the developer's site. The manual does not list the commands. | automation | – | [AppleScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/AppleScript.html), [AppleScripts page](https://ricks-apps.com/osx/sitesucker/scripts.html) |
| AppleScript commands (history) | download (optionally without queuing), stop, next, pause, resume, each with an optional document; make and save documents; get properties such as files remaining; set settings and preferences. | automation | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |
| Automator: Download Sites | Action that downloads from a chosen SiteSucker document; usable in workflows, services and calendar alarms. | automation | – | [AppleScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/AppleScript.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| Scheduling | Recipe: save a document → create an Automator *Calendar Alarm* with Download Sites → set date, time and repeat in Calendar. One document and alarm per site. | automation | – | [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) |
| Services menu | "Download with SiteSucker" on a URL selected in another app; uses current settings; queues if busy. | automation, UI | – | [ServicesMenu](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ServicesMenu.html) |
| Share menu | File → Share → SiteSucker in a browser sends the current page. | automation, UI | – | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), [URLTextField](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html) |
| URL scheme | `sitesucker:<url>`, and `sitesuckerpro:<url>` for Pro. Carries only a URL, no settings. | automation | – (scheme differs) | [SiteSuckerURL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SiteSuckerURL.html) |
| Pre/Post-analysis scripts | Per-HTML-file hooks (section 1.9). | automation, engine | – | [Script](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Script.html) |
| Injected JavaScript | Per-page hook in the hidden view (section 1.7). | automation, engine | – | [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html) |
| Drag and drop on the Dock icon | URLs, web internet location files, or text lists start a download. | UI, automation | – | [URLTextField](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html) |
| Shortcuts action (history) | "Download URL" action, added in 5.4.2; not in the 6.2 manual. | automation | – | [Version history](https://ricks-apps.com/osx/sitesucker/history.html) |

- The manual contains no mention of a command-line interface, start at login, running as a service or daemon, or notifications (keyword search of all 32 pages).
- (history) Version 1.5 added a Schedules tab and 1.6.4 moved it to the Script menu [Version history](https://ricks-apps.com/osx/sitesucker/history.html); the 6.2 manual has no such feature.

### Inferences
- There is no whole-job hook (before/after a site, on success or failure); the script hooks fire per HTML file only. The user's "routines" (site A, then a command, then site B) have no equivalent except hand-written AppleScript or Automator workflows.
- All four of the user's extra requirements (cross-platform, CLI, text config, scheduling/routines) are therefore new capability, not parity.

### Gaps
- The full AppleScript dictionary was not read; it ships inside the app. The sample-scripts archive was not downloaded.

## 6. Which features are Pro-only?

### Takeaway
Only video. Everything else in the manual, including web-view rendering, PDF, patterns and scripts, is in the standard edition.

### Cited Findings
- Downloading videos, including embedded YouTube, Vimeo, WordPress and Wistia; the standard edition cannot download videos at all — [ProFeatures](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html), [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)
- Preferred Resolution (Video pane) — [Video](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Video.html)
- Video Files group in the File Type filter — [FileType](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FileType.html), [ProFeatures](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html)
- Wistia works only for iframe embeds; other embeds need a pattern that rewrites them as an iframe. Include Supporting Files should be on, because the videos are on other servers — [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)
- Pro-only app plumbing: Registration window, Check for Updates, automatic update check at launch, manual install from a disk image — [ProFeatures](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html)
- 14-day trial, limited to 100 files at a time — [ProFeatures](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProFeatures.html)
- (history) Pro also: HLS video, using ffmpeg if installed (5.0.5, 5.6.2); Adobe Portfolio video (6.0.1); Tor network sites (4.3) — [Version history](https://ricks-apps.com/osx/sitesucker/history.html)

### Inferences
- For the new app, video is best treated as an optional plug-in calling an existing downloader rather than as core. The history shows repeated YouTube and Vimeo fixes [Version history](https://ricks-apps.com/osx/sitesucker/history.html), so it is a constant maintenance cost.

### Gaps
- Tor support is mentioned only in the history, not in the 6.2 manual; current status unknown.

## 7. What limitations does the manual itself admit?

### Takeaway
The main ones are JavaScript, forms, video in the standard edition, and memory use on very large sites.

### Cited Findings
- Scans only HTML and CSS, and only the listed tags — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)
- Does not see URLs inside JavaScript. Pages that depend on JavaScript may not work offline — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)
- Rollover images shown by JavaScript are not downloaded — [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)
- Forms are mostly ignored — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)
- No video in the standard edition; Pro handles only certain embeds — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)
- Very large sites can use up memory, disk space or file-system limits; downloads pause at critical memory pressure — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html)
- Robots-excluded content is skipped by default, and rules naming SiteSucker cannot be overridden — [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [Robots](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Robots.html)
- Stopping early leaves some links unlocalized — [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html)
- PDF page order is semi-random; PDF links are never localized — [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html), [URL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URL.html)
- No auto-save — [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html)
- "Files remaining" is only a rough estimate — [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html)
- The queue cannot hold different settings per URL — [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html)

### Inferences
- "Totally ignores JavaScript" refers to scanning script text. With Download Using Web Views on, JavaScript *runs* and the resulting HTML is scanned, so the limitation is narrower than it sounds [Limitations](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limitations.html), [Webpage](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Webpage.html).

### Gaps
- No maximum site size, file count or performance figure is given.

## 8. Which features are macOS-GUI-specific and do not map to a CLI?

### Takeaway
Most of the menus, toolbar, bookmarks, history, drag-and-drop and macOS integration can be dropped. A few GUI features hide a real need that a CLI must meet another way, mainly login, Skip and Suggested Settings.

### Cited Findings

| GUI/macOS feature | Source | CLI equivalent to consider (inference) |
|---|---|---|
| Toolbar, customisable toolbar, tabs, full screen, Window/View/Edit menus | [Toolbar](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Toolbar.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) | none |
| History, Bookmarks | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) | none |
| Drag and drop, Dock drops, web internet location files | [URLTextField](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/URLTextField.html) | URL arguments, URL list file, stdin |
| Services menu, Share extension, `sitesucker:` scheme | [ServicesMenu](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ServicesMenu.html), [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), [SiteSuckerURL](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SiteSuckerURL.html) | none, or a small wrapper |
| AppleScript, Automator, Calendar Alarm | [AppleScript](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/AppleScript.html), [FAQ](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/FAQ.html) | the CLI itself plus the planned scheduler and routines |
| Built-in browser for login and choosing a start page | [Browser](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Browser.html), [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html) | needs a replacement: interactive login command, or cookie/session import |
| Password AutoFill, Keychain, login dialog, certificate panel | [ProtectedSites](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/ProtectedSites.html), [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html) | credentials from environment, secret store or config reference; explicit TLS option |
| Ask For Destination, warning alerts, Clear document changes | [General](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/General.html), [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html) | none; must never prompt when non-interactive |
| Skip / Next / Pause buttons | [StatusIndicators](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/StatusIndicators.html), [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) | signals or a control command; resumable state |
| Suggested Settings window | [SuggestedSettings](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/SuggestedSettings.html) | diagnostics printed at the end of a run |
| Open File, Open Log, Open Destination Folder, Open Downloads | [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html) | print the paths; optional `serve`/`open` command |
| "Where from" extended attribute | [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html) | a manifest file (works on every OS) |
| Minimum Image Size as % of the *screen* | [Limit](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Limit.html) | pixel width/height/area |
| Web View Size = Screen Size | [Webpage screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Webpage.png) | explicit viewport size |
| iOS transfer | [TransferringFiles](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/TransferringFiles.html) | none |

### Inferences
- The right-hand column is this researcher's suggestion, not from the manual.

### Gaps
- None significant.

## 9. Newer than the 6.2 manual: current version, price, requirements (web check, 2026-12-24)

### Takeaway
The current version is 6.2.2 for both editions, needing macOS 14 or later. Nothing major was added after 6.2. The standard edition is $5.99 on the Mac App Store; Pro is a paid licence key at $6.99 before tax (no subscription mentioned).

### Cited Findings
- Current version of both SiteSucker and SiteSucker Pro: 6.2.2; requires macOS 14 Sonoma or later, Intel or Apple silicon — [SiteSucker product page](https://ricks-apps.com/osx/sitesucker/index.html)
- 6.2.2 changes: user can grant access to browser bookmarks; AppleScript can delete saved settings; minimum raised to macOS 14 — [Version history](https://ricks-apps.com/osx/sitesucker/history.html)
- 6.2.1 changes: Pro falls back to adaptive formats for YouTube when HLS is unavailable; registration confirmation email dropped — [Version history](https://ricks-apps.com/osx/sitesucker/history.html)
- App Store shows 6.2.2 dated Sep 23 and 6.2 dated Aug 7. Year not shown; 2026 is implied because 6.1.1 is dated Dec 27, 2025 — [Mac App Store](https://apps.apple.com/us/app/sitesucker/id442168834?mt=12)
- Standard edition: $5.99 on the US Mac App Store; no in-app purchases mentioned — [Mac App Store](https://apps.apple.com/us/app/sitesucker/id442168834?mt=12)
- Pro: sold directly through FastSpring at $6.99 before tax ($7.69 with the tax applied to this visit). Price can vary by region — [FastSpring store](https://ricksapps.onfastspring.com/sitesucker-pro)
- Pro licence is for personal use, one licence per user, tied to an email address; one person may use it on several Macs — [EULA](https://ricks-apps.com/osx/sitesucker/license.html)
- Older builds stay available: Pro 6.2.1 for macOS 12+, Pro 3.2.7 for macOS 10.14–11, standard 2.4.6 for macOS 10.9+ — [SiteSucker product page](https://ricks-apps.com/osx/sitesucker/index.html)
- UI languages: English, French, German, Italian, Portuguese, Spanish, Traditional Chinese — [SiteSucker product page](https://ricks-apps.com/osx/sitesucker/index.html)

**Places where the 6.2 manual looks out of date**
- Identity default: the screenshot shows "SiteSucker" [Request screenshot](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/resources/Request.png), but 6.1.1 made Web View the factory default [Version history](https://ricks-apps.com/osx/sitesucker/history.html).
- Display sleep: the Overview says the display is kept on during downloads [Overview](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Overview.html), but 6.1.3 changed this to let it turn off [Version history](https://ricks-apps.com/osx/sitesucker/history.html).
- Connections: the Menus page says new documents take their connection count from the preferences [Menus](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Menus.html), but that preference was removed in 5.1 [Version history](https://ricks-apps.com/osx/sitesucker/history.html) and is not on the Preferences page [Preferences](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Preferences.html).
- Queue viewing: the manual says the queue opens only when idle or paused [Queue](https://ricks-apps.com/osx/sitesucker/archive/6.x/6.2.x/6.2/manuals/en/pgs/Queue.html), but 3.1 allowed viewing it (read-only) during a download [Version history](https://ricks-apps.com/osx/sitesucker/history.html).

### Inferences
- The 6.2 manual is a sound specification for the current release, given how small the later changes are.

### Gaps
- The version history page has no dates.
- Whether the Pro licence includes future major upgrades was not found.
