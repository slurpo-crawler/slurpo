# URLs, rules, redirects and robots, version 1

This is the specification of how Slurpo identifies a URL, decides whether to fetch it, and asks for it. Section 5 of `docs/plan.md` ("How a URL is decided") is the outline. Where the two disagree, see "Departures from the plan" at the end.

Everything here is built in phase 2 unless a later phase is named. The code will live in `src/core/urls/` (normalising, rules, scope, robots, sitemaps), `src/core/http/` (requests) and `src/core/crawl/` (pacing, retries). `docs/spec/engine.md` has the module map, the HTTP client behind section 11, and the crawl loop that calls all of this.

## Contents

1. Words
2. The normalised URL
3. Discoveries, kinds and positions
4. The decision order
5. Rules and how they match
6. Scope
7. Reason codes
8. Redirects
9. Robots
10. Sitemaps
11. Requests
12. The time budget for user regexes
13. What must be stored
14. Where later phases attach
15. Properties and scenarios the tests check

Then: departures from the plan, what was settled with the sibling specifications, decisions made here, what this specification assumes about the others, and open questions.

## 1. Words

| Word | Meaning |
|---|---|
| Normalised URL | The one string that identifies a URL everywhere (section 2). |
| Discovery | One finding of a URL in one place: a link in a page, a line in a sitemap, the target of a redirect. |
| Kind | What the place says about the URL: `page` (something a person would follow) or `needed` (a file the page needs in order to display). `docs/spec/localize.md` assigns it. |
| Position | The three counters `depth`, `chain` and `hops` of a URL (section 3). In `localize.md` the number of a place inside its document is called its sequence number, never its position. |
| Anchor | A URL that defines the scope: each start URL, and where each start URL redirects to. |
| Redirect record | The stored fact that one URL redirects to another. `state-store.md` holds it as a row in the state `redirected`. An **alias** is something else: a pointer that Slurpo itself sets between the `http` and `https` versions of one URL (`state-store.md`, section 7). |
| Bare host | A host name without one leading `www.`, if what is left still contains a dot. `www.example.com` becomes `example.com`; `www.com` stays. |
| Origin | Scheme, host and port, written without a default port: `https://www.example.com` or `http://example.com:8080`. One bare host can have several origins. |
| Anchor host, anchor origin | The bare host of an anchor, and the origin of an anchor. |

## 2. The normalised URL

Two texts that normalise to the same string are the same URL. The string is the database key, the text that rules match, the thing that is fetched only once, and what is sent to the server.

The principle: remove only the differences that the URL standard says have no meaning. A server may treat anything else as a different page, and then guessing loses content. Fetching a page twice is the cheaper mistake. The one exception is the empty query (rule 6).

### The function

`normalise(text, base)` takes the text as it stood in the page, after entities are decoded, and the base URL to resolve it against. It returns a URL or one of the rejection codes.

```ts
export type Rejection = "bad-url" | "bad-scheme" | "credentials" | "too-long";

const MAX_URL_LENGTH = 2000;
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

function tidy(part: string): string {
  return part
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => {
      const char = String.fromCharCode(Number.parseInt(hex, 16));
      return UNRESERVED.test(char) ? char : `%${hex.toUpperCase()}`;
    })
    .replace(/[^\x21-\x7E]/gu, (char) => encodeURIComponent(char))
    .replace(/\^/g, "%5E");
}

export function normalise(text: string, base?: string): { url: string } | { error: Rejection } {
  const trimmed = text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(trimmed)?.[1];
  if (scheme !== undefined && !/^https?$/i.test(scheme)) return { error: "bad-scheme" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    return { error: "bad-url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { error: "bad-scheme" };
  if (parsed.username !== "" || parsed.password !== "") return { error: "credentials" };
  const url = `${parsed.protocol}//${parsed.host}${tidy(parsed.pathname)}${tidy(parsed.search)}`;
  return url.length > MAX_URL_LENGTH ? { error: "too-long" } : { url };
}
```

Node's `URL` does most of the work, as browsers do. `tidy` adds what the URL standard leaves open, so the result does not depend on the Node version.

In `src/core/urls/normalise.ts` the code stands as printed, with three differences that change no result: `tidy` and `MAX_URL_LENGTH` are exported too, and the type `Rejection` is defined once in `src/core/types.ts` and handed on from here. The same file holds `bareHost`, `bareHostOf` and `originOf` (section 1) and `readLocation` (section 8).

Two version numbers belong to this document. Both are 1.

| Constant | Raised with | Used by |
|---|---|---|
| `NORMALISE_VERSION` | Any change to the function above or to rules 1 to 10 below. | `links_key` of `localize.md`, section 6. Stored link rows name URLs in the spelling of the version that wrote them. |
| `URLS_VERSION` | Any change to sections 3 to 6 or 9 that can change a decision. | The fingerprint of the decision settings (section 4). |

### The rules it follows

| # | Topic | Rule |
|---|---|---|
| 1 | Scheme and host | Lower case. An IDN host becomes punycode. IP addresses take their usual form. |
| 2 | Port | The default port of the scheme is removed. Any other stays. |
| 3 | Path | An empty path becomes `/`. Dot segments are removed, also when written `%2E`. Doubled slashes, a trailing slash, letter case and names such as `index.html` are kept. |
| 4 | Percent-encoding | A `%` without two hex digits becomes `%25`. Encoded letters, digits, `-`, `.`, `_` and `~` are decoded. Every other `%XX` stays encoded, with upper-case hex. Characters that may stand in a URL are not encoded. Everything outside ASCII is encoded as UTF-8. |
| 5 | Unicode form | Not changed. NFC and NFD spellings are different URLs, because servers treat them so. |
| 6 | Query | Kept as written: order, repeats, empty values and tracking parameters. Sorting would break signed URLs and scripts that read parameters in order. An empty query is dropped: `/a?` is `/a`. |
| 7 | Fragment | Removed, including `#!`. |
| 8 | `http` and `https` | Different URLs. They can serve different content, and most sites redirect one to the other, which section 8 handles. Naming gives both one file. |
| 9 | `www.` | Different URLs. Only `scope` and pacing treat both hosts as one. |
| 10 | Length | At most 2,000 characters, counted on the result. |

- A query is always encoded as UTF-8. Browsers use the page's own character set for a query typed in raw letters on a page that is not UTF-8. Node has no encoder for those sets, and none of the sites in E1 needs it. This is a known difference.
- `<link rel="canonical">` is ignored. Sites get it wrong, and naming already shows byte-identical pages that want the same file as one.
- Applying the function twice gives the same result as applying it once.
- `start_urls` are normalised when the site is loaded. If one is rejected, `slurpo mirror` ends with exit code 2 and names it. Two that become equal count as one.

### Case table

This table is the test fixture. Rows 16 to 21 use the base `https://example.com/docs/page.html?x=1`. In the inputs, `␣` is a space at the edge, `⏎` a line feed, `\u0323` a code point, and `«x×n»` is `x` repeated `n` times.

**Scheme, host and port**

| # | Input | Output | Why |
|---|---|---|---|
| 1 | `HTTPS://Example.COM/Docs` | `https://example.com/Docs` | Scheme and host are lower-cased, the path is not |
| 2 | `http://example.com:80/` | `http://example.com/` | Default port removed |
| 3 | `https://example.com:443/a` | `https://example.com/a` | Default port removed |
| 4 | `http://example.com:443/a` | `http://example.com:443/a` | Not the default port of `http` |
| 5 | `https://example.com:8443/a` | `https://example.com:8443/a` | Other ports stay |
| 6 | `https://example.com` | `https://example.com/` | Empty path |
| 7 | `https://example.com?a=1` | `https://example.com/?a=1` | Empty path before a query |
| 8 | `http://example.com/a` | `http://example.com/a` | `http` is not turned into `https` |
| 9 | `https://www.example.com/a` | `https://www.example.com/a` | `www.` stays |
| 10 | `https://example.com./a` | `https://example.com./a` | A dot at the end of the host stays: another host |
| 11 | `https://bücher.example/` | `https://xn--bcher-kva.example/` | IDN host to punycode |
| 12 | `https://TRUYỆN.example/a` | `https://xn--truyn-471b.example/a` | IDN host, lower-cased first |
| 13 | `https://straße.example/` | `https://xn--strae-oqa.example/` | `ß` is kept in hosts, as browsers do |
| 14 | `http://0x7f.1/` | `http://127.0.0.1/` | IPv4 in its usual form |
| 15 | `http://[2001:DB8:0:0::1]:8080/a` | `http://[2001:db8::1]:8080/a` | IPv6 in its shortest form |

**Relative URLs and dot segments**

| # | Input | Output | Why |
|---|---|---|---|
| 16 | `../img/a.png` | `https://example.com/img/a.png` | Resolved against the base |
| 17 | `a.html` | `https://example.com/docs/a.html` | Resolved against the base |
| 18 | `?page=2` | `https://example.com/docs/page.html?page=2` | Only the query changes |
| 19 | `#top` | `https://example.com/docs/page.html?x=1` | A fragment alone is the page itself |
| 20 | `//cdn.example.net/a.js` | `https://cdn.example.net/a.js` | Takes the scheme of the base |
| 21 | `https:a.html` | `https://example.com/docs/a.html` | Same scheme without slashes is relative, as in browsers |
| 22 | `https://example.com/a/./b/../c` | `https://example.com/a/c` | Dot segments removed |
| 23 | `https://example.com/a/%2E%2e/b` | `https://example.com/b` | Also when percent-encoded |
| 24 | `https://example.com/../../a` | `https://example.com/a` | Never above the root |
| 25 | `https://example.com/a/..` | `https://example.com/` | Leaves a slash |
| 26 | `https://example.com/..%2Fa` | `https://example.com/..%2Fa` | An encoded slash does not separate segments |
| 27 | `https:\\example.com\a\b.html` | `https://example.com/a/b.html` | Backslashes are slashes before the query |

**Slashes and case in the path**

| # | Input | Output | Why |
|---|---|---|---|
| 28 | `https://example.com/a/` | `https://example.com/a/` | A trailing slash matters |
| 29 | `https://example.com/a` | `https://example.com/a` | A different URL from the row above |
| 30 | `https://example.com/a//b` | `https://example.com/a//b` | Doubled slashes stay |
| 31 | `https://example.com//` | `https://example.com//` | Doubled slashes stay |
| 32 | `https://example.com/index.html` | `https://example.com/index.html` | Not turned into `/` |
| 33 | `https://example.com/A;v=1/b` | `https://example.com/A;v=1/b` | Case and `;` parts stay |

**Percent-encoding**

| # | Input | Output | Why |
|---|---|---|---|
| 34 | `https://example.com/%7Euser/%61` | `https://example.com/~user/a` | Letters, digits and `- . _ ~` are decoded |
| 35 | `https://example.com/a%2fb%3a` | `https://example.com/a%2Fb%3A` | Others stay encoded, hex in upper case |
| 36 | `https://example.com/a:b*(c)` | `https://example.com/a:b*(c)` | Allowed characters are not encoded |
| 37 | `https://example.com/a%3Ab%2A` | `https://example.com/a%3Ab%2A` | So these are different URLs from the row above |
| 38 | `https://example.com/my file.html` | `https://example.com/my%20file.html` | Space |
| 39 | `https://example.com/a+b` | `https://example.com/a+b` | `+` is not a space |
| 40 | `https://example.com/100%.html` | `https://example.com/100%25.html` | A lone `%` is encoded |
| 41 | `https://example.com/100%2525` | `https://example.com/100%2525` | Decoded at most once |
| 42 | `https://example.com/%%36%31` | `https://example.com/%2561` | A lone `%` is encoded first, so a second pass changes nothing |
| 43 | `https://example.com/a^b\|c[0]` | `https://example.com/a%5Eb\|c[0]` | `^` is always encoded; `\|`, `[` and `]` stay |
| 44 | `https://example.com/a"b<c>` | `https://example.com/a%22b%3Cc%3E` | Not allowed in a URL |

**Vietnamese and other Unicode**

| # | Input | Output | Why |
|---|---|---|---|
| 45 | `https://example.com/truyện-ma/ngôi-nhà-hoang/` | `https://example.com/truy%E1%BB%87n-ma/ng%C3%B4i-nh%C3%A0-hoang/` | UTF-8, upper-case hex |
| 46 | `https://example.com/truy%e1%bb%87n-ma/` | `https://example.com/truy%E1%BB%87n-ma/` | Hex case only |
| 47 | `https://example.com/Đồng hồ.html` | `https://example.com/%C4%90%E1%BB%93ng%20h%E1%BB%93.html` | Letters and a space |
| 48 | `https://example.com/truye\u0323\u0302n` | `https://example.com/truye%CC%A3%CC%82n` | Decomposed (NFD) letters stay decomposed: another URL |
| 49 | `https://example.com/tìm?q=ma trơi` | `https://example.com/t%C3%ACm?q=ma%20tr%C6%A1i` | In a query too |
| 50 | `https://example.com/caf%e9` | `https://example.com/caf%E9` | Bytes that are not UTF-8 stay |
| 51 | `https://example.com/物語/👻` | `https://example.com/%E7%89%A9%E8%AA%9E/%F0%9F%91%BB` | Outside the basic plane too |

**Queries and fragments**

| # | Input | Output | Why |
|---|---|---|---|
| 52 | `https://example.com/a?` | `https://example.com/a` | An empty query is dropped |
| 53 | `https://example.com/a??` | `https://example.com/a??` | This query is `?`, not empty |
| 54 | `https://example.com/a?b=2&a=1` | `https://example.com/a?b=2&a=1` | Order kept |
| 55 | `https://example.com/a?a=1&a=1&b=` | `https://example.com/a?a=1&a=1&b=` | Repeats and empty values kept |
| 56 | `https://example.com/a?utm_source=x` | `https://example.com/a?utm_source=x` | Tracking parameters kept |
| 57 | `https://example.com/a?u=http://b.example/?c` | `https://example.com/a?u=http://b.example/?c` | `/`, `:` and `?` stay in a query |
| 58 | `https://example.com/a?n=%4a%27'` | `https://example.com/a?n=J%27%27` | Same rules as the path; `'` is encoded in a query |
| 59 | `https://example.com/a#b?c` | `https://example.com/a` | Everything after `#` is the fragment |
| 60 | `␣␣https://example.com/a⏎` | `https://example.com/a` | White space around it is removed |
| 61 | `https://example.com/a⏎b` | `https://example.com/ab` | Line breaks and tabs inside are removed |

**Rejected**

| # | Input | Output | Why |
|---|---|---|---|
| 62 | `mailto:a@example.com` | rejected: `bad-scheme` |  |
| 63 | `JavaScript:void(0)` | rejected: `bad-scheme` |  |
| 64 | `data:image/png;base64,AAAA` | rejected: `bad-scheme` |  |
| 65 | `ftp://example.com/a` | rejected: `bad-scheme` |  |
| 66 | `file:///etc/passwd` | rejected: `bad-scheme` |  |
| 67 | `https://user:pw@example.com/` | rejected: `credentials` | User name and password |
| 68 | `https://user@example.com/` | rejected: `credentials` | User name alone |
| 69 | `https://exa mple.com/` | rejected: `bad-url` | Space in the host |
| 70 | `https://example.com:99999/` | rejected: `bad-url` | No such port |
| 71 | `http://` | rejected: `bad-url` | No host |
| 72 | `https://example.com/«a×1980»` | `https://example.com/«a×1980»` | Exactly 2,000 characters |
| 73 | `https://example.com/«a×1981»` | rejected: `too-long` | 2,001 characters |
| 74 | `https://example.com/«ệ×221»` | rejected: `too-long` | 241 characters as typed, 2,009 when encoded |

## 3. Discoveries, kinds and positions

### A URL can be found many times

The same URL can be a link on one page, an image on another and a line in a sitemap. So **a discovery is decided, not a URL**:

- A URL is fetched when at least one of its discoveries is allowed.
- A block from one place never cancels an allow from another. A link with `rel="nofollow"` does not stop a second page's ordinary link.
- A URL is requested at most once per crawl, except for retries and the one repeat after a cookie (section 8). After a run that was killed, the requests that were in flight at that moment, at most `connections` of them, are made again (`state-store.md`, section 9).

### Position

Three counters say how far a URL is from a start URL. Each is stored per URL as the smallest value of any allowed discovery, each on its own.

| Found as | `depth` | `chain` (needed files in a row) | `hops` (redirects in a row) |
|---|---|---|---|
| Start URL | 0 | 0 | 0 |
| A `page` link in a file at depth d | d + 1 | 0 | 0 |
| A `needed` file of a page or stylesheet at depth d, chain c | d | c + 1 | 0 |
| The target of a redirect from a URL at d, c, h | d | c | h + 1 |
| The target of a meta refresh in a page at d, c, h | d | c | h + 1 |
| A sitemap URL | 1 | 0 | 0 |

- `max_depth: 0` therefore fetches the start URLs and what they need, as `project-file.md` says. Sitemap URLs count as if a start page linked to them, so with `max_depth: 0` sitemaps are not read at all.
- A redirect costs no depth. The person followed one link.
- `chain` has a fixed limit of 10. Without it, stylesheets that import each other would never end, because needed files do not add depth.
- **A frame is a page.** `iframe` and `frame` are places of kind `page` (`localize.md`, section 4). The page inside a frame is one link deeper than the page that holds it, and `chain` starts again at 0. So with `max_depth: 0` a frame of a start page is not fetched, and frames in frames end at `max_depth` like any other chain of links.
- A URL also keeps the **set of kinds** it was allowed as: `page`, `needed` or both. A redirect passes the whole set on to its target.
- The links of an HTML answer are read whichever kind the URL was found as.

### When a position gets smaller

If a URL is found again and a counter gets smaller, or a kind is added, and its links were already read, its stored links and the target of its redirect record are decided again with the new values. This repeats until nothing changes. Links that were `too-deep` can become allowed this way. `state-store.md`, section 5 ("Deciding again"), keeps the work list for this, so a kill in the middle loses nothing.

So the set of fetched URLs does not depend on the order of the crawl, the number of connections or interruptions. The only exceptions are limits that depend on order or time by nature: `max_files`, a failed request, a closed host (section 11) and a rule that timed out (section 12).

This rests on two things only, and neither is the order of the queue:

- Every allowed discovery is merged into the stored position as a smallest value, and a lowered position is followed through the stored links.
- Every URL that waits is taken in the end. The queue of `state-store.md`, section 12, gives every host its turn, so this holds.

The order of the queue (below) therefore changes **when** a URL is fetched and never **whether** it is, except through `max_files`, which is already on the list above.

### Order of work

1. Read `robots.txt` of the start hosts. Fetch every start URL and follow its redirects. The anchors are now known. Nothing else is decided before this.
2. Read the sitemaps, if enabled.
3. Work through the queue: URLs with the kind `needed` first, then by `depth`, then in the order they were found. The first one whose host may be asked now is taken.

The order in step 3 is what `state-store.md`, section 12, can deliver with bounded memory:

| Where | What holds |
|---|---|
| Within one host | The order is exact: needed first, then depth, then order of discovery. |
| Among the **open hosts** of the frontier, at most 256 at a time | The same order, among the hosts that may be asked now. |
| A host that is not open, when more than 256 hosts have waiting URLs | Its URLs wait for the host's turn, whatever their kind. A host gets a place when an open host has nothing left waiting and nothing in flight. |

Needed files go first so that a crawl cut short by `max_files` holds complete pages. That is a best effort. It is exact while at most 256 hosts have waiting URLs, which covers every target site. With more hosts, as `scope: any` can produce, a crawl cut short by `max_files` can hold pages whose needed files on a host that had no turn yet are missing. The next run with a higher limit fetches them.

## 4. The decision order

Input: one discovery (URL text, base, kind, `nofollow` mark, source) and the site's settings. The first step that gives an answer ends the static part. The codes are listed in section 7.

| Step | Check | Result |
|---|---|---|
| 1 | The text does not normalise | blocked: `bad-url`, `bad-scheme`, `credentials` or `too-long` |
| 2 | It is a start URL, or the target of a start URL's redirect | allowed: `start` or `start-redirect`. A start URL goes to step 10. A redirect target goes to step 9 for the `hops` check alone, then to step 10. |
| 3 | The path repeats a segment three or more times | blocked: `repeated-segments` |
| 4 | The first matching entry of `rules` | `exclude`: blocked, `rule-exclude`. `include`: allowed, `rule-include`. A rule that ran out of time: blocked, `rule-timeout`. |
| 5 | The URL is inside `scope` | allowed: `in-scope` |
| 6 | The kind is `needed` and `assets` is `anywhere` | allowed: `needed-file` |
| 7 | Anything else | blocked: `out-of-scope` |
| 8 | Allowed so far, kind `page`, and the link or its page says nofollow (section 9) | blocked: `nofollow` |
| 9 | Allowed so far: `depth` above `max_depth`; `chain` above 10; `hops` above 10 | blocked: `too-deep`, `needed-chain`, `redirect-limit` |
| 10 | Just before the request: `robots.txt` of the host (section 9) | blocked: `robots` |
| 11 | Just before the request: `limits.max_files` | waiting: `max-files` |

Notes:

- **Start URLs** skip steps 3 to 9. They must still pass `robots.txt`. If no start URL may be fetched, the run ends with exit code 1 and names the rule and the `robots` setting.
- **The target of a start URL's redirect** skips steps 3 to 8. It is still cut off after 10 hops (`redirect-limit`), so a start URL that redirects for ever ends. The engine knows these URLs as the start chains: every URL reached from a start URL through redirect records.
- **Step 3** compares the segments of the normalised path, with case, anywhere in the path. The empty last segment after a trailing slash does not count. Other empty segments do. So `/a/b/a/b/` passes and `/a/b/a/b/a/` does not. The query is not looked at. It comes before `rules` because it is cheap and keeps hostile URLs away from user regexes. It is not a setting.
- **Endless calendars** (`?month=…`) do not repeat a segment. Only `max_depth`, `limits.max_files` or a rule stops them. The user documentation must say so.
- **`max_files`** counts the URLs that hold a copy (`counts().copies` in `state-store.md`), including those from earlier runs. So an interrupted run that is continued ends with the same number. A twin (`naming.md`, section 8) counts, although the mirror shows it as its rival's file: twins are only known when pages are localized. Requests in progress count until they end. Redirects, errors, `robots.txt` and sitemaps do not count. URLs that did not fit stay in the queue, and a later run with a higher limit continues with them.
- **`limits.max_file_size`** is checked on the answer: first `Content-Length`, when the answer has no `Content-Encoding`, then the bytes received after `Content-Encoding` is undone. The download stops at the limit and nothing is kept (`too-large`). A document (HTML or CSS) is also `too-large` above the fixed 32 MiB of `localize.md`, section 2.
- **`assets: anywhere` holds for every `scope`**, including `rules-only`. For a mirror of nothing but what `rules` include, set `assets: in-scope` too.
- **What counts as a needed file:** exactly the discoveries that `localize.md` marks `needed`. Images, stylesheets, fonts, scripts and media are the kinds the plan names. Frames are not among them: a frame is a page. The media type of the answer does not change the decision.

### Decision table

Settings: start URL `https://example.com/`, `max_depth: 3`, defaults otherwise, and these rules: 1. exclude regex `/logout\b`; 2. include prefix `https://cdn.example.com/docs/`; 3. exclude regex `/truyện-cười/`.

| # | URL | Kind | Depth | Changed setting | Code | Why |
|---|---|---|---|---|---|---|
| 1 | `https://example.com/` | page | 2 | – | `start` | A link back to a start URL |
| 2 | `https://example.com/a` | page | 1 | – | `in-scope` |  |
| 3 | `https://example.com/logout` | page | 1 | – | `rule-exclude` | Rule 1 |
| 4 | `https://example.com/logout.png` | needed | 0 | – | `rule-exclude` | `rules` come before the kind |
| 5 | `https://cdn.example.com/docs/a` | page | 1 | – | `rule-include` | Rule 2, out of scope |
| 6 | `https://cdn.example.com/x/a` | page | 1 | – | `out-of-scope` |  |
| 7 | `https://cdn.example.com/x/a.png` | needed | 1 | – | `needed-file` | `assets: anywhere` |
| 8 | `https://cdn.example.com/x/a.png` | needed | 1 | `assets: in-scope` | `out-of-scope` | `assets: in-scope` |
| 9 | `https://example.com/truyện-cười/1` | page | 1 | – | `rule-exclude` | Rule 3, compared in readable form |
| 10 | `https://example.com/a` | page | 4 | – | `too-deep` | `max_depth: 3` |
| 11 | `https://example.com/a.png` | needed | 3 | – | `in-scope` | Needed by a page at depth 3 |
| 12 | `https://example.com/a` | page, `nofollow` | 1 | – | `nofollow` |  |
| 13 | `https://example.com/a.png` | needed, `nofollow` | 1 | – | `in-scope` | `nofollow` is about page links |
| 14 | `https://example.com/a/b/a/b/a/` | page | 1 | – | `repeated-segments` | `a` three times |
| 15 | `https://example.com/a/b/a/b/` | page | 1 | – | `in-scope` | Twice is fine |
| 16 | `https://example.com/a` | page | 1 | `scope: rules-only` | `out-of-scope` |  |
| 17 | `https://example.com/a.css` | needed | 0 | `scope: rules-only` | `needed-file` | Needed files still pass |

### Changed settings

The decisions depend on: `start_urls`, the anchors, `scope`, `assets`, `rules`, `max_depth`, `robots`, `nofollow`, the user-agent token (section 9), and `URLS_VERSION`. A fingerprint of them is stored: the first 16 hex characters of the SHA-256 of these values as JSON with sorted keys, under the `meta` key `rules.key`. When it differs at the start of a run, all positions are cleared and computed again by walking the stored links from the start URLs. No page is fetched again for this.

The anchors are only known once the start URLs have been asked, so the comparison is made after step 1 of "Order of work". `engine.md`, section 3, gives the exact order of calls.

Files that are already saved stay, also when the new settings would block them. Phase 3 decides about them with `prune`.

## 5. Rules and how they match

- `rules` is one list after merging: `defaults`, then presets, then the site (`project-file.md`, section 6). It is read top to bottom and the first match decides.
- A rule is matched against the whole normalised URL: scheme, host, port, path and query.
- `prefix` matches when the URL starts with the text.
- `regex` is compiled as `new RegExp(source, "u")` and used with `test`. It searches anywhere unless anchored. There are no other flags.
- The answer for a URL depends only on the URL and the rules. It is worked out once per URL and stored.

### Non-ASCII letters in rules

A normalised URL holds `truy%E1%BB%87n`, but people write `truyện`. A rule with such letters would never match. So:

- The **readable form** of a URL is the normalised URL with every run of `%80` to `%FF` that is valid UTF-8 decoded, then put into NFC. ASCII escapes such as `%20` and `%2F` stay.
- A `prefix` that holds a character outside ASCII, and a `regex` that holds one or uses `\u`, `\p` or `\P`, is put into NFC and matched against the readable form.
- Every other rule is matched against the normalised URL.

Each rule sees exactly one form. Trying both would break negative look-ahead.

### Prefixes that can never match

`https://Example.com/` or `https://example.com:443/` match nothing, because no normalised URL looks like that. `slurpo mirror` and `slurpo validate` give a warning (`prefix-never-matches`) with the normalised spelling. The check: when the prefix has a full host and a `/` or `?` after it, and does not end inside a `%XX`, normalise the prefix with `x` added. If the result (or its readable form, for a prefix with non-ASCII letters) does not start with the prefix, warn. A prefix that no `http://` or `https://` URL can start with gets the same warning.

## 6. Scope

A URL is in scope when it matches at least one anchor. Ports must be equal: both without a port (each scheme on its default), or the same explicit port. To cover another port, add an `include` rule.

| Value | A URL is in scope when |
|---|---|
| `host` | Its bare host equals the anchor's bare host. Either scheme. |
| `subdomains` | Its host is the anchor's registrable domain or ends with a dot and that domain. |
| `directory` | It passes `host`, and its path starts with the anchor's folder, or is that folder without its last `/`. |
| `any` | Always. |
| `rules-only` | Never. Only `rules`, start URLs and needed files are allowed. |

- **Registrable domain.** One label more than the longest matching public suffix, using both sections of the public suffix list (ICANN and private). The private section is what keeps `alice.github.io` from covering all of `github.io`. With `tldts` this should be `getDomain(host, { allowPrivateDomains: true })`; confirm the option when it is installed. An unknown top-level name counts as a suffix, so `cdn.slurpo.test` gives `slurpo.test`. An IP address, a single label, a host that is itself a public suffix or a host with a dot at the end has none. Then `subdomains` means the same as `host`.
- **The folder of an anchor** is its path up to and including the last `/`, without the query. `/docs/` and `/docs/intro.html` give `/docs/`. `/docs` gives `/`, which is the whole host. The standard says so, and Slurpo does not guess. When `scope: directory` has a start URL whose last segment is not empty and has no dot, `slurpo mirror` prints one notice (`directory-is-parent`) that suggests the spelling with a slash.
- **Anchors.** Every start URL is an anchor. If it redirects, the last URL of the chain is one too. If that URL has another bare host, one notice (`start-moved`) says so and suggests changing `start_urls`.

| # | Start URL | `scope` | URL | Result | Why |
|---|---|---|---|---|---|
| 1 | `https://example.com/` | `host` | `https://example.com/a/b` | in | Same host |
| 2 | `https://example.com/` | `host` | `http://example.com/a` | in | Either scheme |
| 3 | `https://example.com/` | `host` | `https://www.example.com/a` | in | With `www.` |
| 4 | `https://www.example.com/` | `host` | `https://example.com/a` | in | Without `www.` |
| 5 | `https://example.com/` | `host` | `https://blog.example.com/` | out | Another host |
| 6 | `https://example.com/` | `host` | `https://www.www.example.com/` | out | Only one `www.` is ignored |
| 7 | `https://example.com/` | `host` | `https://example.com.evil.example/` | out | Hosts are compared whole |
| 8 | `https://example.com/` | `host` | `https://example.com:8443/` | out | Another port |
| 9 | `https://example.com:8443/` | `host` | `http://example.com:8443/` | in | Same explicit port |
| 10 | `https://example.com:8443/` | `host` | `https://example.com/` | out | Default port against 8443 |
| 11 | `https://example.com/docs/a.html` | `host` | `https://example.com/blog/` | in | The path of the start URL does not matter |
| 12 | `https://docs.example.com/` | `subdomains` | `https://example.com/` | in | The registrable domain |
| 13 | `https://docs.example.com/` | `subdomains` | `https://a.b.example.com/` | in | Everything under it |
| 14 | `https://docs.example.com/` | `subdomains` | `https://badexample.com/` | out | Not under it |
| 15 | `https://shop.example.co.uk/` | `subdomains` | `https://other.co.uk/` | out | `co.uk` is a public suffix |
| 16 | `https://shop.example.co.uk/` | `subdomains` | `https://www.example.co.uk/` | in | Registrable domain `example.co.uk` |
| 17 | `https://alice.github.io/` | `subdomains` | `https://bob.github.io/` | out | `github.io` is a private suffix on the list |
| 18 | `http://127.0.0.1/` | `subdomains` | `http://127.0.0.1/a` | in | An address has no domain: same host only |
| 19 | `http://localhost/` | `subdomains` | `http://a.localhost/` | out | A single label: same host only |
| 20 | `https://example.com/docs/` | `directory` | `https://example.com/docs/a/b.html` | in | Below the folder |
| 21 | `https://example.com/docs/` | `directory` | `https://example.com/docs` | in | The folder itself without its slash |
| 22 | `https://example.com/docs/` | `directory` | `https://example.com/docs2/` | out | Another folder |
| 23 | `https://example.com/docs/` | `directory` | `https://example.com/Docs/a.html` | out | Case matters |
| 24 | `https://example.com/docs/` | `directory` | `http://www.example.com/docs/a` | in | Hosts as in `host` |
| 25 | `https://example.com/docs/intro.html` | `directory` | `https://example.com/docs/a.html` | in | The folder is `/docs/` |
| 26 | `https://example.com/docs` | `directory` | `https://example.com/blog/` | in | No trailing slash: the folder is `/` |
| 27 | `https://example.com/docs/?p=1` | `directory` | `https://example.com/docs/a?p=2` | in | Queries do not matter |
| 28 | `https://example.com/` | `any` | `https://other.example/` | in | No limit |
| 29 | `https://example.com/` | `rules-only` | `https://example.com/a` | out | Only rules allow |

Rows 15 to 19 were checked with a small stand-in for the public suffix list, because `tldts` is not installed yet. The tests must run them against `tldts`.

## 7. Reason codes

Every decision and every request ends in one code. `slurpo mirror --dry-run` and, from phase 3, `slurpo report` print them. Codes are stable: later phases add codes and never rename one.

"Blocked" in this section means "not fetched". The state store keeps two states for it: `blocked` for a rule, the scope, robots or `nofollow`, and `skipped` for a limit. The table "Which code gives which state" in `state-store.md`, section 5, is the mapping.

### Decisions

| Code | Result | Detail kept with it |
|---|---|---|
| `start` | allowed | – |
| `start-redirect` | allowed | the start URL |
| `rule-include` | allowed | the rule |
| `in-scope` | allowed | – |
| `needed-file` | allowed | – |
| `sitemap-file` | allowed | where it was named: `robots.txt`, `well-known` or `index`. Only for sitemap files (section 10). |
| `bad-url`, `bad-scheme`, `credentials`, `too-long` | blocked | the text, cut to 200 characters. For `credentials`, the user name and password are replaced by `***`. |
| `repeated-segments` | blocked | the segment |
| `rule-exclude` | blocked | the rule |
| `rule-timeout` | blocked | the rule |
| `out-of-scope` | blocked | – |
| `nofollow` | blocked | `link` or `page` |
| `too-deep`, `needed-chain`, `redirect-limit` | blocked | the counter |
| `robots` | blocked | the line of `robots.txt` as written, and its number |
| `max-files` | waiting | – |
| `host-closed` | waiting, on an anchor host | why (section 11). On any other host the URL fails, and `host-closed` is its request code (below). |

"The rule" is its number in the resolved list, counting from 1, and its text.

A URL with several blocked discoveries and no allowed one keeps the code of the discovery that got furthest in section 4. Where two got equally far, it keeps the first by the URL of the page they were on, compared as strings. The store keeps that page with the code (`via_id`), and the engine sets `replaceReason` on a discovery that wins by this rule. The four codes of step 1 have no normalised URL. They are only counted per code and reported with the page they were on. `bad-scheme` is counted and never listed, since `mailto:` and `javascript:` are normal.

### Requests

| Code | Meaning | Tried again in a later run |
|---|---|---|
| `saved` | A file was stored. | No (phase 3 updates it) |
| `redirect` | A redirect record was stored. | No |
| `empty` | 204 or 205: nothing to store. | No |
| `sitemap-read` | A sitemap file was read and its entries were stored. | No |
| `robots-tag` | The answer told Slurpo by name not to keep it (section 9). | No |
| `too-large` | Above `limits.max_file_size`. | Only when the limit changed |
| `auth-required` | 401. | Yes |
| `http-error` | Any other status without a saved file. The status is kept. | 4xx: no. 429, 5xx and others: yes. |
| `bad-redirect` | A redirect status without a usable `Location`. | No |
| `timeout`, `network-error`, `tls-error` | No full answer. | Yes |
| `host-closed` | The host or origin was closed before the URL was asked (section 11). Not used on an anchor host, where the URL waits. | Yes |

"Later run" says how `state-store.md` should class the failure for phase 2 reruns. Phase 3 replaces it with its own table. `engine.md`, section 4, says which error of the HTTP client gives which of `timeout`, `network-error` and `tls-error`.

### The record

A decision is reported as one event. Its fields are the same in the database and in `--json` output. An event is sent when a URL is first seen and when its result changes, not for every repeat of the same link (`engine.md`, section 4, "Events"):

```json
{"type":"decision","url":"https://example.com/logout","kind":"page","allowed":false,"code":"rule-exclude","detail":{"rule":1,"text":"exclude regex /logout\\b"},"depth":1,"source":"link","found_on":"https://example.com/"}
```

`source` is `start`, `link`, `redirect`, `refresh` or `sitemap`. `found_on` is null for a start URL.

### Dry run

`slurpo mirror <site> --dry-run` requests `robots.txt` of the start hosts and the start URLs with their redirects. It then prints one line for each start URL and for each distinct discovery on those pages, and stops. It requests nothing else, saves nothing and does not touch the state folder.

```
allow  page    https://example.com/            start
allow  needed  https://cdn.example.net/a.css   needed-file (robots.txt not read)
block  page    https://example.com/logout      rule-exclude: rule 1, exclude regex /logout\b
```

`robots.txt` of other hosts is not read, and the line says so. Sitemaps are not read. With `sitemaps: true` one line says that.

## 8. Redirects

The HTTP client never follows a redirect by itself. A redirect is an answer that produces one discovery.

- **Which answers.** Status 301, 302, 303, 307 and 308 with a `Location` that normalises. All are treated alike, since Slurpo only sends GET. Any other 3xx is an `http-error`. A missing or rejected `Location` is a `bad-redirect`, except that a target rejected as `too-long` or `credentials` keeps that code as detail.
- **Reading `Location`.** Node gives header bytes as Latin-1. If the bytes are valid UTF-8, read them as UTF-8. If not, percent-encode every byte from 0x80 up. Then normalise against the URL that was asked for. The fragment is dropped. This is `readLocation(header, requestUrl)` in `src/core/urls/normalise.ts`. It returns the URL or the rejection code; a header that is missing altogether is the caller's case.
- **What is stored.** A redirect record: the URL, the target and the status. It is stored also when the target is then blocked. A redirecting URL has no file and no path.
- **The target** is a discovery with the kinds and position of section 3. It goes through the whole decision order. From a start URL it is always allowed, up to the ten hops below. Robots rules of the target's host are checked for every hop, also from a start URL.
- **Ten hops.** The eleventh redirect in a row is blocked with `redirect-limit`.
- **Loops** cannot run forever, because each URL is requested once. A to B to A ends when A has already been asked.

### Finding the final URL

`resolve(url)` follows redirect records, and the aliases of `state-store.md`, section 7, until it reaches a URL that has neither. It gives up after 10 records or when it meets a URL twice. The store does this in `linksOf`. Links are rewritten to the file of the final URL. If there is no final URL, or it was not saved, the link counts as not saved. For reports, the URL is then shown with `redirect-loop`, `redirect-limit` or `redirect-blocked` and the code of the target. These three are worked out from the records and not stored.

### Cases

| Case | What happens |
|---|---|
| `http://example.com/a` to `https://example.com/a` | Two URLs, one redirect record. The `https` URL is saved. |
| `https` to `http` | The same. It is followed if allowed. No `Referer` and no login is sent (section 11). |
| `/docs` to `/docs/` | Redirect record. Links to both open the same file. |
| `https://example.com/` to `https://www.example.com/`, as start URL | Allowed. Both have the same bare host, so the scope does not change. |
| `https://example.com/` to `https://example.org/`, as start URL | Allowed, and `example.org` becomes an anchor. Notice `start-moved`. |
| A link in scope that redirects to another site | The redirect record is stored and the target is `out-of-scope`. The link stays a link to the live site. |
| An image in scope that redirects to a CDN | The kind stays `needed`, so `assets: anywhere` allows the target. |
| A URL that redirects to itself | If the answer set a cookie that Slurpo keeps, the URL is asked once more. Otherwise, or the second time, it is a loop. |

### Meta refresh

`<meta http-equiv="refresh">` with a URL is not a redirect. The page is saved like any other, no redirect record is made, and `localize.md` rewrites the URL in it. The target is a discovery of kind `page` with the source `refresh`. It costs no depth but counts as a hop, so endless refresh chains stop at 10. It gets no start-URL privilege. A refresh to the page's own URL is ignored. The `Refresh` response header is ignored.

## 9. Robots

### Fetching `robots.txt`

- There is one `robots.txt` per scheme, host and port. It is fetched before the first request of any kind to that origin, in **every** mode, because rules that name Slurpo always apply.
- It is requested with the site's user agent, login, pacing, timeout and attempts. It is not subject to the decision order, is never written into the mirror and does not count as a file. It is not a URL row of the state store either: the engine asks for it directly and keeps it with `putRobots`.
- The stored copy is used for 24 hours. The next request to the origin after that fetches it again, also in the middle of a run. If the content changed, URLs of that origin blocked with `robots` are decided again.
- At most the first 512,000 bytes are read.

| Answer | Effect |
|---|---|
| 2xx | Parsed, whatever its media type. An HTML page has no valid lines and so no rules. |
| Redirect | Followed for up to 5 hops, to any host. This is the one place where Slurpo follows redirects inside one job. Each hop is paced like any request to its host. The result counts for the origin first asked. More hops or a loop count as 404. |
| 4xx except 429 (also 401 and 403) | No rules: everything is allowed. |
| 429, 5xx, timeout, connection or certificate error after all attempts | Unreachable. A stored copy up to 30 days old is used. Without one, everything that `robots.txt` would be checked for is off limits: the origin is closed (section 11) with the reason `robots-unreachable`. |

Under `ignore`, and for needed files under `pages-only`, an unreachable `robots.txt` blocks nothing. This follows RFC 9309, which treats "unavailable" as no rules and "unreachable" as a full disallow.

On site B `robots.txt` needs the login. Without credentials it answers 401, which allows everything. The start URL then answers 401 and the run ends with exit code 5.

### Parsing

1. Drop a UTF-8 byte order mark. Turn each byte from 0x80 up into `%XX`. Split at CR, LF or CR LF.
2. Cut each line at `#`. Split it at the first `:` and trim both parts. Ignore a line without `:`. Names ignore case.
3. `User-agent` lines in a row start one group. The group's lines are `Allow`, `Disallow` and `Crawl-delay`. The next `User-agent` line after one of these starts a new group. Blank lines, `Sitemap` and unknown lines do not end a group.
4. Lines before the first `User-agent` are ignored. `Sitemap` counts wherever it stands.
5. An empty `Allow` or `Disallow` does nothing.
6. A rule that starts with neither `/` nor `*` gets a `/` in front.
7. The rule is put through `tidy` (section 2), so both sides are encoded alike. A `$` at the end means "end of URL". Any other `$` becomes `%24`. Runs of `*` become one.

### Which groups apply

The name in a group is its leading run of letters, `_` and `-`, in lower case, or `*`. `Slurpo/1.0` counts as `slurpo`.

- **Named groups** are those for `slurpo`. They apply in every mode, also when `user_agent` is changed.
- **Own groups** are the named groups plus those for the first product name in `user_agent`, for example `archivebot` in `ArchiveBot/2 (+https://…)`.
- When own groups exist, they are combined and the `*` groups are not used. Otherwise all `*` groups are combined.

### Matching

The rule is compared with the path and query of the normalised URL, in which `*` is written `%2A` and `$` is written `%24`. `*` stands for any run of characters, including none. The longest rule that matches wins, counted in characters after step 7. If an `Allow` and a `Disallow` are equally long, `Allow` wins. If nothing matches, the URL is allowed.

Matching must not use a regular expression, because `robots.txt` comes from the site and could be made slow on purpose. This takes linear steps:

```ts
export function robotsRuleMatches(rule: string, target: string): boolean {
  const toEnd = rule.endsWith("$");
  const parts = (toEnd ? rule.slice(0, -1) : rule).split("*");
  const first = parts[0] as string;
  if (!target.startsWith(first)) return false;
  let at = first.length;
  if (parts.length === 1) return !toEnd || at === target.length;
  for (const part of parts.slice(1, -1)) {
    const found = target.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  const last = parts.at(-1) as string;
  if (toEnd) return target.length - last.length >= at && target.endsWith(last);
  return target.indexOf(last, at) !== -1;
}
```

Every rule below stands in a group for `*`. `;` separates lines.

| # | Rules | Path and query | Result | Why |
|---|---|---|---|---|
| 1 | `Disallow: /private/` | `/private/a` | block | Prefix |
| 2 | `Disallow: /private/` | `/private` | allow | The slash is part of the rule |
| 3 | `Disallow: /private` | `/private-club` | block | A prefix is not a folder |
| 4 | `Disallow: /Private/` | `/private/a` | allow | Case matters |
| 5 | `Disallow:` | `/a` | allow | An empty rule does nothing |
| 6 | `Disallow: /` | `/` | block | Everything |
| 7 | `Disallow: /a; Allow: /a/b` | `/a/b/c` | allow | The longer rule wins |
| 8 | `Allow: /a; Disallow: /a` | `/a` | allow | Same length: `Allow` wins |
| 9 | `Allow: /; Disallow: /a` | `/a` | block | The longer rule wins, whatever the order |
| 10 | `Disallow: /*.js$` | `/x/app.js` | block | `*` and `$` |
| 11 | `Disallow: /*.js$` | `/x/app.js?v=1` | allow | `$` is the end of the URL, query included |
| 12 | `Disallow: /*.js` | `/x/app.js?v=1` | block | Without `$` |
| 13 | `Disallow: *?replytocom` | `/post/?replytocom=5` | block | A rule may start with `*` (site E) |
| 14 | `Disallow: */attachment/*` | `/2020/attachment/7` | block | Site E |
| 15 | `Disallow: /; Allow: /*.css$` | `/wp-includes/a.css` | allow | Longer, so it wins (site E) |
| 16 | `Disallow: /wp-admin/; Allow: /wp-admin/admin-ajax.php` | `/wp-admin/admin-ajax.php?a=1` | allow | WordPress default |
| 17 | `Disallow: /a*b*c$` | `/aXbYcZc` | block | The last part must reach the end |
| 18 | `Disallow: /a*b*c$` | `/aXbYcZ` | allow | It does not |
| 19 | `Disallow: /truyện` | `/truy%E1%BB%87n-ma/` | block | Letters are compared in encoded form |
| 20 | `Disallow: /truy%e1%bb%87n` | `/truy%E1%BB%87n-ma/` | block | Hex case does not matter |
| 21 | `Disallow: /%7Ejoe/` | `/~joe/a` | block | Needless encoding does not matter |
| 22 | `Disallow: /a%2Fb` | `/a/b` | allow | `%2F` is not `/` |
| 23 | `Disallow: /price-%24` | `/price-$5` | block | `%24` is a literal `$` |
| 24 | `Disallow: /a$b` | `/a$b/c` | block | `$` inside a rule is literal |
| 25 | `Disallow: /a%2Ab` | `/a*b` | block | `%2A` is a literal `*` |
| 26 | `Disallow: wp-admin/` | `/wp-admin/x` | block | A missing first `/` is added |

### The three values of `robots`

| URL or mark | `obey` | `pages-only` | `ignore` |
|---|---|---|---|
| Start URL, page link, sitemap URL, meta refresh target | own groups, else `*` | own groups, else `*` | named groups only |
| Needed file, in scope or not | own groups, else `*` | named groups only | named groups only |
| URL found as both kinds | allowed if either kind is | allowed if either kind is | named groups only |
| Redirect target | by the kinds it was given | by the kinds it was given | named groups only |
| Sitemap listed in `robots.txt`, and its children | named groups only | named groups only | named groups only |
| Sitemap at a well-known place | own groups, else `*` | own groups, else `*` | named groups only |
| `Crawl-delay` | own groups, else `*` | own groups, else `*` | named groups only |
| Robots meta tag and `X-Robots-Tag` for `robots` | page links of that page | page links of that page | no effect |
| The same marks for `slurpo` | obeyed | obeyed | obeyed |

- "Named groups only" means: if a `slurpo` group exists, its rules apply; if not, everything is allowed.
- What counts is the kind, not the step that allowed the URL. `/wp-includes/jquery.js` on the site's own host is in scope, and `pages-only` still skips the check for it because a page needs it.
- `ignore` prints one line at the start of each run that says `robots.txt` is ignored.

### `Crawl-delay`

A number of seconds, whole or with decimals. Other values are ignored. If the groups that apply hold several, the largest counts. It raises the delay of section 11 when it is longer. There is no upper limit. Above 30 seconds one notice (`long-crawl-delay`) says how slow the crawl will be.

### Robots meta tag and `X-Robots-Tag`

- Read `<meta name="robots">` and `<meta name="slurpo">`, in any letter case, and every `X-Robots-Tag` header line. Values are separated by commas. All sources are combined.
- A header value may start with a robot name: `slurpo: noindex`. The name holds until the next name or the end of that header line. `unavailable_after`, `max-snippet`, `max-image-preview` and `max-video-preview` also carry a colon and are not robot names. Handle each header line on its own; do not join them first.
- `none` means `noindex, nofollow`.

| Word | For `robots`, or without a name | For `slurpo` by name |
|---|---|---|
| `nofollow` | The page's `page` links are blocked (`nofollow`, detail `page`), under `obey` and `pages-only`. That is every place of kind `page`: links, frames, GET forms, `rel="next"` and the rest of `localize.md`, section 4. Needed files are fetched. | The same, in every mode |
| `noindex` | No effect. The page is saved and its links are followed. | The answer is not kept (`robots-tag`) and its links are not read |
| `noarchive` | No effect. | As `noindex` |
| Anything else | No effect. | No effect |

Why `noindex` does nothing: it asks search engines not to list a page. WordPress sites put it on their listing pages, so obeying it would leave holes in every offline copy. `noarchive` asks search engines not to offer their cached copy to the public. A private offline copy is neither. A site that means Slurpo can say so by name, and then both words work.

The words `noindex` and `noarchive` are stored with the page, so that phase 3 can report them.

### `rel="nofollow"`

- It applies to `page` links in `a`, `area` and `form` elements whose `rel` holds the word `nofollow`, in any letter case, separated by white space. `ugc` and `sponsored` alone have no effect.
- With `nofollow: obey` such a discovery is blocked (`nofollow`, detail `link`). With `nofollow: ignore` it is an ordinary link.
- The `nofollow` setting covers only `rel`. The meta tag and the header belong to `robots`.

## 10. Sitemaps

Sitemaps are read only when `sitemaps: true`.

### Where they are looked for

For the origin of each anchor:

1. Every `Sitemap:` line of its `robots.txt`, resolved against the address of `robots.txt`. It may be on another host.
2. Only if there is none: `/sitemap.xml`, then `/sitemap_index.xml`, then `/wp-sitemap.xml`. The first that holds a sitemap is used, and the others are not asked for.

### Reading them

| Topic | Rule |
|---|---|
| Kinds | `urlset`, `sitemapindex`, and `text/plain` with one URL per line. RSS and Atom are not read. |
| What is taken | `loc` and `lastmod` directly inside `url` or `sitemap`, with any namespace prefix. So `image:loc`, which sits in `image:image`, is left out, as are `video:…`, `xhtml:link`, `changefreq` and `priority`. |
| Parser | A small streaming scanner for tags, text, CDATA, comments, the five named entities and numeric ones. It reads no DTD and loads nothing from outside. |
| Gzip | Recognised by the first two bytes, `1F 8B`, after any `Content-Encoding` is undone. |
| Index files | Children are read if they have the same bare host as the index. Others are skipped with one warning. An index may hold an index, three levels deep. |
| Per file | At most 50 MiB after unpacking and 50,000 entries. The rest is dropped with a warning. |
| Per site | At most 2,000 sitemap files and 1,000,000 URLs. The rest is dropped with a warning. |
| Failure | A listed sitemap or child that fails gives a warning and the crawl goes on. A well-known place that answers 404 is silent. If nothing was found, one warning (`no-sitemap`) says so. |

A sitemap file goes through `robots.txt` as in section 9, and through pacing, but not through `rules`, `scope` or the limits. It is not saved in the mirror and does not count as a file. Each is read once per crawl. In phase 2, a run that continues an earlier one does not read a sitemap again that was read in full.

### How a sitemap file is recorded

A sitemap file is a URL row of the state store with the **sitemap mark** (a third bit beside `page` and `needed`, which no place in a page can give).

| Fact | Value |
|---|---|
| Decision code | `sitemap-file`, with the detail `robots.txt`, `well-known` or `index`. |
| Source | `sitemap`. The page it was found on is empty for a listed or well-known sitemap, and the index for a child. |
| Position | `depth` is its level: 0 for a listed or well-known sitemap, 1 and 2 for the children of an index. A child that would be at level 3 is blocked with `too-deep`. `chain` is 0. `hops` counts redirects as for any URL. |
| A redirect | Stored as a redirect record. The target takes over the sitemap mark and the level, may be on any host, and is cut off after 10 hops. |
| Read in full | Request code `sitemap-read`. The entries are stored as link rows of the sitemap, and their `loc` URLs are discoveries as below. |
| Not a sitemap, or failed | A well-known place that answers 404 is an `http-error` and nothing more. Any other failure also gives the warning of the table above. |
| A URL that is also linked from a page | The row gains the kind `page` or `needed`, and is still not saved as a file. The link stays a link to the live site. |
| A URL that an earlier run saved as a file, before `sitemaps: true` | The sitemap is not read. One warning (`sitemap-is-saved-file`) names it. Phase 3, which can fetch a saved URL again, lifts this. |

### Their URLs

Each `loc` is a discovery of kind `page` with depth 1 and the source `sitemap`. It goes through the whole decision order, so `rules`, `scope`, `robots` and the limits all apply.

### `lastmod`

It is kept for phase 3 (D18). Store the text as written, and its time in milliseconds when it is a W3C date: `2026`, `2026-12`, `2026-12-01`, or a date, `T`, a time and a zone (`Z` or `+07:00`). A date without a time is midnight UTC. Anything else, including a day that does not exist, is stored without a time. JavaScript's `Date` turns 31 February into 3 March, so check the day yourself. When several sitemaps list a URL, the latest time counts. The `lastmod` of child sitemaps is stored too. Phase 2 does nothing with these values.

## 11. Requests

### Headers

| Header | Value |
|---|---|
| `User-Agent` | `user_agent`, on every request, including `robots.txt` and sitemaps. The default is `Slurpo/<major>.<minor>`. Slurpo never sends a browser's name unless the user writes one. A value with characters that a header cannot hold ends the command with exit code 2. |
| `Accept` | `*/*` |
| `Accept-Encoding` | What the client can undo: `gzip, deflate, br`. |
| `Referer` | See below. |
| `Authorization`, `auth.headers`, `Cookie` | See "Logins". |

No `Accept-Language` is sent.

**`Referer`** follows the browsers' default. It is based on the page or stylesheet where the URL was first allowed.

| Case | Sent |
|---|---|
| Same scheme, host and port | The full URL of that page |
| Another origin | Only its origin and `/` |
| From `https` to `http` | Nothing |
| Start URLs, sitemap URLs, `robots.txt`, sitemaps | Nothing |
| A redirect target | Worked out again from the page that held the link, not from the redirecting URL |

### Logins

- `auth.basic` and `auth.headers` are sent only to URLs whose bare host and port are those of a start URL **as written in the project file**. If all start URLs with that host are `https`, they are sent only over `https`. An anchor that came from a redirect gets nothing.
- Basic credentials are sent with the first request, without waiting for a 401.
- `auth.cookies_file` fills a cookie jar, and the usual cookie rules decide where each cookie goes. Cookies set by answers are kept in memory for the run and sent back. In phase 2 they are not written to disk. `engine.md`, section 4 ("Logins"), has the file format and the moment secrets are read.
- A 401 from a start URL ends the run at once with exit code 5. A 401 elsewhere is an `auth-required` failure of that URL.

### Pacing

What an observer at the server sees with the defaults: one connection at a time per host, and 1.0 to 1.5 seconds between the starts of two requests.

- **Host** here means the bare host, whatever the scheme or port. `www.example.com` and `example.com` are nearly always one server.
- **Delay** is the larger of `per_host.delay` and `Crawl-delay`.
- **Gap.** After each request to a host starts, the next may start after `delay × (1 + r)`, with `r` drawn evenly from 0 to `per_host.jitter`. Jitter only adds, so the delay is a promise. The mean gap with the defaults is 1.25 s.
- At most `per_host.connections` requests to one host, and `connections` in total, are open at a time. A request counts until its body is complete.
- Everything counts: pages, files, `robots.txt`, sitemaps, redirects and retries.
- Use a clock that never jumps (`performance.now()`).
- Two Slurpo processes that crawl the same host do not know of each other.

### Timeouts

`timeout` is the longest wait without progress: for the connection and the response headers together, and then between two pieces of the body. A large file that keeps arriving is not cut off.

### Retries

`attempts` counts the first try. A retry starts the file from the beginning.

| Answer | Tried again now | Wait before the next try |
|---|---|---|
| 429, 503 | yes | `Retry-After` if sent, else 10 s, 30 s, 90 s and so on, at most 5 minutes. The **whole host** waits, not only this URL. |
| 502, 504, timeout, connection or DNS error, body cut short | yes | 10 s, 30 s, 90 s and so on, at most 5 minutes. Only this URL waits. |
| Certificate error | no | – |
| A `Content-Encoding` that Slurpo did not ask for | no | – |
| 500, 202, any other 4xx or 5xx | no | – |

For a failed request, the HTTP client says in `HttpError.retry` whether the table tries it again (`engine.md`, section 4.1): a certificate error and an unasked `Content-Encoding` are the two that are not.

`Retry-After` is a number of seconds or an HTTP date. A date in the past counts as 0. The normal gap always applies on top. Phase 2 makes the host wait for `Retry-After` because three quick 429s in a row are what stopped the spike on site A (E1). The waiting times must be injectable, so tests need not wait.

### Closing a host

A host is closed for the rest of the run when:

- five answers in a row are 429 or 503;
- five URLs in a row used up all attempts on timeouts or connection errors;
- `Retry-After` asks for more than 5 minutes; or
- its `robots.txt` is unreachable (section 9). This closes one origin, and only for URLs that must be checked.

Any other answer starts the count again. The first three reasons close a bare host, because pacing is per bare host. What happens to the URLs still in the queue depends on what was closed:

| Closed | Its URLs |
|---|---|
| An **anchor host**, for one of the first three reasons | They stay in the queue. When nothing else is left to do, the run ends with exit code 1, names the host and the reason, and the crawl counts as not finished. The next run continues. |
| An **anchor origin** whose `robots.txt` is unreachable | The same, for the whole bare host. A site whose own `robots.txt` cannot be read is not crawled through its other origins. |
| **Any other host**, such as a dead advertising server | They fail with `host-closed`, and the crawl can finish. |
| **Any other origin** whose `robots.txt` is unreachable, for example the `http` side of a site that only listens on 443 | The URLs of that origin that must be checked fail with `host-closed`. The other origins of the host go on, and the crawl can finish. |

URLs of a closed host or origin that are found later in the run are treated the same way when their turn comes. A closed host is not stored: it is open again in the next run.

### What counts as a page

The media type is the `Content-Type` up to the first `;`, trimmed and in lower case. Before it is stored or compared, another spelling of a type is replaced by the usual one (`naming.md`, section 4). An answer is an HTML page when it is `text/html` or `application/xhtml+xml`.

When the header is missing or is not a media type:

- the type is `text/html` if the first 512 bytes, after a byte order mark and white space, start with `<!doctype html`, `<html`, `<head`, `<body`, `<title`, `<meta`, `<script` or `<!--`, in any letter case;
- otherwise it is `text/css` if the path of the URL ends in `.css`;
- otherwise there is none.

Slurpo corrects no other wrong header in phase 2. `file_types.replace` does that in phase 9.

## 12. The time budget for user regexes

A regex such as `(a+)+$` can take years on a hostile URL. A timer does not help, because nothing else runs on Node's main thread while a regex does. But V8 can stop a running regex from another thread, and `node:vm` offers exactly that: `script.runInContext(context, { timeout })` starts a watchdog thread and throws `ERR_SCRIPT_EXECUTION_TIMEOUT`. It was tried on Node 24.24 on macOS:

| Measured | Result |
|---|---|
| `(a+)+$` on a 1,900-character URL, limit 100 ms | stopped after 102 ms |
| The context after that | still usable, also after 20 timeouts |
| 120 URLs against 5 ordinary rules, one call | 0.2 ms |
| Overhead of one call | about 0.03 ms |

So rules run on the main thread, in a `vm` context, in batches. A worker thread would also work (`terminate()` stops a regex), but every decision would then wait for a message there and back.

### How it works

1. The rules are compiled once inside one `vm` context. The context holds the list of rules and a function that, for each URL of a batch, returns the number of the first matching rule. Before each test it writes the number of the URL and of the rule into the context.
2. All URLs found on one page that have no stored answer yet go through in one call, at most 1,000 at a time, with a timeout of **250 ms**.
3. On a timeout, the two numbers say which test was running. The answers before that URL are kept. That one test is run again alone with **100 ms**.
4. If it finishes, the batch was only long, and the rest goes on in a new call. If it times out too, the URL is blocked with `rule-timeout`.
5. After **10** timeouts, a rule is suspended for the run: every URL that reaches it is blocked with `rule-timeout` without a test. This bounds the lost time to a few seconds per rule.

`rule-timeout` blocks for `exclude` and `include` alike. Slurpo does not know the answer, and not fetching is the safe side. These URLs are decided again at the start of the next run.

### What is reported

- The first timeout of each rule gives a warning (`slow-rule`) with the rule's number, its text and the URL. The end-of-run summary counts the URLs blocked.
- `slurpo validate` and the start of `slurpo mirror` try each regex, 100 ms each, on six made-up URLs of 2,000 characters: `https://example.com/` followed by `a`, `a/`, `1`, `a-`, `%20` or, after a `?`, `a=1&`, repeated up to a final `!`. A timeout gives the same warning and is not an error. This catches the usual mistakes before a site does.

The `vm` context is not a security boundary and need not be one. Rules come from the user's own project file. Phase 6 (`select.url`) and phase 9 (`transforms` and the other regex keys) should use the same runner.

## 13. What must be stored

`docs/spec/state-store.md` decides the tables. These are the facts.

| Fact | Per | Why |
|---|---|---|
| Normalised URL | URL | The key. |
| `depth`, `chain`, `hops`, the set of kinds | URL | Section 3. |
| Reason code and its detail | URL | Section 7. |
| Number of the first matching rule, or none | URL | So each regex runs once per URL. |
| The page where it was first allowed | URL | `Referer`, and "found on" in reports. |
| Order of discovery | URL | Order of the queue, also after an interruption. |
| Links: from, to, kind, `nofollow` mark, source | file and target | To decide again when a position or a setting changes. Links to blocked URLs are needed too. |
| Redirect record: target, status | redirecting URL | Section 8. |
| Anchors, each with the start URL it came from | site | Section 6. |
| Fingerprint of the decision settings | site | Section 4. |
| `robots.txt`: body, status, time fetched, final address | origin | 24-hour and 30-day use, and reports. |
| Sitemap files: URL, level, time read in full, `lastmod` | sitemap | Not read twice. Phase 3. |
| `lastmod`, as text and as time | URL | Phase 3. |
| `noindex` and `noarchive` seen | page | Phase 3 reports. |
| Status, media type, number of tries | request | Section 7. |

The answer to a request, the links found in it and the discoveries they lead to must be stored in one transaction. Otherwise a kill between them would lose links, because the page is not fetched again.

## 14. Where later phases attach

| Phase | What | Where |
|---|---|---|
| 3 | Slower pace after a back-off, kept for the run and stored | Pacing: `delay` becomes the largest of `per_host.delay`, `Crawl-delay` and the stored pace of the host. |
| 3 | 202 with `Retry-After`, and the cause of each delay | The retry table. Each wait already has one cause. |
| 3 | Challenge detection, exit code 5 | On the answer, before it is classed. A challenge counts towards closing the host. |
| 3 | `If-None-Match`, `If-Modified-Since`, 304 | Headers just before the request; 304 as a new request code. |
| 3 | `revisit`, `lastmod`, failed URLs, `--refetch` | They choose which known URLs enter the queue. The decision order does not change. |
| 3 | Suggestions in `slurpo report` | Counts of `robots` by kind (names `robots: pages-only`), `nofollow` and `out-of-scope` by host. |
| 4 | URLs requested by a rendered page | Discoveries of kind `needed`. |
| 9 | `external_depth` | Step 7: an out-of-scope `page` link is allowed up to that many links outside. Needs one more counter. |
| 9 | `transforms` with `include-url` and `exclude-url` | Between steps 3 and 4. |
| 9 | `file_types` | After the answer's media type is known. |
| 9 | `per_host.applies_to`, `proxy`, `tls` | Section 11. |

## 15. Properties and scenarios the tests check

### Unit and property tests

1. Every row of the tables in sections 2, 4, 6 and 9.
2. `normalise(normalise(x)) = normalise(x)` for random texts made of troublesome parts: `%`, `%2`, `%41`, `%2e`, `%2F`, `//`, `..`, `\`, `^`, letters in NFC and NFD, lone surrogates.
3. A normalised URL holds only ASCII from `!` to `~`, no `#`, and no `%` without two upper-case hex digits.
4. For random link graphs with redirects, blocked pages and a random `max_depth`, every order of work gives the same set of URLs and the same positions.
5. The robots matcher agrees with a simple regex translation on random short rules, and answers in under 10 ms for a rule of 900 `*a` against 1,900 characters.
6. `(a+)+$` as a rule is stopped on all three systems, and the run goes on.

### Test website

| Scenario | What to assert from the request log and the state |
|---|---|
| `scope` | Each scope value fetches exactly its URLs. `www` and the bare host are one. A preset rule wins over a site rule. |
| `assets` | Needed files from the asset host are fetched, page links there are not. With `assets: in-scope` neither is. |
| `robots` | `robots.txt` comes before anything else on each host. The three values as in section 9, and a group for `Slurpo` under each. `noindex` is saved. `nofollow` in the meta tag, the header and `rel`. Gaps follow `Crawl-delay`. |
| `sitemap` | An index with a gzipped child. An excluded URL in it is not fetched. `lastmod` is stored. A second run asks for nothing. |
| `redirects` | 10 hops arrive and 11 do not. A loop ends. A target out of scope is not fetched. A start URL that moves to another host brings that host into scope. `http` to `https`. A raw UTF-8 `Location`. |
| `auth-basic` | `robots.txt` gets the login. A second host never does. Without credentials the run exits with 5. |
| `traps` | Repeated segments stop. The calendar stops at `max_depth` or `max_files`. |
| `basic` | Gaps of at least 900 ms and one connection. `Referer` as in section 11. `--dry-run` asks only for `robots.txt` and the start URLs. |

## Departures from the plan

| Plan | Here | Why |
|---|---|---|
| `robots-parser` was on the list of libraries. | Slurpo's own parser and matcher, about 100 lines. | Named groups must be asked for on their own (D21), a custom user agent adds a second name, rules are matched in the same encoding as our URLs, and the time must be bounded. Checking a library against all this is as much work as the code. |
| Waiting for `Retry-After` arrives in phase 3. | Phase 2 already waits for it, for the whole host, and closes a host after five 429 or 503 answers in a row. Remembering the slower pace stays in phase 3. | Phase 2 retries 429 and 503. Without waiting it would repeat the mistake E1 found. |
| `Crawl-delay` is listed under phase 3 as well as in the phase 2 `robots` scenario. | Phase 2. | `project-file.md` promises it with `per_host.delay`, which is a phase 2 key. |
| `scope` is defined by the start URL. | Where a start URL redirects to is an anchor as well. | The plan says such a target "is treated as part of the site". Without this, a site that moved gives a mirror of one page. |
| The checks come in the order rules, scope, assets, then limits. | The repeated-segment guard runs before `rules`. | The set of URLs is the same. Hostile URLs never reach a user regex. |

The first three rows were accepted in the review of the four specifications, and `docs/plan.md` now says the same. They stay here as the record of why.

## Settled with the sibling specifications

Nothing is in dispute. These points were settled in the review of the four specifications.

| With | Point | Outcome |
|---|---|---|
| `naming.md` | Its assumptions about the normalised URL. | All hold. Row 105 of its case table (`https://example.com/a?`) can no longer occur, because an empty query is dropped; the row is still right for the function on its own. Row 58 holds raw letters; normalising turns it into row 57 first. |
| `state-store.md` | The queue order holds among at most 256 open hosts, not among all hosts. | Bounded memory wins. Section 3 states the order as the store delivers it. The claim that the set of fetched URLs does not depend on the order still holds, for the reason given there. |
| `localize.md` | A frame is a page, not a needed file. | Accepted. Section 3 no longer names frames as a reason for the `chain` limit, and sections 3, 4 and 9 say what follows for depth, `assets: anywhere` and `robots: pages-only`. |
| `state-store.md` | "Alias record" meant a redirect here and the two-scheme pointer there. | This document says redirect record. Alias is the store's word. |
| `state-store.md` | Limits (`too-deep` and the like) are "blocked" here and `skipped` there. | Both stand. Section 7 points at the store's table. |
| `state-store.md` | An unreachable `robots.txt` closes an origin, while the queue works by bare host. | Section 11 says what happens for an anchor origin and for any other. `engine.md`, section 3, has the calls. |

## Decisions made here

1. Only differences without meaning are removed from a URL. Query order, doubled slashes, `index.html`, `http` and `www.` all stay (section 2).
2. An empty query is dropped, a lone `%` becomes `%25`, and unreserved characters are decoded.
3. A discovery is decided, not a URL, and one allow is enough. Positions are smallest values, so the result does not depend on order (section 3).
4. Needed files keep the depth of their page and have their own limit of 10 in a row. Sitemap URLs have depth 1. A frame is a page and is one link deeper.
5. `max_files` counts the whole mirror, not one run (section 4).
6. Rules with non-ASCII letters are matched against a readable form of the URL (section 5).
7. `directory` with a start URL without a trailing slash means the parent folder, with a notice. Ports must match in every scope except `any` (section 6).
8. `robots.txt` is fetched in every mode and kept for 24 hours. Unreachable means closed (section 9).
9. `noindex` and `noarchive` have no effect unless they name Slurpo.
10. A meta refresh is a page link that costs a hop instead of depth (section 8).
11. Jitter only adds to the delay. `www.` and the bare host share one pace (section 11).
12. Logins go only to the hosts written in `start_urls`. `Referer` follows the browsers' default.
13. User regexes run in a `vm` context with a timeout. An unclear answer blocks the URL (section 12).

Sentences that `docs/spec/project-file.md` should gain in the same change as the code: that a matcher with non-ASCII letters is compared with the readable form; that jitter only adds; that `limits.max_files` counts files from earlier runs; that `timeout` is the wait without progress; that `robots: ignore` still fetches `robots.txt`; and that a frame is a page, so `max_depth: 0` does not fetch the frames of a start page.

## What this specification assumes about the others

- **`naming.md`: paths.** It maps a normalised URL and a media type to a path. It gives `http` and `https` versions one path and prefers the `https` content. Redirecting URLs claim nothing.
- **`naming.md`: end of a crawl.** Its "finished" crawl is one whose queue ran empty or was ended by `max_files`. A crawl with a closed anchor host is not finished.
- **`naming.md`: media types.** Its section 4 gives the usual spelling of a media type.
- **`state-store.md`: facts.** It stores the facts of section 13, and one answer with its links and discoveries in one transaction. For a URL that is not allowed it keeps the page of the discovery whose code it keeps.
- **`state-store.md`: queue.** It gives the next URL in the order of section 3 among its open hosts, gives every host with waiting URLs its turn, and can lower a position and find the stored links of a file.
- **`state-store.md`: reruns.** It decides which failed URLs a phase 2 rerun asks for again, using the last column of the request table in section 7.
- **`state-store.md`: finished.** It records whether a crawl finished, and keeps `max-files` and `host-closed` URLs of an anchor host in the queue.
- **`localize.md`: kinds.** Its table gives every place a URL can appear exactly one kind, `page` or `needed`, or says it is not fetched at all. That includes frames (which are pages), `form` actions, `link` elements of each `rel`, icons, feeds and meta refresh.
- **`localize.md`: the text and the base.** It hands over the text with entities decoded and the page's character set undone, and the base URL after `<base href>`. The base of an answer is the URL that gave it, after redirects. It decides whether an empty attribute counts as a URL.
- **`localize.md`: marks.** It reports `rel`, the robots meta tags and the meta refresh of a page.
- **`localize.md`: links.** It uses `resolve` (section 8) to find the file behind a link, and puts back the fragment that normalising removed.
- **`engine.md`: the rest.** It defines the HTTP client, the crawl loop that makes the calls of sections 3, 4, 9, 10 and 11 in order, the events and the exit codes.

## Open questions

None for the owner.
