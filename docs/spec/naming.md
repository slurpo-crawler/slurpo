# File names, version 1

This is the specification of how Slurpo turns a URL into a file path inside a mirror. The bullets under "File names" in section 3 of `docs/plan.md` are the outline; where the two disagree, see "Departures from the plan" at the end.

Everything here is built in phase 2 unless a later phase is named. The code will live in `src/core/naming/`.

## Contents

1. The idea
2. The contract
3. The steps, from URL to candidate paths
4. Media types and extensions
5. Claiming a path
6. When a path is fixed
7. What must be stored
8. Two URLs, one page
9. Writing the files
10. Derived files and attachments
11. Hooks for phase 9
12. Properties the tests check
13. Case table
14. Collision table

Then: departures from the plan, what was settled with the sibling specifications, decisions made here, what this specification assumes about the others, and open questions.

## 1. The idea

Naming has two halves.

- **Candidates.** A pure function turns one URL into a short list of paths. The first is the readable one, called the **plain** path. The others carry a hash of the URL, for example `logo~82adacd3cbd1.png`, and are called **marked** paths. This half knows nothing about other URLs.
- **Claiming.** When two URLs want the same plain path, a fixed ranking of the two URLs decides which one gets it. The other takes its marked path. The ranking looks only at the URLs, never at which came first.

So the order of the crawl does not matter. The same set of saved URLs gives the same tree on every system, with any number of connections, and after any number of interruptions.

| Word | Meaning |
|---|---|
| Segment | A part of the URL path between two slashes. The last one gives the file name; the others give folders. |
| Naming id | The URL without its scheme (step 1). `http` and `https` versions of a URL have the same one. |
| Folded | Put into the common form used to compare names (section 2). |
| Extension | The part after the last dot, if it has the right shape (section 2). |

## 2. The contract

### Candidates

| Input | Type | Notes |
|---|---|---|
| `url` | string | The normalised URL (see the assumptions at the end). |
| `mediaType` | string or null | The media type of the saved answer. Null when the server sent none. |
| `page` | boolean | True when Slurpo treats the answer as an HTML page. In phase 2 that is exactly `text/html` and `application/xhtml+xml`. |
| `folder` | boolean | The site's `ambiguous_as_folder`. |

| Output | Type | Notes |
|---|---|---|
| `id` | string | The naming id. |
| `paths` | list of 2 or 3 strings | Candidates in order of preference: the plain path (left out in the cases of step 10), the marked path with 12 hash characters, the marked path with 24. |
| `rank` | two flags and the id | Used in section 5. |

The function reads no file, database, clock, locale or operating-system setting.

A path is relative to the site's `output` folder, uses `/`, never starts with `/`, and has at least two parts: the host folder and a file name.

### Claim

`claim(candidates, holders)` picks one of the paths, given the paths already held. `holders` maps a folded path to the URL that holds it. It is described in section 5. In the built engine `holders` is the `paths` table of `docs/spec/state-store.md`, reached through the primitives of its `claimPaths` (section 5, "With the store's primitives").

### Two shared definitions

```ts
/** Two names with the same fold can be one file on some system. */
const fold = (s: string) =>
  s.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC");

/** Group 1 is the stem, group 2 the extension. */
const EXTENSION = /^(.+)\.(?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{1,12})$/s;
```

- Both are in `src/core/naming/fold.ts`, which imports nothing, because the state store uses `fold` too. The same file holds `isWellFormedPath`, the store's check of a path (`state-store.md`, section 6).
- `fold` removes differences of letter case and Unicode form. Use the locale-independent functions shown, never `toLocaleLowerCase`. It goes down, up and down again because one pass misses pairs: `ẞ` becomes `ß` first and `ss` only after that.
- An **extension** is 1 to 12 ASCII letters and digits with at least one letter, after a dot that is not the first character. So `v1.2`, `.htaccess` and `end.` have none.

**Limits.** All are fixed numbers, not settings.

| Limit | Value | Measured in |
|---|---|---|
| One file or folder name | 200 | UTF-8 bytes |
| The host folder | 100 | UTF-8 bytes |
| The whole relative path | 240 | UTF-16 code units, which is how Windows counts |
| Query text before it becomes a hash | 64 | UTF-8 bytes |
| Room a folder must leave for the file name | 60 | UTF-16 code units |

**Hashes.** Every hash is SHA-256 of a string's UTF-8 bytes, written in lower-case hex and cut to the first 12 characters (24 for the last candidate). Hex is safe where letter case is ignored.

## 3. The steps, from URL to candidate paths

The steps run in this order.

### Step 1. Naming id

1. If the URL holds any character outside ASCII, percent-encode it as UTF-8 with upper-case hex. A normalised URL has none, so this is only a safety net.
2. Remove `http://` or `https://` from the front. The rest is the **naming id**, for example `example.com/a?x=1`. Hashes use it exactly as it is, still percent-encoded.

`http` and `https` versions of a URL therefore share one path. See "Two schemes" in section 8 for what happens when their content differs.

### Step 2. Split

- The **host text** is everything before the first `/` or `?`, including a port.
- The **query text** is everything after the first `?`. "No `?`" and "a `?` with nothing after it" are different.
- The path between them, without its first `/`, is split at every `/`. The last segment is for the file. The others are folders. Splitting comes before decoding, so an encoded slash (`%2F`) never makes a folder.

### Step 3. Decode

Applied to each segment, and to the query text as one piece:

1. Turn every `%XX` into its byte, once. A `%` not followed by two hex digits stays.
2. If the bytes are valid UTF-8, the result is that text.
3. If not, start again from the encoded text. Decode only `%00` to `%7F` and leave every other `%XX` as written. `caf%E9` stays `caf%E9`. Slurpo does not guess an older character set.

`+` is not turned into a space.

### Step 4. Clean

Applied to each decoded segment, in this order:

1. Convert to Unicode form NFC.
2. Replace each of these with `_`: the characters `<` `>` `:` `"` `/` `\` `|` `?` `*`, the control characters U+0000 to U+001F and U+007F to U+009F, and every code point that Unicode 15.0 leaves unassigned (see below).
3. Replace each dot or space in the run at the end with one `_`. `end...` becomes `end___`. Spaces and dots elsewhere stay, also at the front.
4. An empty segment becomes `_`.
5. If the part before the first dot is a Windows device name, insert `_` right after it. Letter case is ignored, and so are spaces before the dot. The names are `con`, `prn`, `aux`, `nul`, `conin$`, `conout$`, and `com` or `lpt` followed by one of `0` to `9`, `¹`, `²`, `³`. So `nul.tar.gz` becomes `nul_.tar.gz`, while `console` and `com10` are left alone.

A name of dots only becomes underscores, so no URL can climb out of the mirror.

**Unassigned code points.** macOS refuses to create a file whose name holds one. The error is `EILSEQ`. The list is frozen at Unicode 15.0, so names do not change when Node brings newer Unicode data. Commit it as a generated constant, from the code points whose general category is `Cn` in `extracted/DerivedGeneralCategory.txt` of Unicode 15.0. That includes the non-characters such as U+FFFF. Surrogates and private-use code points are not on it. To check it: written as one `XXXX..YYYY` line per range, with at least four upper-case hex digits and a line feed after each, it has 707 ranges and 825,345 code points, and its SHA-256 is `5ada98e18c8fc9f160d81a39a0746af964c918474b9d74a824eb479a91551642`.

### Step 5. Folder names

Each folder segment is decoded and cleaned, and then:

1. **Fold it.** Folder names are always in the folded form, in practice lower case. `/Docs/a.html` and `/docs/b.html` land in one folder `docs` on every system. Without this, Linux would make two folders and macOS and Windows one, spelled however the first file spelled it.
2. Apply the device-name rule of step 4 once more.
3. If it has the shape of a Windows short name, insert `_` after the digits: `progra~1` becomes `progra~1_`. The shape is 3 to 8 UTF-16 code units without a dot, ending in `~` and digits and with something before the `~`, then optionally a dot and up to 3 more code units without a dot. Windows may already use such a name as a second name for a longer one.
4. If it is exactly `_slurpo`, `_generated` or `_long`, append `_`. Slurpo uses these names itself.
5. If it has an extension, append `_`: `jquery.js` becomes `jquery.js_`. Every file has an extension (step 8) and no folder does, so a file and a folder never want the same name.
6. If it is now over 200 bytes, keep as many whole characters as fit in 187 bytes, then add `~` and the 12-character hash of the segment as it stands in the naming id.

### Step 6. Host folder

The host text goes through steps 4 and 5 as if it were a decoded folder segment, with three differences: rule 5 of step 5 is not applied, the limit is 100 bytes (keep 87), and the name `index.html` also gets a `_`, because phase 9 puts a file of that name at the top of the mirror.

- **Port.** The `:` becomes `_` by step 4: `example.com_8443`. Default ports are already gone from a normalised URL.
- **IDN hosts stay in punycode** (`xn--bcher-kva.example`). That is the form in the URL, in DNS and in certificates. It is plain ASCII, so it has no Unicode-form problem, and two look-alike hosts stay visibly different.
- **`www.`** is not removed. `www.example.com` and `example.com` count as one host for `scope`, but they can serve different pages, so each has its own folder.
- An IPv6 address keeps its brackets: `[2001_db8__1]`.

### Step 7. A URL ending in `/`

If the last segment is empty, the file text is `index`. Step 8 then gives it an extension, so a page becomes `index.html`. `ambiguous_as_folder` changes nothing here.

Otherwise the file text is the last segment, decoded and cleaned. Its letter case is kept.

### Step 8. Extension

1. If the URL is a page, the file text has no extension, the last segment is not empty, and `ambiguous_as_folder` is true: turn the last segment into one more folder by step 5, and set the file text to `index`.
2. Look at the extension of the file text and at the media type (section 4).
   - **It fits:** split the file text there. The stem is what comes before the dot. The extension is kept as written, so `.JPG` stays `.JPG`.
   - **It does not fit, or there is none:** the whole file text is the stem and the default extension of the media type is added. `page.php` becomes `page.php.html`. The old extension is never removed, so `/photo.jpg` and `/photo.png` stay apart when both answer with WebP.

Only the last extension counts: `archive.tar.gz` has the extension `gz`.

### Step 9. Query

If there is a `?`, add `@` and the query to the end of the stem, before the extension: `style.css?ver=6.4.2` becomes `style@ver=6.4.2.css`.

- The query is decoded by step 3, then rules 1 and 2 of step 4 are applied to it.
- If the result is over 64 bytes, use the 12-character hash of the query text as it stands in the naming id: `a@2b6c3f7f12b1.html`.
- An empty query adds just `@`.
- The query never supplies the extension.

### Step 10. Plain path

1. If the stem is 3 to 8 UTF-16 code units without a dot, ending in `~` and digits and with something before the `~`, add `_` to it (the Windows short name again).
2. The plain path is the host folder, the folders, and `<stem>.<extension>`, joined with `/`.
3. **There is no plain path**, and the list starts with the marked one, when any of these is true:
   - the file name is over 200 bytes;
   - the path is over 240 code units;
   - the folded stem ends in `~` and exactly 12 or 24 hex digits. Such a name looks like a marked path, and this keeps the two kinds apart.

### Step 11. Marked paths

For a hash length of 12 and then 24:

1. The tail is `~`, that many characters of the hash of the naming id, a dot and the extension.
2. The room is 240 minus the length of the folder part and its `/`. If the room is under 60, use the folder `<host folder>/_long` instead and work out the room again.
3. Cut the stem at a whole code point, so that stem and tail fit in 200 bytes and in the room.
4. The marked path is the folder, `/`, the cut stem and the tail.

A path that is too long keeps its folders when it can. When the folders themselves are too long, the file goes into `_long`, directly under the host.

## 4. Media types and extensions

Take the media type up to the first `;`, trim it and lower-case it. Replace another spelling by the usual one (second table). For a page whose type is not `application/xhtml+xml`, use `text/html`. Compare extensions without regard to case.

The first extension in each row is the default.

| Media type | Extensions that fit |
|---|---|
| `text/html` | `html`, `htm` |
| `application/xhtml+xml` | `xhtml`, `xht`, `html`, `htm` |
| `text/css` | `css` |
| `text/javascript` | `js`, `mjs`, `cjs` |
| `application/json` | `json`, `map`, `webmanifest`, `geojson`, `jsonld` |
| `application/manifest+json` | `webmanifest`, `json` |
| `application/ld+json` | `jsonld`, `json` |
| `application/xml` | `xml`, `rss`, `atom`, `xsl`, `xslt`, `xsd`, `rdf`, `kml`, `gpx`, `svg` |
| `application/rss+xml` | `rss`, `xml` |
| `application/atom+xml` | `atom`, `xml` |
| `application/wasm` | `wasm` |
| `image/jpeg` | `jpg`, `jpeg`, `jpe`, `jfif` |
| `image/png` | `png`, `apng` |
| `image/apng` | `apng`, `png` |
| `image/gif` | `gif` |
| `image/webp` | `webp` |
| `image/avif` | `avif` |
| `image/heic` | `heic`, `heif` |
| `image/svg+xml` | `svg`, `svgz` |
| `image/x-icon` | `ico`, `cur` |
| `image/bmp` | `bmp`, `dib` |
| `image/tiff` | `tif`, `tiff` |
| `font/woff` | `woff` |
| `font/woff2` | `woff2` |
| `font/ttf` | `ttf`, `otf` |
| `font/otf` | `otf`, `ttf` |
| `application/vnd.ms-fontobject` | `eot` |
| `audio/mpeg` | `mp3`, `mpga`, `mp2` |
| `audio/mp4` | `m4a`, `mp4`, `m4b` |
| `audio/aac` | `aac` |
| `audio/ogg` | `ogg`, `oga`, `opus` |
| `audio/wav` | `wav` |
| `audio/flac` | `flac` |
| `audio/webm` | `weba`, `webm` |
| `video/mp4` | `mp4`, `m4v` |
| `video/webm` | `webm` |
| `video/ogg` | `ogv`, `ogg` |
| `video/quicktime` | `mov`, `qt` |
| `video/mp2t` | `ts`, `m2ts` |
| `application/vnd.apple.mpegurl` | `m3u8`, `m3u` |
| `text/vtt` | `vtt` |
| `application/pdf` | `pdf` |
| `application/epub+zip` | `epub` |
| `application/rtf` | `rtf` |
| `application/msword` | `doc`, `dot` |
| `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | `docx` |
| `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | `xlsx` |
| `application/vnd.openxmlformats-officedocument.presentationml.presentation` | `pptx` |
| `text/csv` | `csv` |
| `text/markdown` | `md`, `markdown` |
| `text/calendar` | `ics` |
| `application/zip` | `zip`, `jar`, `apk`, `epub`, `docx`, `xlsx`, `pptx`, `odt`, `ods`, `odp`, `cbz`, `kmz`, `xpi` |
| `application/gzip` | `gz`, `tgz`, `svgz` |
| `application/x-tar` | `tar` |
| `application/x-7z-compressed` | `7z` |
| `application/vnd.rar` | `rar`, `cbr` |
| `application/x-bzip2` | `bz2`, `tbz2` |
| `application/x-xz` | `xz`, `txz` |

Other spellings:

| Usual type | Also sent as |
|---|---|
| `text/javascript` | `application/javascript`, `application/x-javascript`, `application/ecmascript`, `text/ecmascript`, `text/x-javascript` |
| `application/json` | `text/json` |
| `application/xml` | `text/xml` |
| `image/jpeg` | `image/jpg`, `image/pjpeg` |
| `image/png` | `image/x-png` |
| `image/x-icon` | `image/vnd.microsoft.icon`, `image/ico` |
| `image/bmp` | `image/x-ms-bmp` |
| `image/heic` | `image/heif` |
| `image/svg+xml` | `image/svg` |
| `font/woff` | `application/font-woff`, `application/x-font-woff` |
| `font/woff2` | `application/font-woff2` |
| `font/ttf` | `application/x-font-ttf`, `application/x-font-truetype`, `font/sfnt` |
| `font/otf` | `application/x-font-otf`, `application/x-font-opentype` |
| `audio/mpeg` | `audio/mp3` |
| `audio/mp4` | `audio/x-m4a`, `audio/m4a` |
| `audio/wav` | `audio/x-wav`, `audio/wave` |
| `audio/flac` | `audio/x-flac` |
| `audio/ogg` | `application/ogg` |
| `video/mp4` | `video/x-m4v` |
| `application/vnd.apple.mpegurl` | `application/x-mpegurl`, `audio/mpegurl`, `audio/x-mpegurl` |
| `application/pdf` | `application/x-pdf` |
| `application/rtf` | `text/rtf` |
| `text/csv` | `application/csv` |
| `text/markdown` | `text/x-markdown` |
| `application/zip` | `application/x-zip-compressed` |
| `application/gzip` | `application/x-gzip` |
| `application/vnd.rar` | `application/x-rar-compressed`, `application/x-rar` |

Types that are not in the first table:

| Media type | Extensions that fit | Default |
|---|---|---|
| `text/plain` | Any, except `html`, `htm`, `xhtml` and `xht` | `txt` |
| `application/octet-stream`, any other type, or none | Any | `bin` |

Servers often send `text/plain` or `application/octet-stream` for files they do not know, so the URL's own extension is trusted there. A plain-text answer never gets a page's extension, because a browser would then run it as a page.

The table is part of naming version 1. Adding a type later changes names, but only for URLs that have no stored path yet.

## 5. Claiming a path

A URL claims a path when its answer has been downloaded in full and is about to be saved. Redirects, errors and skipped URLs claim nothing. A URL whose naming id already holds a path does not claim again, except as section 6 describes. Claims are made one at a time.

### Rank

When two URLs want one path, compare in this order:

1. A URL whose path ends in `/` and has no query beats one that is not like that.
2. An **exact** URL beats one that is not. Exact means the plain path is the URL spelled out: the host folder, `/`, and the decoded but not cleaned segments joined with `/`, plus `index.<extension>` if the last segment is empty, equal the plain path.
3. The naming id that is greater, compared byte by byte, wins. This tends to pick the more readable one, because lower-case letters sort after capitals, `%` and `:`.

Naming ids are unique, so there is always one winner.

### The rule

```
claim(url, from = 0):
  for path in url.paths, starting at index from:
    holder = holders[fold(path)]
    if there is no holder:         url takes path; stop
    if holder is this naming id:   nothing to do; stop
    if holder is not fixed, and url beats holder by rank:
        url takes path
        claim(holder, index of path in holder.paths + 1)
        stop
  fail: "no free path for <url>"
```

"Fixed" is explained in section 6. The failure needs two 96-bit hashes to agree. It ends the run with an internal error, never with a shared file.

### With the store's primitives

A claim runs inside one `claimPaths` call of `state-store.md`, section 6, which is one transaction. The words above map like this:

| Above | `PathClaims` |
|---|---|
| `holders[fold(path)]` | `holder(fold(path))`. It gives the holder's URL, which candidate it is on, and whether it is fixed. |
| The path this URL holds already | `held(id)` |
| "url takes path" on a free path | `take(id, { path, candidate, mediaType, page, wanted })`. `wanted` is the folded form of the first candidate the URL tried and did not get. |
| "url takes path" from a provisional holder | `vacate(holder)`, then `take` for the winner, then the claim of the old holder from its next candidate. |
| A URL gives up its path (section 6) | `vacate(id)`, then for each of `losers(key)` a claim from its first candidate. |
| The other scheme of the same naming id holds the path (section 8) | `handOver(from, to)`, or the engine records an alias. `engine.md`, section 3, has the cases. |

If the function throws, nothing is written. The store adds the pending moves of section 6 by itself, from what the call changed.

The keys are folded whole paths, so names that differ only by letter case or by Unicode form collide here on every system, also on Linux, where the disk would have kept them apart.

### Why the order does not matter

- Each URL tries its candidates in a fixed order. Each path always prefers the better-ranked URL, and a URL that loses a path never tries that path again. This is the deferred-acceptance method of Gale and Shapley. Its result is the same whatever order the URLs arrive in.
- In plain words: the best-ranked URL of all that want a plain path ends up with it, and every other one ends up on its marked path. A marked path depends only on its own URL.
- What the crawl does in between does not matter either. An interrupted crawl has made some of the claims. Continuing it makes the rest.

The result depends on the **set** of saved URLs and their media types. If two runs save different sets, for example because `limits.max_files` stopped them at different points, the trees differ for that reason, and this specification does not change it.

## 6. When a path is fixed

A path is **provisional** when it is claimed. All provisional paths of a site become **fixed** when a crawl of that site finishes: its queue ran empty, or `limits.max_files` ended it. A crawl that was killed, stopped by the user, ended because an anchor host was closed, or ended by a login problem fixes nothing. Localizing does not fix anything either. `state-store.md`, section 10, records the fact (`endRun` with `crawlFinished`).

| State | What can happen to the path |
|---|---|
| Provisional | It may change if a better-ranked URL claims it. In practice that happens at most once, from the plain path to the marked one. The rare exception is a URL that gives up its path, described below. |
| Fixed | It never changes, even if a better-ranked URL appears in a later run. That URL takes its marked path. |

This is what makes the tree after an interruption equal to the uninterrupted one. A rule that fixed a path at once would make the result depend on which page happened to be read first.

Later changes do not move a fixed path:

- **A changed setting** (`ambiguous_as_folder`, or `naming` in phase 9) applies only to URLs without a path. When the stored settings differ from the current ones, `slurpo mirror` prints one notice that existing files keep their names and that a new mirror needs an empty state folder and output folder.
- **A newer naming version** works the same way.
- **A pruned file** (phase 3) keeps its path reserved, so another URL never takes it over.
- **A removed winner** does not give its plain path to the loser.

One consequence: a mirror updated for a year and a mirror made today can differ in which of two colliding URLs has the plain name. Nothing else differs.

**The one exception (phase 3).** If a later answer has a media type that the stored path's extension no longer fits, for example a page that became a PDF, the URL gives up its path and claims again. The old file is deleted. The new path is provisional until that crawl finishes. Without this a browser would open the file as the wrong type. Phase 2 never fetches a saved URL again, so there it can happen only between two schemes (section 8).

**Giving up a path.** When a URL gives up a path, every URL that lost that path to it and is itself still provisional claims again, starting with its first candidate. The collision record says which URLs those are. The result is then the same as if the old claim had never been made. The same happens when a URL that claimed a path ends without a file, for example because the process was killed after the claim and the server then answered with a redirect: the store vacates the path and names the losers (`reclaim` in `state-store.md`, section 6), and the engine lets them claim again.

### Moving a file

When a URL loses a provisional path and its file is already on disk, the file moves. Pages are written by the localizer, so during a first crawl only other files (images, scripts, fonts) are affected. `state-store.md`, section 6 ("Carrying out moves"), owns the procedure. What naming needs from it, to survive a kill at any moment:

1. In one transaction, the new owner's path, the loser's new path, and one **pending move** (URL, old path, new path, and the hash of the file that is meant) for each loser are stored. One claim can displace several URLs in a chain. Their moves are numbered in the order they were made.
2. The moves are carried out, highest number first. For each one: if the file at the old path has the recorded hash, it is renamed to the new path and replaces whatever is there. If the old path is empty or holds other content, nothing is renamed. Then that pending move is deleted from the database.
3. Only then is the new owner's file written.

At the start of every run, and before localizing, the pending moves that are left are carried out in the same way.

Why the hash, and why the move replaces what is at the new path: when the state folder was lost and the mirror kept, the new path can hold a file of the previous mirror. An earlier wording here ("rename if there is a file at the old path and none at the new one") would have kept that old file under the new name and let the winner overwrite the fresh one. The check of the hash gives the protection that "none at the new one" was for: a move that is replayed after a kill finds the old path empty, or holding the new owner's file with another hash, and carries nothing off.

The three steps hold under this rule at every point of a kill:

| Killed | On disk | The next start |
|---|---|---|
| After step 1 | Every file is still at its old path. | Replays all moves, highest first, so a chain never overwrites a file that has not moved yet. |
| Between two moves | The moved files are at their new paths, their moves deleted. | Replays the rest. |
| After a rename, before its move is deleted | The old path is empty. | The move finds nothing and is deleted. |
| After step 2 | No move is left. The new owner has the path and no file. | The new owner is fetched again and writes its file. |
| After step 3, before the save is recorded | The new owner's file is at the path. No move is left. | The new owner is fetched again and writes the same path again. |

## 7. What must be stored

`docs/spec/state-store.md` decides the tables. These are the facts it must hold for each site.

| Fact | Per | Why |
|---|---|---|
| Naming id | saved URL | `http` and `https` rows share it. |
| Assigned path | naming id | The answer to "where is this URL?". |
| Folded path, unique within the site | naming id | Finds the holder. The unique rule stops two URLs sharing a file even if the code is wrong. |
| Which candidate it is: 0, 1 or 2 in the list | naming id | A URL that is displaced continues from the next one. |
| Provisional or fixed | naming id | Section 6. |
| Media type and `page` used for the claim | naming id | To rebuild the candidates, and to notice a type that no longer fits. |
| Collision record: the path wanted, and the naming id that holds it | naming id on a marked path because of a collision | For reports, and for section 8. |
| Pending moves: naming id, old path, new path, the hash of the file, number | move | Section 6. |
| Naming version (`1`), and the naming settings in use | site | To notice a change. |

The path is stored with its claim in one transaction, before the file is written.

If the state folder is lost, for example in a fresh container, the next crawl claims everything again from nothing. It gives the same tree as any other first crawl of the same content.

## 8. Two URLs, one page

### `/` and `/index.html`

On a static host these are the same page and no redirect says so (E1, finding 4). Slurpo cannot know it from the URLs, and on a dynamic site they may differ. So:

- `/index.html` alone gets `index.html`, and `/` alone gets `index.html`.
- When both are saved, `/` gets `index.html` by the first rank rule, and `/index.html` gets `index~<hash>.html`.
- If they turn out to be the same page, the next rule stops the mirror from holding it twice.

### Twins

The loser of a collision is a **twin** of the winner when all of these are true:

- both are pages with the same media type;
- the bytes the server sent are identical (same SHA-256);
- their naming ids are identical up to and including the last `/` of the path, so relative links in them mean the same thing.

The localizer treats a twin as the same page: it does not write the twin's file, and links to the twin point at the winner's file. If a file from an earlier pass exists at the twin's path, it is deleted.

- This is decided again in every localize pass, from stored facts, so it does not depend on order. If the two pages differ one day, the twin's file appears at the path it has had all along.
- The twin keeps its own assigned path. Assigned paths stay unique.
- The rule also covers `/a` and `/a.html`, and `/Page` and `/page` on servers that ignore case.

On site B this gives one home page, `index.html`, with every link pointing at it.

### Two schemes

`http` and `https` versions of a URL have one naming id, one path and one file. `state-store.md`, section 7, holds the pair as two rows: one of them holds the path, and the other is an **alias** of it. If both are saved, the `https` content is kept, whichever came first. The `http` content is kept only while there is no saved `https` answer. The media type of the kept answer decides the path: if the `https` answer leads to other candidates than the `http` one did, the URL gives up its path and claims again (section 6). If their bytes differ, the run log gets one warning that names the URL. No second file is made.

## 9. Writing the files

- **Unicode form.** Paths are written in NFC. Linux and Windows store the characters they are given. APFS on macOS also stores them as given, but treats NFC and NFD forms as the same name. So listing the folder gives the same names on all three. Only the older HFS+ format turns names into NFD; code that compares a folder listing with stored paths must convert the listing to NFC first.
- **Replacing a file whose name differs only by case.** On APFS, renaming a temporary file to `a.jpg` when `A.jpg` exists replaces the content but keeps the old name `A.jpg`. A write must therefore first delete an existing entry whose spelling is not the wanted one. This arises when the state folder was lost but the mirror was not.
- **Long paths on Windows.** The full path is the output folder plus up to 240 code units, so it can pass the classic limit of 260. Slurpo gives Node absolute paths, and property 7 in section 12 checks on the Windows runner that this works, with an output folder that takes the total past 260. Other Windows programs may need long paths turned on.
- **Characters that are special in links.** Names can contain `%`, `#`, `&`, `[`, spaces and any Unicode letter. A link to such a file must be percent-encoded. `100%.html` is linked as `100%25.html`.
- **Temporary files** never use a name that a URL can get. The folder `_slurpo/` at the top of the mirror is free for them. `_slurpo/_tmp/` holds files being written (`state-store.md`, section 2), and `_slurpo/_state/` the state of `slurpo get` (`engine.md`, section 4).

## 10. Derived files and attachments

| What | Where | Phase |
|---|---|---|
| A file made by a tool | `derived/<site>/<tool>/<output>`, where `{path}` in the tool's `output` is the assigned path | 6 |
| A file attached to a page | `_slurpo/<tool>/<same path as under derived/<site>/<tool>/>`, in the mirror | 7 |
| Images made from canvas and blobs | A folder named `_generated`; its place is set in `docs/spec/rendering.md` | 4 |
| The start page of the mirror | `index.html` at the top of the mirror | 9 |

What later phases can rely on:

- `example.com/img/a.png` with `output: "{path}.txt"` becomes `derived/<site>/ocr/example.com/img/a.png.txt`.
- Assigned paths are unique after folding, so results named `{path}` plus a fixed ending are unique too.
- No URL produces a folder named `_slurpo` or `_generated`, or anything at the top of the mirror except host folders.
- Tool names start with a letter or digit, so other names under `_slurpo/` that start with `_` are free for Slurpo.
- The 200 and 240 limits cover the assigned path only. A derived path is longer.
- The index of derived files must be keyed by naming id, not by path. After an unfinished crawl a provisional path can still move, and the derived file is then made again.

## 11. Hooks for phase 9

These keys are accepted today with a "not available yet" notice. This is where they attach, so phase 9 does not have to change the steps.

| Key | Where it attaches |
|---|---|
| `file_types.replace`, `file_types.html` | Before step 1. They change the inputs `mediaType` and `page`. |
| `naming.replace` | After step 4. The cleaned host text and segments are joined with `/`, the rows are applied in order, and the result is split again and goes on from step 4. Whatever a row produces is therefore still safe and within the limits. Hashes and rank still use the original URL. |
| `naming.content_disposition: use` | At step 7. The file name in the header replaces the decoded last segment, also for a URL ending in `/`. Any folder part in it is dropped. Rule 1 of step 8 and step 9 are skipped, so the query is not added. An unusable header is ignored. |

With `content_disposition: ignore`, the default and the only behaviour in phase 2, the header is not read. Names then depend only on the URL and the media type.

## 12. Properties the tests check

Generate random URLs from a small alphabet that provokes trouble: letters in both cases, dots, spaces, `%2F`, device names, `index`, `.html`, `~`, `@`, `_`, 12 hex digits, NFC and NFD forms, long runs, empty segments.

1. **Unique.** Distinct naming ids never share a path, and their folded paths differ too. Distinct normalised URLs share a path only when they differ in nothing but `http` and `https`.
2. **Order-free.** Claiming the same set in any order gives the same assignment.
3. **No file is also a folder.** No folded path is the folder part of another.
4. **Valid everywhere.** Every path meets all of these:
   - at least two parts, none empty;
   - each part at most 200 bytes, the whole at most 240 code units;
   - no forbidden, control or unassigned character;
   - no part ends in a dot or space;
   - no part is a device name, with or without an extension, or has the shape of a Windows short name;
   - every part is in NFC;
   - the last part has an extension, no folder below the host folder has one, and every folder is folded.
5. **Repeatable.** The same input gives the same output, and `fold(fold(x))` equals `fold(x)`.
6. **Fixed means fixed.** With some holders fixed, no later claim changes them.
7. **Real files.** Every path of sections 13 and 14 is created on the disk of each CI system. Listing the folder gives exactly those paths.
8. **Interrupted.** Stopping after any claim or any part of a move, then continuing, gives the same tree.

## 13. Case table

This table is the test fixture. Each row stands alone: the URL is the only one saved, so the path is its first candidate.

Rows 58 and 105 hold URLs that are not normalised: raw letters, and an empty query, which `urls-and-rules.md` drops. They test the function on its own. A crawl never hands it such a URL.

- `«x×n»` means `x` repeated `n` times, in the URL and in the path.
- "Setting" is `folder` when `ambiguous_as_folder` is true.
- "none" means the server sent no media type.
- `page` is true for `text/html`.
- "Steps" names the steps of section 3 that decide the row.

### Layout, hosts and ports

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 1 | `https://example.com/` | `text/html` | – | `example.com/index.html` | 6, 7 |
| 2 | `http://example.com/` | `text/html` | – | `example.com/index.html` | 1: `http` and `https` share |
| 3 | `https://www.example.com/` | `text/html` | – | `www.example.com/index.html` | 6: `www.` is a separate folder |
| 4 | `https://example.com:8443/a.html` | `text/html` | – | `example.com_8443/a.html` | 6: port |
| 5 | `http://example.com:443/a.html` | `text/html` | – | `example.com_443/a.html` | 6: not the default port of `http` |
| 6 | `https://xn--bcher-kva.example/` | `text/html` | – | `xn--bcher-kva.example/index.html` | 6: IDN stays punycode |
| 7 | `https://xn--truyn-471b.example/a.html` | `text/html` | – | `xn--truyn-471b.example/a.html` | 6: IDN stays punycode |
| 8 | `http://127.0.0.1:8080/a.html` | `text/html` | – | `127.0.0.1_8080/a.html` | 6 |
| 9 | `http://[2001:db8::1]:8080/a.html` | `text/html` | – | `[2001_db8__1]_8080/a.html` | 4, 6: `[` and `]` stay, `:` is replaced |
| 10 | `https://aux.example.com/` | `text/html` | – | `aux_.example.com/index.html` | 4, 6: device name |
| 11 | `https://example.com./` | `text/html` | – | `example.com_/index.html` | 4, 6: trailing dot |
| 12 | `https://_slurpo/` | `text/html` | – | `_slurpo_/index.html` | 6: Slurpo's own name |
| 13 | `https://«a×60».«b×60».example/` | `text/html` | – | `«a×60».«b×26»~596f2880f0f0/index.html` | 6: host over 100 bytes |

### Folders and pages

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 14 | `https://example.com/docs/` | `text/html` | – | `example.com/docs/index.html` | 7 |
| 15 | `https://example.com/docs/` | `text/html` | folder | `example.com/docs/index.html` | 7: setting has no effect here |
| 16 | `https://example.com/docs/intro` | `text/html` | – | `example.com/docs/intro.html` | 8 |
| 17 | `https://example.com/docs/intro` | `text/html` | folder | `example.com/docs/intro/index.html` | 8: as folder |
| 18 | `https://example.com/docs/intro.html` | `text/html` | – | `example.com/docs/intro.html` | 8: extension fits |
| 19 | `https://example.com/docs/intro.html` | `text/html` | folder | `example.com/docs/intro.html` | 8: has an extension |
| 20 | `https://example.com/docs/intro.htm` | `text/html` | – | `example.com/docs/intro.htm` | 8: extension fits |
| 21 | `https://example.com/INDEX.HTML` | `text/html` | – | `example.com/INDEX.HTML` | 8: file names keep their case |
| 22 | `https://example.com/index.html` | `text/html` | – | `example.com/index.html` | 8: E1, on its own |
| 23 | `https://example.com/Docs/API/Intro.html` | `text/html` | – | `example.com/docs/api/Intro.html` | 5: folders are folded, files are not |
| 24 | `https://example.com/a//b.html` | `text/html` | – | `example.com/a/_/b.html` | 4: empty segment |
| 25 | `https://example.com//` | `text/html` | – | `example.com/_/index.html` | 4, 7: empty segment |
| 26 | `https://example.com/story/2/` | `text/html` | – | `example.com/story/2/index.html` | 7: E1, site A chapter |
| 27 | `https://example.com/v1.2` | `text/html` | – | `example.com/v1.2.html` | 8: `2` is not an extension |
| 28 | `https://example.com/v1.2/notes` | `text/html` | – | `example.com/v1.2/notes.html` | 5: `2` is not an extension |
| 29 | `https://example.com/v1.2` | `text/html` | folder | `example.com/v1.2/index.html` | 8: as folder |
| 30 | `https://example.com/jquery.js/readme.txt` | `text/plain` | – | `example.com/jquery.js_/readme.txt` | 5: folder that looks like a file |
| 31 | `https://example.com/index.php/2020/post` | `text/html` | – | `example.com/index.php_/2020/post.html` | 5: folder that looks like a file |
| 32 | `https://example.com/.well-known/security.txt` | `text/plain` | – | `example.com/.well-known/security.txt` | 5: a leading dot is not an extension |
| 33 | `https://example.com/_generated/a.png` | `image/png` | – | `example.com/_generated_/a.png` | 5: Slurpo's own name |
| 34 | `https://example.com/api/` | `application/json` | – | `example.com/api/index.json` | 7: type gives the extension |

### Extension and media type

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 35 | `https://example.com/page.php` | `text/html` | – | `example.com/page.php.html` | 8: wrong extension |
| 36 | `https://example.com/page.php` | `text/html` | folder | `example.com/page.php.html` | 8: has an extension |
| 37 | `https://example.com/photo.jpg` | `image/jpeg` | – | `example.com/photo.jpg` | 8 |
| 38 | `https://example.com/IMG_2031.JPG` | `image/jpeg` | – | `example.com/IMG_2031.JPG` | 8: compared without case, kept as written |
| 39 | `https://example.com/photo.jpg` | `image/webp` | – | `example.com/photo.jpg.webp` | 8: wrong extension |
| 40 | `https://example.com/photo` | `image/jpg` | – | `example.com/photo.jpg` | 8: other spelling of `image/jpeg` |
| 41 | `https://example.com/avatar/123` | `image/png` | – | `example.com/avatar/123.png` | 8: no extension |
| 42 | `https://example.com/style.css` | `text/css; charset=UTF-8` | – | `example.com/style.css` | 8: parameters dropped |
| 43 | `https://example.com/style.php` | `text/css` | – | `example.com/style.php.css` | 8: wrong extension |
| 44 | `https://example.com/app.js` | `application/javascript` | – | `example.com/app.js` | 8: other spelling |
| 45 | `https://example.com/app.js.map` | `application/json` | – | `example.com/app.js.map` | 8 |
| 46 | `https://example.com/archive.tar.gz` | `application/gzip` | – | `example.com/archive.tar.gz` | 8: only the last extension counts |
| 47 | `https://example.com/LICENSE` | `text/plain` | – | `example.com/LICENSE.txt` | 8: no extension |
| 48 | `https://example.com/readme.md` | `text/plain` | – | `example.com/readme.md` | 8: plain text keeps its extension |
| 49 | `https://example.com/page.html` | `text/plain` | – | `example.com/page.html.txt` | 8: plain text never becomes a page |
| 50 | `https://example.com/setup.exe` | `application/octet-stream` | – | `example.com/setup.exe` | 8: general type |
| 51 | `https://example.com/download` | `application/octet-stream` | – | `example.com/download.bin` | 8: general type, no extension |
| 52 | `https://example.com/data.xyz` | none | – | `example.com/data.xyz` | 8: no media type |
| 53 | `https://example.com/data` | none | – | `example.com/data.bin` | 8: no media type, no extension |
| 54 | `https://example.com/report.docx` | `application/zip` | – | `example.com/report.docx` | 8 |
| 55 | `https://example.com/.htaccess` | `text/plain` | – | `example.com/.htaccess.txt` | 8: a leading dot is not an extension |

### Vietnamese and other Unicode

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 56 | `https://example.com/truyen-ma/ngoi-nha-hoang/` | `text/html` | – | `example.com/truyen-ma/ngoi-nha-hoang/index.html` | 7 |
| 57 | `https://example.com/truy%E1%BB%87n-ma/ng%C3%B4i-nh%C3%A0-hoang/` | `text/html` | – | `example.com/truyện-ma/ngôi-nhà-hoang/index.html` | 3: decoded |
| 58 | `https://example.com/truyện-ma/ngôi-nhà-hoang/` | `text/html` | – | `example.com/truyện-ma/ngôi-nhà-hoang/index.html` | 1, 3: same result as the row above |
| 59 | `https://example.com/Truy%E1%BB%87n%20c%C6%B0%E1%BB%9Di/%C4%90%E1%BB%93ng%20h%E1%BB%93` | `text/html` | – | `example.com/truyện cười/Đồng hồ.html` | 3, 5, 8: folder folded, file kept |
| 60 | `https://example.com/truye%CC%A3%CC%82n.html` | `text/html` | – | `example.com/truyện.html` | 4: written as NFC |
| 61 | `https://example.com/%E1%BA%A2nh-1.jpg` | `image/jpeg` | – | `example.com/Ảnh-1.jpg` | 3 |
| 62 | `https://example.com/tim-kiem?q=ma%20tr%C6%A1i` | `text/html` | – | `example.com/tim-kiem@q=ma trơi.html` | 9: decoded |
| 63 | `https://example.com/stra%C3%9Fe/a.html` | `text/html` | – | `example.com/strasse/a.html` | 5: folder folded |
| 64 | `https://example.com/%E7%89%A9%E8%AA%9E/%E7%AC%AC%E4%B8%80%E8%A9%B1` | `text/html` | – | `example.com/物語/第一話.html` | 3 |
| 65 | `https://example.com/%F0%9F%91%BB.html` | `text/html` | – | `example.com/👻.html` | 3 |
| 66 | `https://example.com/caf%E9.html` | `text/html` | – | `example.com/caf%E9.html` | 3: not UTF-8 |
| 67 | `https://example.com/caf%E9%20noir.html` | `text/html` | – | `example.com/caf%E9 noir.html` | 3: not UTF-8, ASCII still decoded |
| 68 | `https://example.com/a%CD%B8b.html` | `text/html` | – | `example.com/a_b.html` | 4: unassigned code point |

### Names Windows cannot hold

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 69 | `https://example.com/CON` | `text/html` | – | `example.com/CON_.html` | 4: device name |
| 70 | `https://example.com/con.html` | `text/html` | – | `example.com/con_.html` | 4: device name with extension |
| 71 | `https://example.com/nul.tar.gz` | `application/gzip` | – | `example.com/nul_.tar.gz` | 4: device name before the first dot |
| 72 | `https://example.com/aux/a.html` | `text/html` | – | `example.com/aux_/a.html` | 4: device name |
| 73 | `https://example.com/COM1/LPT9.txt` | `text/plain` | – | `example.com/com1_/LPT9_.txt` | 4: device names |
| 74 | `https://example.com/console.html` | `text/html` | – | `example.com/console.html` | 4: not a device name |
| 75 | `https://example.com/com10` | `text/html` | – | `example.com/com10.html` | 4: not a device name |
| 76 | `https://example.com/con?x=1` | `text/html` | – | `example.com/con_@x=1.html` | 4, 9 |
| 77 | `https://example.com/a:b` | `text/html` | – | `example.com/a_b.html` | 4: `:` |
| 78 | `https://example.com/wiki/Category:Ghosts` | `text/html` | – | `example.com/wiki/Category_Ghosts.html` | 4: `:` |
| 79 | `https://example.com/a%3Cb%3E%22c%22%7Cd%2A.html` | `text/html` | – | `example.com/a_b__c__d_.html` | 4: forbidden characters |
| 80 | `https://example.com/a%2Fb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded slash |
| 81 | `https://example.com/a%5Cb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded backslash |
| 82 | `https://example.com/a%3Fb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded question mark |
| 83 | `https://example.com/..%2F..%2Fetc%2Fpasswd` | `text/plain` | – | `example.com/.._.._etc_passwd.txt` | 4: no way out of the mirror |
| 84 | `https://example.com/a%00b%1F.html` | `text/html` | – | `example.com/a_b_.html` | 4: control characters |
| 85 | `https://example.com/a%0Ab.html` | `text/html` | – | `example.com/a_b.html` | 4: control character |
| 86 | `https://example.com/end.` | `text/html` | – | `example.com/end_.html` | 4: trailing dot |
| 87 | `https://example.com/end.../a.html` | `text/html` | – | `example.com/end___/a.html` | 4: trailing dots |
| 88 | `https://example.com/end%20` | `text/html` | – | `example.com/end_.html` | 4: trailing space |
| 89 | `https://example.com/end.%20./a.html` | `text/html` | – | `example.com/end___/a.html` | 4: trailing dots and spaces |
| 90 | `https://example.com/.../a.html` | `text/html` | – | `example.com/___/a.html` | 4: only dots |
| 91 | `https://example.com/%20lead.html` | `text/html` | – | `example.com/ lead.html` | 4: a leading space is kept |
| 92 | `https://example.com/progra~1/a.html` | `text/html` | – | `example.com/progra~1_/a.html` | 5: Windows short name |
| 93 | `https://example.com/abc~1.js` | `text/javascript` | – | `example.com/abc~1_.js` | 10: Windows short name |
| 94 | `https://example.com/--help;%20rm%20-rf%20x%20%25s%20[0].png` | `image/png` | – | `example.com/--help; rm -rf x %s [0].png` | 3: hostile but valid |
| 95 | `https://example.com/100%25.html` | `text/html` | – | `example.com/100%.html` | 3 |
| 96 | `https://example.com/100%2525.html` | `text/html` | – | `example.com/100%25.html` | 3: decoded once |

### Query strings

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 97 | `https://example.com/list?page=2` | `text/html` | – | `example.com/list@page=2.html` | 9 |
| 98 | `https://example.com/?page=2` | `text/html` | – | `example.com/index@page=2.html` | 7, 9 |
| 99 | `https://example.com/list.php?page=2&sort=az` | `text/html` | – | `example.com/list.php@page=2&sort=az.html` | 8, 9 |
| 100 | `https://example.com/list?page=2` | `text/html` | folder | `example.com/list/index@page=2.html` | 8, 9 |
| 101 | `https://example.com/style.css?ver=6.4.2` | `text/css` | – | `example.com/style@ver=6.4.2.css` | 9: before the extension |
| 102 | `https://example.com/photo.jpg?w=300` | `image/webp` | – | `example.com/photo.jpg@w=300.webp` | 8, 9 |
| 103 | `https://example.com/get?file=a.js` | `text/plain` | – | `example.com/get@file=a.js.txt` | 9: the query never gives the extension |
| 104 | `https://example.com/a?next=/b/c?d` | `text/html` | – | `example.com/a@next=_b_c_d.html` | 4, 9: forbidden characters |
| 105 | `https://example.com/a?` | `text/html` | – | `example.com/a@.html` | 9: empty query |
| 106 | `https://example.com/a?q=caf%E9` | `text/html` | – | `example.com/a@q=caf%E9.html` | 3, 9: not UTF-8 |
| 107 | `https://example.com/a?«q×64»` | `text/html` | – | `example.com/a@«q×64».html` | 9: 64 bytes, kept |
| 108 | `https://example.com/a?«q×65»` | `text/html` | – | `example.com/a@2b6c3f7f12b1.html` | 9: 65 bytes, hashed |
| 109 | `https://example.com/a?q=«%E1%BB%87×21»` | `text/html` | – | `example.com/a@1e77d7a78630.html` | 9: 65 bytes after decoding, hashed |
| 110 | `https://example.com/admin-ajax.php?action=load&token=«0×300»` | `application/json` | – | `example.com/admin-ajax.php@292cedacad68.json` | 8, 9: hashed |

### Long names and paths

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 111 | `https://example.com/«a×195»` | `text/html` | – | `example.com/«a×195».html` | 10: exactly 200 bytes, kept |
| 112 | `https://example.com/«a×196»` | `text/html` | – | `example.com/«a×182»~a12efecd919f.html` | 10, 11: 201 bytes, cut |
| 113 | `https://example.com/«a×300».html` | `text/html` | – | `example.com/«a×182»~c9c17db4e2d5.html` | 10, 11: 300-character name |
| 114 | `https://example.com/«b×300».jpeg` | `image/jpeg` | – | `example.com/«b×182»~dd5c6c618041.jpeg` | 10, 11: 300-character name |
| 115 | `https://example.com/«%E1%BB%87×65»` | `text/html` | – | `example.com/«ệ×65».html` | 10: 200 bytes, kept |
| 116 | `https://example.com/«%E1%BB%87×66»` | `text/html` | – | `example.com/«ệ×60»~e637126e46ea.html` | 10, 11: cut between characters |
| 117 | `https://example.com/«c×200»/a.html` | `text/html` | – | `example.com/«c×200»/a.html` | 5: 200 bytes, kept |
| 118 | `https://example.com/«c×201»/a.html` | `text/html` | – | `example.com/«c×187»~36f8c1faac4b/a.html` | 5: 201 bytes, cut |
| 119 | `https://example.com/«d×100»/«e×122».html` | `text/html` | – | `example.com/«d×100»/«e×122».html` | 10: exactly 240, kept |
| 120 | `https://example.com/«d×100»/«e×123».html` | `text/html` | – | `example.com/«d×100»/«e×109»~84e9e0457075.html` | 10, 11: 241, cut to fit |
| 121 | `https://example.com/«f/×120»a.html` | `text/html` | – | `example.com/_long/a~ee1e28e19744.html` | 10, 11: no room, so `_long` |
| 122 | `https://example.com/a~0123456789ab.html` | `text/html` | – | `example.com/a~0123456789ab~ae5685534abc.html` | 10, 11: looks like a marked name |
| 123 | `https://example.com/_long/a.html` | `text/html` | – | `example.com/_long_/a.html` | 5: Slurpo's own name |

## 14. Collision table

Each group is one mirror in which all its URLs are saved. The test claims each group in every order and expects the same paths each time.

| # | Case | URL | Media type | Setting | Path |
|---|---|---|---|---|---|
| G1a | `/` and `/index.html` (E1, site B) | `https://example.com/` | `text/html` | – | `example.com/index.html` |
| G1b |  | `https://example.com/index.html` | `text/html` | – | `example.com/index~dcacb08db928.html` |
| G2a | The same in a folder | `https://example.com/docs/` | `text/html` | – | `example.com/docs/index.html` |
| G2b |  | `https://example.com/docs/index.html` | `text/html` | – | `example.com/docs/index~ff82eb5f663e.html` |
| G2c |  | `https://example.com/docs/index` | `text/html` | – | `example.com/docs/index~eafa78c89d81.html` |
| G3a | `/a` and `/a.html` | `https://example.com/a` | `text/html` | – | `example.com/a~036cbe16b001.html` |
| G3b |  | `https://example.com/a.html` | `text/html` | – | `example.com/a.html` |
| G4a | `/a`, `/a/` and `/a/b` | `https://example.com/a` | `text/html` | – | `example.com/a.html` |
| G4b |  | `https://example.com/a/` | `text/html` | – | `example.com/a/index.html` |
| G4c |  | `https://example.com/a/b` | `text/html` | – | `example.com/a/b.html` |
| G5a | The same, as folders | `https://example.com/a` | `text/html` | folder | `example.com/a/index~036cbe16b001.html` |
| G5b |  | `https://example.com/a/` | `text/html` | folder | `example.com/a/index.html` |
| G5c |  | `https://example.com/a/b` | `text/html` | folder | `example.com/a/b/index.html` |
| G6a | A file and a folder of one name | `https://example.com/photo.jpg` | `image/jpeg` | – | `example.com/photo.jpg` |
| G6b |  | `https://example.com/photo.jpg/large.jpg` | `image/jpeg` | – | `example.com/photo.jpg_/large.jpg` |
| G7a | Files differing by case | `https://example.com/Logo.png` | `image/png` | – | `example.com/Logo~da67034adaf9.png` |
| G7b |  | `https://example.com/logo.png` | `image/png` | – | `example.com/logo.png` |
| G7c |  | `https://example.com/LOGO.png` | `image/png` | – | `example.com/LOGO~6c8af2e57e53.png` |
| G8a | Folders differing by case | `https://example.com/Docs/a.html` | `text/html` | – | `example.com/docs/a~a57117e230e0.html` |
| G8b |  | `https://example.com/docs/a.html` | `text/html` | – | `example.com/docs/a.html` |
| G8c |  | `https://example.com/DOCS/b.html` | `text/html` | – | `example.com/docs/b.html` |
| G9a | Two Unicode forms | `https://example.com/truy%E1%BB%87n.html` | `text/html` | – | `example.com/truyện.html` |
| G9b |  | `https://example.com/truye%CC%A3%CC%82n.html` | `text/html` | – | `example.com/truyện~6bc776230caa.html` |
| G10a | `:` against `_` | `https://example.com/a:b` | `text/html` | – | `example.com/a_b~afd6220307a0.html` |
| G10b |  | `https://example.com/a_b` | `text/html` | – | `example.com/a_b~a2fa16cde874.html` |
| G10c |  | `https://example.com/a_b.html` | `text/html` | – | `example.com/a_b.html` |
| G11a | Encoded slash against `_` | `https://example.com/a%2Fb.html` | `text/html` | – | `example.com/a_b~44ee9026bb16.html` |
| G11b |  | `https://example.com/a_b.html` | `text/html` | – | `example.com/a_b.html` |
| G12a | Query against a literal `@` | `https://example.com/logo.png?2x` | `image/png` | – | `example.com/logo@2x~2021f2d9b258.png` |
| G12b |  | `https://example.com/logo@2x.png` | `image/png` | – | `example.com/logo@2x.png` |
| G13a | Device name against its safe form | `https://example.com/con.html` | `text/html` | – | `example.com/con_~10315bbbbffe.html` |
| G13b |  | `https://example.com/con_.html` | `text/html` | – | `example.com/con_.html` |
| G14a | Trailing dot | `https://example.com/end.` | `text/html` | – | `example.com/end_~a640904fe36c.html` |
| G14b |  | `https://example.com/end` | `text/html` | – | `example.com/end.html` |
| G14c |  | `https://example.com/end_` | `text/html` | – | `example.com/end_.html` |
| G15a | Port against an underscore | `https://example.com:8080/a.html` | `text/html` | – | `example.com_8080/a~452de6b32986.html` |
| G15b |  | `https://example.com_8080/a.html` | `text/html` | – | `example.com_8080/a.html` |
| G16a | An extension differing by case | `https://example.com/x.JPG` | `image/jpeg` | – | `example.com/x~0b4a95492347.JPG` |
| G16b |  | `https://example.com/x.jpg` | `image/jpeg` | – | `example.com/x.jpg` |

## Departures from the plan

| Plan | Here | Why |
|---|---|---|
| Two URLs that differ only by letter case get distinct names. The plan does not mention folders. | Files do. Folder names are folded, in practice lower case, so `/Docs/` and `/docs/` share the folder `docs`. A clash inside it is solved on the file name. | Keeping the case of folders cannot give the same tree on Linux as on macOS and Windows. |
| The choice "is recorded in the database so it never changes". | It never changes once a crawl has finished. Before that, a URL can lose its plain path to a better-ranked one. | "First come, first served" depends on crawl order, and the plan also requires the same tree on every system and after an interruption. |
| "A URL always maps to the same path." | True for every URL that collides with nothing. For URLs that collide, it holds for the same set of saved URLs. | Only the set can say whether a plain path is contested. The alternative is a hash on every name with a capital letter. |
| A URL ending in `/` becomes `index.html`. | It becomes `index` plus the extension of the media type. That is `index.html` for a page and `index.json` for JSON. | A JSON answer saved as `.html` opens as a page. |
| The extension follows the media type when the URL has none or a wrong one. | Same, and the new extension is added after a wrong one, not put in its place. A file of unknown type without an extension gets `.bin`. | Adding avoids collisions. Because every file has an extension, a file and a folder can never want one name. |
| The list of names that are not Windows-safe. | Longer: unassigned code points, Windows short names such as `progra~1`, and Slurpo's own folder names. A folder that looks like a file gets a `_`. | macOS refuses the first. The second can reach another file on Windows. |

## Settled with the sibling specifications

Nothing is in dispute. These points were settled in the review of the four specifications.

| With | Point | Outcome |
|---|---|---|
| `state-store.md` | Section 6 said a file is renamed "if there is a file at the old path and none at the new one". The store renames when the file at the old path has the recorded hash, and replaces whatever is at the new path. | The store's rule wins. Section 6 now states it and checks the three steps against it. |
| `state-store.md` | Facts are keyed by naming id here, and by the holder's row there, with the other scheme as an alias. | The results are the same. Sections 5 and 8 name the store's mechanism. |
| `urls-and-rules.md` | "Alias record" for a redirect. | It is called a redirect record now. An alias is the store's pointer between two schemes. |
| `urls-and-rules.md` | Rows 58 and 105 of the case table. | They are not normalised URLs. Section 13 says so. No hash changes. |

## Decisions made here

1. Naming is a pure candidate list plus a claim decided by rank, not by arrival (sections 3 and 5).
2. A path is provisional until a crawl finishes (section 6).
3. The hash is SHA-256 of the URL without its scheme, 12 hex characters after `~`, with 24 as a fallback.
4. Folders are folded; files keep their case (step 5).
5. Every file has an extension and no folder below the host has one (steps 5 and 8).
6. The query follows `@`, before the extension, and becomes a hash above 64 bytes (step 9).
7. IDN hosts stay in punycode, and `www.` is a separate folder (step 6).
8. Segments that are not UTF-8 stay percent-encoded (step 3).
9. The 240 limit counts UTF-16 code units. A path whose folders are too long goes to `<host>/_long/` (step 11).
10. `/` beats `/index.html`, and byte-identical colliding pages are shown as one (section 8).
11. `https` content wins over `http` content (section 8).
12. Unicode data is frozen at version 15.0 for names (step 4).

## What this specification assumes about the others

- **`urls-and-rules.md`: the normalised URL.** It is an absolute `http` or `https` URL with a lower-case punycode host, no user name or password, no fragment, no default port, dot segments removed (also when written `%2E`), at least `/` as its path, everything outside ASCII percent-encoded, and percent-encoding in upper-case hex. At most 2,000 characters.
- **`urls-and-rules.md`: small differences.** It decides whether an empty query (`/a?`), repeated slashes, needless percent-encoding or the order of query parameters make a different URL. This specification handles any answer. If a rule there rewrites one of the URLs in sections 13 and 14, the hash in that row must be computed again.
- **`urls-and-rules.md`: redirects.** A URL that redirects has no path of its own. Its redirect record points at the target, and links use the target's path.
- **`urls-and-rules.md`: media type.** Its section 11 ("What counts as a page") supplies the media type and decides whether an answer is a page, including any correction of a wrong header. The other spellings of section 4 here are replaced before the type is stored.
- **`state-store.md`: storage.** It stores the facts of section 7, with a unique index on the folded path within a site. It offers one transaction (`claimPaths`) that can change several paths, and it adds the pending moves and carries them out by the rule of section 6.
- **`state-store.md`: end of a crawl.** It knows whether a crawl finished, and marks all paths fixed in the same transaction that records it.
- **`state-store.md`: downloads.** A file is downloaded under a temporary name. It claims its path only when complete, and is then renamed into place.
- **`state-store.md`: two schemes.** It can hold an `http` and an `https` row with one naming id and one path, and knows which of them supplied the file: the holder of the path. The other row is its alias.
- **`localize.md`: links.** It computes relative links between assigned paths, percent-encodes them, and reads paths only after pending moves are done. When a path changes, pages that link to it are written again and no file stays at a path that nobody holds.
- **`localize.md`: twins.** It applies the twin rule of section 8. If it does not, paths are still correct, and the mirror only holds the page twice.

## Open questions

None for the owner.
