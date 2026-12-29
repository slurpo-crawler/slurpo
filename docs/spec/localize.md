# Finding and rewriting links, version 1

This is the specification of two things that must agree with each other: the **extractor**, which finds every URL in a saved HTML or CSS file, and the **localizer**, which rewrites those URLs and writes the browsable copy. Both use one table of places (sections 4 and 5). "How a mirror is built" in section 3 of `docs/plan.md` is the outline; where this document differs from the plan, see "Departures from the plan" at the end.

Everything here is built in phase 2 unless a later phase is named. The code will live in `src/core/extract/` and `src/core/localize/`. `docs/spec/engine.md` has the module map, the place of both in the crawl loop, and the rest of the `slurpo localize` and `slurpo serve` commands. The parsers are parse5 8.1.1 and css-tree 3.2.1 (both MIT). Results depend on their exact behaviour, so their versions are pinned and a change of either raises the extractor version (section 6).

## Contents

1. Words
2. Which files are documents
3. Reading the bytes: character sets
4. Places in HTML
5. Places in CSS
6. From a place to a link
7. What each link becomes
8. Other edits for offline use
9. Writing the new bytes: splicing
10. The localize pass
11. Where later phases attach
12. What `slurpo serve` must do
13. Tests and fixtures
14. What was checked by script

Then: differences from the E1 spike, departures from the plan, what was settled with the three sibling specifications, decisions made here, what this specification assumes about the others, and open questions.

## 1. Words

| Word | Meaning |
|---|---|
| Document | A saved answer that Slurpo parses and rewrites: an HTML page or a stylesheet (section 2). The word is the state store's. |
| Stored bytes | The bytes of a document in the raw store: the body after `Content-Encoding` is undone, with nothing else done to it. |
| Working bytes | What the extractor and localizer read. They are the stored bytes, except for the two kinds of character set in section 3 that cannot be read as ASCII. |
| Place | One spot in a document where the table says a URL can stand: one attribute, one `srcset` candidate, one `url()`. |
| Sequence number | The number of a place within its document, counting from 0 in source order. In code and in the state store it is `seq`. It is never called a position: that word means the counters `depth`, `chain` and `hops` of `urls-and-rules.md`. |
| Link | A place whose URL may be fetched. Its kind is `page` or `needed`. |
| Reference | A place that is never a reason to fetch: `<link rel="canonical">`, the action of a POST form. It never points into the mirror. |
| Kind code | A small number that says what sort of place a link is (anchor, image, `url()` and so on). Each code is either `page` or `needed`. In code and in the state store it is `code`; `kind` always means `page`, `needed` or reference. |
| Edit | One replacement of a run of working bytes by new bytes. |
| Splice | Apply the edits and copy every other byte unchanged. |
| Plan | The list of edits for one document, together with the tree the result must parse to. |

## 2. Which files are documents

A saved answer is a document when its media type, as `urls-and-rules.md` section 11 works it out ("What counts as a page"), is one of these. Everything else is a direct file and goes straight into the mirror.

| Media type | Read as | Notes |
|---|---|---|
| `text/html` | HTML | Includes answers without a `Content-Type` that start like HTML. |
| `application/xhtml+xml` | HTML | Read with the HTML parser. A page that only works as XML, for example one with `<script src="a.js"/>`, loses the links after that tag. Known limit, no phase planned. |
| `text/css` | CSS | Includes answers without a `Content-Type` whose URL path ends in `.css`. |

- The test uses the media type, not the place where the URL was found. A stylesheet reached through `<a href>` is a document. An image URL that answers with an HTML error page and status 200 is a document.
- The engine must choose the sink (`openBody` in `state-store.md`) before the body is stored. When the header is missing it holds back the first 512 bytes to decide.
- A stylesheet sent as `text/plain` is not a document. A browser in standards mode refuses it as a stylesheet too.
- Not read for links in phase 2: SVG files (`image/svg+xml`), web manifests, feeds, scripts and PDFs. They are direct files. Inline `<svg>` inside an HTML page is read (section 4).
- A document is parsed in memory, whole. Its size is bounded by `limits.max_file_size` and by a fixed limit of 32 MiB (33,554,432 bytes, after `Content-Encoding` is undone). A larger HTML or CSS answer is not kept (`too-large` in `urls-and-rules.md`, section 7). Without the fixed limit one endless page could take all memory, and the parsed tree of a page is many times its size.

## 3. Reading the bytes: character sets

### Detection

The character set of a document is detected **once, when its answer is saved**, and stored with it (`Answer.charset` in `state-store.md`). The engine does it between publishing the blob and the save (step B6 of `state-store.md`, section 9), with the whole body and the `Content-Type` header in hand. The localizer and any later extraction use the stored value and never detect again. This matters because the HTTP header is one of the inputs and is not kept.

The name stored is the one `new TextDecoder(label).encoding` gives, for example `utf-8`, `windows-1258`, `shift_jis`. A label is "known" when that call does not throw, after ASCII white space is trimmed from it.

**HTML.** The first step that gives a known label wins.

| Step | Source | Detail |
|---|---|---|
| 0 | The site's `encoding` setting | Phase 9. Not read in phase 2. |
| 1 | Byte order mark | `EF BB BF` is `utf-8`. `FF FE` is `utf-16le`. `FE FF` is `utf-16be`. |
| 2 | The `charset` parameter of the HTTP `Content-Type` header | Parameters are split at `;`. The name is trimmed and compared without regard to case. The value is trimmed and one pair of double quotes around it is removed. The first `charset` parameter counts. |
| 3 | A `<meta>` element | The first `meta` element in tree order that starts within the first 1,024 bytes and carries a known label. The label is the value of its `charset` attribute; or, when `http-equiv` equals `content-type` (any case), the part of its `content` attribute where the pattern `charset\s*=\s*("[^"]*"\|'[^']*'\|[^\s;"']+)` matches (any case), without the quotes. If the label names `utf-16le` or `utf-16be`, use `utf-8`. If it names `x-user-defined`, use `windows-1252`. The element is found in the tree of section 4, which does not depend on the character set. |
| 4 | Last resort | `utf-8` if the whole body is valid UTF-8 (`new TextDecoder("utf-8", { fatal: true })` does not throw). Otherwise `windows-1252`. |

**CSS.** Steps 0, 1, 2 and 4 are the same. Step 3 is the `@charset` rule: the file starts with the bytes of `@charset "`, followed by a label without `"`, followed by `";`, all within the first 1,024 bytes. `utf-16` labels there mean `utf-8`, as for HTML.

Two known differences from browsers:

- A browser reads an unlabelled stylesheet in the character set of the page that links to it. Slurpo cannot, because a stylesheet has many pages. It uses step 4.
- A browser guesses an unlabelled page from the user's locale. Step 4 does not. The phase 9 `encoding` key is the answer for a site of unlabelled Vietnamese pages in `windows-1258`.

### The stored bytes are never changed

The raw store holds what the server sent (after `Content-Encoding`). Nothing in this document writes to it. What follows is about the copy in the mirror.

### Working bytes

HTML and CSS syntax is ASCII. For a character set in which every byte below `0x80` means the ASCII character, a parser can read the bytes one byte per character and see the right structure, whatever the other bytes mean. That is the basis of splicing (section 9).

| Character set | Working bytes | Extra step |
|---|---|---|
| `utf-8`, every single-byte set (`windows-125x`, `iso-8859-x`, `koi8-r`, `x-user-defined` and so on), `euc-jp` | The stored bytes | None |
| `shift_jis`, `big5`, `gbk`, `gb18030`, `euc-kr` | The stored bytes | CSS text is **masked** before it is read (section 5). HTML needs nothing: no later byte of a character in these sets is one of the characters HTML syntax is made of (`<` `>` `&` `"` `'` `=` `/` and white space). Section 14 has the test. |
| `utf-16le`, `utf-16be`, `iso-2022-jp` | The stored bytes **decoded and written again as UTF-8**, without a byte order mark | These cannot be read as ASCII. The copy in the mirror is UTF-8, and the declaration in the file is corrected by the rule of section 8. From here on the document's character set is `utf-8`. |

- A UTF-8 byte order mark stays in the output. The parser is given the text after it, and every offset is shifted by 3. Without this the parser puts the three bytes into `<body>` and every `<head>` element after them.
- Sequence numbers (section 6) always refer to the working bytes.

## 4. Places in HTML

### Parsing

1. Read the working bytes as Latin-1: `buffer.toString("latin1")`. Every character is one byte, so every offset in the string is a byte offset.
2. Parse with `parse(text, { sourceCodeLocationInfo: true, scriptingEnabled: true })`. With scripting enabled the content of `<noscript>` is text, as in a browser that runs scripts. That is the browser the copy is made for.
3. Walk the tree in document order, including the content of `<template>` elements.

Parse errors never matter. No error code changes what is extracted or whether splicing is trusted (section 9 has its own check). They are not logged. `--verbose` may print a count per code, leaving out `control-character-in-input-stream`, which the Latin-1 reading produces for every byte from `0x80` to `0x9F`.

### Elements the parser copied

Broken nesting such as `<p><a href="x">one<p>two</a>` makes the parser create a second `a` element for one tag in the source. Such a copy has no source location, or the location of the first. parse5 gives the copy **the same attribute list object** as the original (checked on 8.1.1, and a unit test pins it).

- An element without a source location, or whose attribute list object was seen earlier in the walk, adds no places.
- Because the list is shared, a change made to an attribute of the original is a change to the copy. Section 9 relies on this.

### Finding a value in the bytes

For an attribute, parse5 gives the span of the whole attribute. The value inside it is found like this. `raw` is the Latin-1 text of the span.

1. Find the first `=` at index 1 or later. If there is none, the attribute has no value. (Index 0 is skipped because `<a =x>` gives an attribute named `=x`.)
2. Skip tab, line feed, form feed, carriage return and space.
3. If nothing is left, the attribute has no value.
4. If the next character is `"` or `'`: `raw` must end with the same character at a later index. The value is what lies between them. If it does not end so, the value is **unlocatable** (section 9).
5. Otherwise the value is unquoted and runs to the end of `raw`.

An attribute for which parse5 gives no span is not a place. This happens for attributes that a second `<html>` or `<body>` tag adds to the first. They are left as written.

### The text of a value

The parser's own value cannot be used as it stands. It was decoded from Latin-1, so a character that came from a reference (`caf&eacute;.html`) can no longer be told from a byte of the page (`café.html` as UTF-8 bytes), and turning Latin-1 back into the page's character set breaks the first. The rule is **bytes first, references second**:

| The bytes of the value | Its text |
|---|---|
| All ASCII | The parser's value. |
| Anything else | Decode the bytes with the document's character set. Then decode the result as the HTML parser decodes an attribute value: character references, `CR LF` and `CR` to `LF`, NUL to U+FFFD. One exact way is to hand parse5 the fragment `<a x="…">`, with every `"` of the text written as `&quot;`, and read the attribute back. |

### The base URL

- The base of a document is its own URL. A redirecting URL holds no document, so this is the URL "after redirects" that `urls-and-rules.md` asks for.
- If the document has a `base` element with an `href` attribute, take the first in tree order. Resolve its text against the document's URL with `new URL()`. If that works and the scheme is not `data:` or `javascript:`, the result is the base for **every** place in the document, also those before the element. If not, the base stays the document's URL.
- For a stylesheet the base is the stylesheet's own URL. For a `<style>` element and a `style` attribute it is the base of the page.

### The table

This table is the single source for the extractor, the localizer and the link check of the tests. Element and attribute names are matched in the HTML namespace unless the row says SVG. "Form" says how the value is read: `url` (the whole value), `list` (a `srcset` list), `refresh`, or `css`.

Every row is built in phase 2. What happens to a place follows from its kind:

| Kind | Extracted in phase 2 (gives a discovery and a link row) | Rewritten |
|---|---|---|
| `page`, `needed` | Yes | Yes: relative when its target is saved, absolute when not (section 7). |
| reference | No | Only made absolute when it was written relative. It never points into the mirror. |
| not a place | No | No. The bytes stay, except where section 8 removes an attribute. |

| Element | Attribute | Form | Kind | Code | Notes |
|---|---|---|---|---|---|
| `a`, `area` | `href` | url | page | 1 anchor | `rel` is reported (section 6). A `download` attribute changes nothing: it is still a followed link. |
| `iframe`, `frame` | `src` | url | page | 2 frame | A frame is a page of its own, one link deeper than the page that holds it. See "Decisions made here", 4. `rel` is not reported; a page-wide `nofollow` covers it like every `page` place. |
| `iframe`, `frame` | `data-src` | url | page | 2 frame | Lazy frames. |
| `form` | `action` | url | page | 3 form | Only when `method` is missing or is `get` in any case. Otherwise a reference. `rel` is reported. |
| `meta` with `http-equiv` equal to `refresh` in any case | `content` | refresh | page | 4 refresh | Source `refresh`. |
| `link` | `href` | url | by `rel` | by `rel` | Next table. |
| `link` whose `rel` holds `preload` | `imagesrcset` | list | needed | 21 image-candidate | |
| `img` | `src` | url | needed | 20 image | `<image>` is `img` after parsing. |
| `img`, `source` | `srcset` | list | needed | 21 image-candidate | |
| `input` whose `type` is `image` in any case | `src` | url | needed | 20 image | |
| `video` | `poster` | url | needed | 20 image | |
| `body`, `table`, `thead`, `tbody`, `tfoot`, `tr`, `td`, `th` | `background` | url | needed | 20 image | |
| `video`, `audio`, `source`, `track` | `src` | url | needed | 22 media | |
| `script` | `src` | url | needed | 23 script | |
| `embed` | `src` | url | needed | 28 embed | |
| `object` | `data` | url | needed | 28 embed | |
| `button`, `input` | `formaction` | url | reference | none | |
| SVG `a` | `href`, `xlink:href` | url | page | 1 anchor | |
| SVG `image` | `href`, `xlink:href` | url | needed | 20 image | |
| SVG `script` | `href`, `xlink:href` | url | needed | 23 script | |
| Any other SVG element | `href`, `xlink:href` | url | needed | 29 svg-ref | `use`, `feImage` and the like. Most are fragments and are left alone by section 6. |
| Any HTML or SVG element except `iframe` and `frame` | `data-src`, `data-image` | url | needed | 20 image | |
| Any HTML or SVG element | `data-srcset` | list | needed | 21 image-candidate | |
| Any HTML or SVG element | Any other `data-*` whose value, after leading white space, starts with `http://` or `https://` in any case | url | by extension | 6 or 32 | See "Other `data-*` attributes". |
| Any HTML or SVG element | `style` | css | needed | 30 or 31 | Section 5. |
| HTML or SVG `style` element | its text | css | needed | 30 or 31 | Section 5. Each text child is read on its own. |
| `base` | `href` | | not a place | | Sets the base. The attribute is removed (section 8). |

Within one element, places are found in the order of their bytes, so the order of the rows above does not matter.

**`link` elements.** Split `rel` at ASCII white space and lower-case the tokens. Take the first row that matches.

| `rel` holds | Kind | Code |
|---|---|---|
| `stylesheet` (also `alternate stylesheet`) | needed | 24 stylesheet |
| `icon`, `apple-touch-icon`, `apple-touch-icon-precomposed`, `mask-icon` | needed | 25 icon |
| `manifest` | needed | 26 manifest |
| `preload`, `modulepreload` | needed | 27 preload |
| `next`, `prev`, `previous` | page | 5 rel-page |
| Only `dns-prefetch` and `preconnect` tokens | not a place | |
| Anything else, or no `rel` | reference | none |

So feeds, `canonical`, `shortlink`, `EditURI`, oEmbed links, `prefetch` and `search` are references: never fetched because of the `link` element. The WordPress pages in the E1 cache carry 9 to 11 of them each (sites A, B and D). Many are distinct per post: a comments feed, two oEmbed URLs and a short link. At site A's pace of one request every 3 seconds, following them on 40,000 posts would add days and save nothing a reader sees.

**Other `data-*` attributes.** SiteSucker scans every `data-*` value that is an absolute URL, and the plan keeps that. Such an attribute can hold an image for a lazy loader (`data-lazy-src`, `data-original`) or a page for a share button (`data-href`). The path of the URL decides:

| The path ends, in any case, in | Kind | Code |
|---|---|---|
| `.png` `.jpg` `.jpeg` `.gif` `.webp` `.avif` `.svg` `.bmp` `.ico` `.mp4` `.m4v` `.webm` `.ogv` `.ogg` `.oga` `.mp3` `.m4a` `.wav` `.flac` `.woff` `.woff2` `.ttf` `.otf` `.eot` `.css` `.js` `.mjs` | needed | 32 data-needed |
| Anything else | page | 6 data-page |

The phase 9 key `scan_attributes` adds attribute names to the `data-src` row.

### `srcset` lists

A list gives one place per candidate. The candidates are found as the HTML standard finds them:

1. Skip ASCII white space and commas.
2. The URL is the run of characters up to the next ASCII white space.
3. If it ends in one or more commas, they are not part of the URL and the candidate ends there.
4. Otherwise the descriptors run to the next comma that is not inside parentheses.

Only the URL of each candidate is a place. Descriptors and white space stay as written.

### Meta refresh

The `content` value is read as the HTML standard reads it. `ws` is tab, line feed, form feed, carriage return or space.

1. Skip `ws`. Read digits. If there are none and the next character is not `.`, there is no refresh.
2. Skip digits and dots. If the value ends here, there is no URL.
3. The next character must be `;`, `,` or `ws`. If not, there is no refresh.
4. Skip `ws`, then one `;` or `,` if present, then `ws`. If the value ends here, there is no URL.
5. If what follows starts with `url` (any case), then optional `ws`, then `=`: skip all that and the `ws` after it.
6. If the next character is `"` or `'`, skip it, and the URL ends before the next such character, or at the end of the value if there is none. Otherwise the URL runs to the end.

The URL is the place. A refresh without a URL has no place.

### Not read in phase 2

These stay exactly as written. None is a place, so none uses up a sequence number.

| What | Why, and when it changes |
|---|---|
| Text of `<script>`, including JSON-LD and import maps | The plan: Slurpo does not see URLs inside JavaScript. Phase 4 records what scripts request. |
| Content of `<noscript>` | It is text to a browser that runs scripts, so nobody sees it in the copy. It often holds tracking pixels. No phase planned. |
| HTML comments, including conditional comments | Phase 9, `scan: [comments]`. |
| `iframe` `srcdoc` | A document inside an attribute. No phase planned. |
| `a` and `area` `ping` | A tracking beacon. |
| `cite`, `longdesc`, `usemap`, `profile`, `html` `manifest`, `object` `codebase`, `classid` and `archive`, `itemid`, `itemtype` | Not followed by a browser on its own, or obsolete. |
| `meta` `content` other than a refresh (`og:image`, `twitter:image` and so on) | Facts about the live page. |
| `url(...)` in SVG presentation attributes such as `fill` | Nearly always a fragment. |
| MathML `href` | Rare. |
| Attributes without a source span (see above) | Cannot be found in the bytes. |

## 5. Places in CSS

CSS is read by css-tree's **tokeniser**, not its parser. The tokeniser never fails and never skips a declaration it does not understand, so URLs inside vendor hacks and custom properties are found. On 36 real stylesheets and 759 `<style>` elements from the E1 cache it found the same 441 URLs as the parser did.

### The finder

Input: a CSS text. Output: places with their span in that text. Walk the tokens once, keeping a stack of open functions and parentheses.

| Token | Action |
|---|---|
| url-token, for example `url(a.png)` | A place, form **bare**. Its span is the whole token. Its value is `csstree.url.decode` of the token. |
| function-token named `url`, then optional white space, then a string-token | A place, form **string**. Its span is the string token alone. Its value is `csstree.string.decode` of it. |
| at-keyword `@import`, then white space and comments, then a string-token | A place, form string, code 31. (`@import url(...)` is caught by the first two rows and also gets code 31.) |
| string-token directly inside `image-set(` or `-webkit-image-set(`, not inside a function nested in it | A place, form string. |
| at-keyword `@namespace`, `@document` or `@-moz-document` | Skip every token up to the next `;` or `{`. A URL there is a name or a pattern, not a file. |
| bad-url-token, bad-string-token | Nothing. A browser drops them too. |
| Anything else | Push and pop the stack on function-tokens, `(` and `)`. |

- Function and at-rule names are compared after `csstree.ident.decode`, in lower case.
- css-tree ships no TypeScript types. The calls named here (`tokenize`, the token types, and the three decoders) are declared in `src/core/extract/css-tree.d.ts`.
- Every place is kind `needed`. The code is 31 css-import for the place that follows `@import`, and 30 css-url for all others.
- Not read: `src()`, `attr()`, the Internet Explorer forms `filter: progid:…(src='a.png')` and `expression()`, and `sourceMappingURL` comments.

### Where the finder runs

| CSS text | Text given to the finder | Value of a place |
|---|---|---|
| A stylesheet | The working bytes as Latin-1, masked if needed, after a UTF-8 byte order mark | Decode the bytes of the span with the document's character set, then apply the css-tree decoder to that text. Bytes first, escapes second, for the same reason as in section 4. |
| A text child of a `style` element | The bytes of the text node as Latin-1, masked if needed | The same. |
| A `style` attribute | The text of the value (section 4), which is already real text | The value the finder gives. |

### Masking

In `shift_jis`, `big5`, `gbk`, `gb18030` and `euc-kr` the second byte of a character can be `\`, `{`, `}` or a letter. In Shift_JIS the letter `ソ` is `83 5C`, and `5C` is a backslash: read byte by byte, `font-family:"ソ"` never closes its string, and every later `url()` is lost. So for these five sets, before a Latin-1 text goes to the finder, each such byte is replaced by `0x80` **in the copy the finder reads**. The output still comes from the working bytes.

```
i = 0
while i < length:
  if byte[i] < 0x80: i += 1; continue
  n = 4 if the set is gb18030 and byte[i+1] is 0x30..0x39, else 2
  if i + n <= length and decoding byte[i .. i+n) gives exactly one character other than U+FFFD:
    every byte below 0x80 among byte[i+1 .. i+n) becomes 0x80 in the copy
    i += n
  else:
    i += 1
```

## 6. From a place to a link

### Which places carry a URL

Take the text of the place and remove leading and trailing characters from U+0000 to U+0020.

| The text | Result |
|---|---|
| Empty | Not a URL. Left as written. An empty attribute never counts as a URL. |
| Starts with `#`, and the base is the document's own URL (both compared after normalising) | A jump inside the page. Left as written. |
| Starts with `#`, and a `<base href>` moved the base elsewhere | A URL like any other. The base element is removed (section 8), so the link must be written out. |
| Anything else | Handed to `normalise(text, base)` of `urls-and-rules.md`. |

`normalise` rejects `javascript:`, `data:`, `mailto:`, `tel:`, `blob:`, `about:` and every other scheme than `http` and `https` with `bad-scheme`. Such a place is left exactly as written. So is one rejected as `bad-url` or `credentials`.

White space inside the text needs no care here: `normalise` removes tabs and line breaks, as browsers do.

**The fragment.** `normalise` drops it. The extractor keeps it: `new URL(trimmed, base).hash`, which is empty or starts with `#` and is plain ASCII. The localizer puts it back (section 7).

### Sequence number

Every place gets a number, its `seq`: 0, 1, 2 and so on, in the order of the first byte of its value in the working bytes. Candidates of one `srcset` and URLs of one `style` attribute share that byte, and are ordered by where they stand inside the value.

- Places that end up empty, as fragments, rejected, or as references **still use up a number**. The numbering depends only on the bytes and the table, never on what the URLs are.
- The same working bytes and the same `links_key` always give the same numbers.
- This is the `seq` of `state-store.md`, and it confirms what that document assumed.

### What the extractor returns

```ts
type PlaceKind = Kind | "reference";   // in src/core/types.ts; `Kind` is "page" | "needed" everywhere else

interface Place {
  seq: number;
  kind: PlaceKind;
  code: number;                 // kind code; 0 for a reference
  text: string;                 // the text of the place, real characters
  fragment: string;             // "" or "#…"
  source: "link" | "refresh";
  rel: string[];                // lower-case tokens of rel, for a, area and form; otherwise empty
  carriesUrl: boolean;          // false for the empty and in-page cases above
}

interface Extraction {
  charset: string;              // as stored
  base: string;                 // after <base href>
  places: Place[];
  robots: { name: "robots" | "slurpo"; content: string }[];   // every such meta element, in order
}
```

- `robots` holds the `content` of every `meta` element whose `name` is `robots` or `slurpo` in any case. `urls-and-rules.md` reads the words.
- The localizer gets more per place (its span, quote and form). That is inside the module.

### What is handed on

For each place with `carriesUrl` and kind `page` or `needed`, the engine makes one discovery for `urls-and-rules.md`: the text, the base, the kind, the mark "nofollow" when `rel` holds `nofollow`, and the source. If the text normalises, one link row goes to the state store:

| Field of `LinkInput` | Value |
|---|---|
| `seq` | The sequence number. |
| `code` | The kind code. |
| `flags` | 1 if the kind is `needed`; 2 if `rel` holds `nofollow`; 4 if the source is `refresh`. |
| `target` | The discovery, as decided. |

A reference gives no discovery and no row. A place that does not normalise gives a discovery (so it is counted) and no row.

The rows of one document go to the store together, as `DocLinks`: the `links_key`, the rows, and `basis`, the position and kinds of the document's own row at the moment the engine decided the discoveries (`state-store.md`, section 5).

### Kind codes

Codes below 20 are `page`. Codes from 20 are `needed`. A code is never renumbered or reused.

| Code | Name | Kind | | Code | Name | Kind |
|---|---|---|---|---|---|---|
| 1 | anchor | page | | 24 | stylesheet | needed |
| 2 | frame | page | | 25 | icon | needed |
| 3 | form | page | | 26 | manifest | needed |
| 4 | refresh | page | | 27 | preload | needed |
| 5 | rel-page | page | | 28 | embed | needed |
| 6 | data-page | page | | 29 | svg-ref | needed |
| 20 | image | needed | | 30 | css-url | needed |
| 21 | image-candidate | needed | | 31 | css-import | needed |
| 22 | media | needed | | 32 | data-needed | needed |
| 23 | script | needed | | | | |

### `links_key`

```
EXTRACTOR_VERSION = 1
links_key = "1"                       when every setting below has its default
links_key = "1:" + first 12 hex characters of SHA-256 of the settings as JSON, keys sorted
```

- `EXTRACTOR_VERSION` is raised in the same change as any of these: a row of the tables in sections 4 and 5, the procedures of sections 3 to 6, the version of parse5 or css-tree, or `NORMALISE_VERSION` of `urls-and-rules.md`, section 2.
- The settings are those that change what the extractor reports for the same bytes. Phase 2 has none. Phase 9 adds `scan`, `scan_attributes`, `encoding` and `file_types.html`.
- When the stored key of a document differs, its links are read again from the raw store and written with `recordLinks`. Nothing is fetched.

## 7. What each link becomes

### The outcome

For a link, the localizer takes the row with the same `seq` from `linksOf`. `final` is the row at the end of redirects and aliases, which is `resolve` of `urls-and-rules.md`. Take the first row of this table that applies.

| # | Case | New value |
|---|---|---|
| 1 | The text was rejected by `normalise` as `bad-scheme`, `bad-url` or `credentials` | Left as written. |
| 2 | Rejected as `too-long` | Left as written if it was written absolute (below). Otherwise `new URL(text, base).href`, so it still leads to the live site. |
| 3 | The normalised URL is the document's own URL | The document's own file name, plus the fragment. No row is needed. |
| 4 | `final` is held and is a twin (below) | The relative path to the winner's file, plus the fragment. |
| 5 | `final` is held | The relative path to `final.path`, plus the fragment. |
| 6 | Anything else: no row, a loop or more than 10 redirects, a target that is queued, failed, blocked, skipped, or kept out by `robots.txt` | An absolute URL to the live site (below). |

A reference skips cases 3 to 5: it is left as written or becomes absolute, whatever the state of its target.

- **Redirects.** A link to `/docs` that redirects to `/docs/` points at the file of `/docs/`. The fragment is the link's own. If the chain ends at a URL that was not saved, the link names the URL **as the page wrote it**, not the end of the chain, so the live site redirects as it always did.
- **Held** is `Target.held`: a file is at the path, or will be when this pass ends. A page that this pass has not reached yet counts.
- **Saved under another URL.** E1 found 46 such links on site A and 16 on site B. Slurpo joins two URLs only on evidence: a redirect the server sent, an `http` and `https` pair that both answered (an alias row), or twins. It never guesses that `/list` and `/list/` are one page. In a full crawl the missing URL is fetched and becomes a redirect; in E1 it was outside the sample.

### Twins

`naming.md` section 8 owns the definition, and the localizer decides them in every pass. The store hands over a `Rival` for the target of each link (`Target.rival` from `linksOf`) and for the document that is about to be written (`Doc.rival` from `documents`). In those terms, a URL is a twin of its rival when all of these hold:

- `rival` is not null, and the rival holds a copy (`rival.hash` is not null);
- both are pages, with the same media type;
- the two hashes are equal;
- the two URLs, without their scheme, are equal up to and including the last `/` of the path.

A link to a twin points at `rival.path`. The twin itself gets no file (section 10): a document whose own `Doc.rival` passes the same test is not written, whether or not any page links to it.

### The absolute form

"Written absolute" means the trimmed text starts with `http://` or `https://` in any case.

| The text | New value |
|---|---|
| Written absolute | **No edit.** The bytes stay as the page had them. |
| Anything else (`/a`, `../a`, `?x=1`, `//cdn.example.net/a.js`, `https:a.html`) | The normalised URL plus the fragment. |

So a protocol-relative link gets the scheme of the base. Without it, `//cdn.example.net/a.js` opened from the file system would mean `file://cdn.example.net/a.js`.

### The relative path

Both paths are mirror paths as `naming.md` assigns them: relative to the output folder, with `/`, at least a host folder and a file name.

```
relative(from, to):
  f = from split at "/", without its last part        # the folder of the document
  t = to split at "/"
  i = 0
  while i < length(f) and i < length(t) - 1 and f[i] == t[i]: i += 1
  parts = ".." repeated (length(f) - i) times, then encode(t[i]), encode(t[i+1]), …
  return parts joined with "/"

encode(name):
  the UTF-8 bytes of name; each byte that is not one of A-Z a-z 0-9 - . _ ~ @ =
  becomes "%" and two upper-case hex digits
```

| From | To | Result |
|---|---|---|
| `example.com/a/b/index.html` | `example.com/a/b/index.html` | `index.html` |
| `example.com/a/b/index.html` | `example.com/a/c.html` | `../c.html` |
| `example.com/a/index.html` | `example.com/a/b/c.png` | `b/c.png` |
| `example.com/index.html` | `cdn.example.net/x/100%.css` | `../cdn.example.net/x/100%25.css` |
| `example.com/docs/p.html` | `example.com/truyện/style@ver=6.4.css` | `../truy%E1%BB%87n/style@ver=6.4.css` |
| `a.example/x.html` | `_slurpo/ocr/a.example/img/a.png.txt` | `../_slurpo/ocr/a.example/img/a.png.txt` |

- **The file name is always written**, also `index.html`. A browser that opens a folder from the file system shows a listing, not the page.
- **No query.** The query of the URL is already part of the file name (`naming.md`, step 9).
- **The fragment** is added as it stands.
- Folder names are compared exactly. `naming.md` folds them, so equal folders are spelled alike.
- The result is never empty, never starts with `/`, and holds only printable ASCII. No name contains `:`, so the first part is never mistaken for a scheme.
- `@` and `=` stay readable because every URL with a query has them in its file name. Commas, quotes, parentheses and spaces are encoded, which keeps the value safe inside `srcset`, CSS and both kinds of HTML quote.

## 8. Other edits for offline use

| Edit | Where | Why |
|---|---|---|
| Remove `integrity` | Every HTML and SVG element that has it | A rewritten stylesheet no longer matches its hash, and from the file system the check fails for every file. |
| Remove `crossorigin` | Every HTML and SVG element that has it | From the file system a file has no origin, so a request in this mode fails. This also affects `img`, `audio` and `video`, not only `link` and `script`. |
| Remove `href` | Every `base` element | All links are now relative to the file itself. Removing only the first would bring the second into force. `target` and other attributes stay. |
| Remove `http-equiv` | `meta` whose `http-equiv` is `content-security-policy` in any case | A policy that names the live hosts blocks the local files. Without `http-equiv` the element does nothing. |
| Rewrite the refresh URL | `meta` refresh | It is a link (section 4). |
| Rewrite each candidate | `srcset`, `data-srcset`, `imagesrcset` | Each is a link. |
| Correct the declared character set | See below | From the file system there is no HTTP header to say it. |

**Removing an attribute** deletes its span. If the byte before the span is ASCII white space, that one byte goes too.

**The declared character set.** `W` is the character set of the working bytes: the stored one, or `utf-8` after the conversion of section 3.

| The working bytes | HTML | CSS |
|---|---|---|
| Start with a byte order mark | Nothing. | Nothing. |
| Declare a character set (step 3 of section 3 finds one) that names `W` | Nothing. | Nothing. |
| Declare another one | Replace the value: `charset` becomes `W`; or `content` becomes `text/html; charset=W`. | Replace the label inside `@charset "…"`. |
| Declare none, and `W` is `windows-1252` | Nothing. `W` may be only the last resort, and a browser's own guess is no worse. | Nothing. |
| Declare none, and `W` is anything else | Insert `<meta charset="W" data-slurpo="charset">`. | If any byte is `0x80` or above, insert `@charset "W";` at the very start. |

The `meta` element is inserted right after the start tag of `head` if the source has one. Otherwise it goes right before the first element or text node, by source offset, that lies inside the `html` element. If there is none, it goes at the end. In each case it becomes the first child of `head` (checked on 16 document shapes).

**Left alone in phase 2:**

- Scripts stay as sent, in the page and as files. Saved third-party scripts will try to call home (E1, finding 1). `render.scripts: remove` belongs to phase 4, and a preset for advertising hosts to phase 9.
- `ping`, `nonce`, `referrerpolicy`, `loading` and service worker registrations.
- Everything in the "Not read" table of section 4.

## 9. Writing the new bytes: splicing

E1 rewrote 108 real pages this way with 12,619 edits and no damaged page. The procedure below is stricter than the spike's in the ways listed under "Differences from the E1 spike".

### The plan

For one HTML document:

1. Parse the working bytes as in section 4. Keep the tree.
2. Find every place and work out its outcome (section 7). Collect the edits of section 8.
3. **Attribute values are always replaced whole.** For each attribute with at least one place whose outcome is a new value, build the new text of the value: the old text (section 4), with the characters of each such place replaced. If the new text equals the old, there is no edit. Otherwise the edit replaces the bytes of the value (what lies between the quotes, or the unquoted run) with the escaped new text (below).
4. For each text child of a `style` element, each place with a new value is one edit on its own span.
5. **Apply every change to the tree as well:** set the attribute's value to the new text, delete a removed attribute from the element's list, set the text of a `style` text node to its text after the edits (with `CR LF` and `CR` as `LF`, and NUL as U+FFFD, as the parser would read it), and add the inserted `meta` element as the first child of `head`. The tree is now the **expected tree**.

For a stylesheet there is no tree. The plan is the edits, and for each place the value it should have afterwards.

### Escaping, by context

Every new URL (section 7) consists of characters from `!` to `~` and never contains `<`, `>`, `"`, a space or a backtick. The code asserts this before use.

**Inside a `srcset` list:** if the new URL ends in commas, each is written `%2C`. A comma at the end would end the candidate.

**Inside CSS**, a place is replaced by a CSS string in quote `q`: the quote, the URL with `\` written `\\` and `q` written `\q`, the quote. A bare `url(a.png)` becomes `url(` string `)`. A string place becomes the string.

| The CSS is in | `q` |
|---|---|
| A stylesheet or a `style` element | `"` |
| A `style` attribute quoted with `"`, or unquoted | `'` |
| A `style` attribute quoted with `'` | `"` |

**An attribute value** is written from its new text like this, in order:

1. `&` becomes `&amp;`.
2. In a value quoted with `'`, `'` becomes `&#39;`. In any other value, `"` becomes `&quot;`.
3. A carriage return becomes `&#13;`.
4. Every character above U+007F becomes `&#x…;` with its code point in upper-case hex.
5. An unquoted value gets a `"` before and after.

Step 4 is what makes the output independent of the character set: on a `windows-1258` page a `style` attribute with a Vietnamese font name comes out as `font-family:'T&#xEA;n'`. Most characters from U+0080 to U+009F cannot be written this way, because a browser reads `&#x80;` as `€`. A value that holds one fails the check below and the page takes the fallback.

**Inside a `style` element** nothing is escaped for HTML. The text is raw, and a new URL cannot contain `</style`.

**Every byte the localizer adds is ASCII**, in every context. Later phases that insert text (section 11) follow the same rule with numeric character references.

### Applying the edits

1. Sort the edits by start offset.
2. If an edit starts before the one before it ended, they **overlap**. The page takes the fallback.
3. Write the working bytes up to the first edit, then its new bytes, then the working bytes from its end to the next edit, and so on. New bytes are encoded as Latin-1, which for ASCII is the bytes themselves.

A plan with no edits gives the working bytes back, byte for byte.

### The check

Every document with at least one edit is checked before it is written. This is the invariant that the tests also check.

**HTML.** Parse the output exactly as in section 4. Walk it and the expected tree together. They must have:

- the same nodes in the same order, including `template` contents: the same node types, namespaces and element names;
- on every element, the same attributes in the same order with the same values;
- the same text in every text node, the same comments and the same doctype.

In words: **the output parses to the original tree, with the planned changes and nothing else.** Element structure and text are unchanged, with the stated exceptions below. Values that were not edited are compared in their Latin-1 reading, which is the same on both sides. Edited values are real text on both sides, because every character above U+007F was written as a reference.

**The stated exceptions to "structure unchanged".** The invariant that the check and the tests enforce is: the output has the same elements, in the same order and nesting, with the same attributes and the same text as the input, except for exactly these planned changes. Each is in the expected tree, so the check covers it too. Anything else is a failure.

| # | Exception | What differs from the input | Where it comes from |
|---|---|---|---|
| 1 | The inserted character-set declaration | One added element, `<meta charset="W" data-slurpo="charset">`, as the first child of `head`. At most one per document. No other element is ever added in phase 2. | Section 8 |
| 2 | The disarmed Content-Security-Policy | The `http-equiv` attribute is gone from each `meta` element that had `content-security-policy` there. The element and its other attributes stay. | Section 8 |
| 3 | Other removed attributes | `integrity` and `crossorigin` on any element, and `href` on every `base` element. | Section 8 |
| 4 | Edited values | The value of an attribute that holds a place with a new value, the value of a corrected `charset` or `content` attribute, and the text of a `style` element with an edit. | Sections 7 and 8 |
| 5 | Converted pages | A page in UTF-16 or ISO-2022-JP is compared after decoding: the tree of its UTF-8 working bytes is the "input" here. | Section 3 |
| 6 | The fallback | A page that took the fallback is in parse5's formatting and in UTF-8, with its character-set declarations replaced by one inserted `meta`. Its tree must still equal the expected tree, apart from those declarations. | Below |

No element is removed, moved or renamed in phase 2, and no text outside a `style` element changes.

**CSS** (a stylesheet, and every `style` element text that got an edit). Run the finder on the new text. It must report the same number of places, and each must have the planned value, or its old value if it was not edited.

On the development Mac, parse5 with source locations read the 165 pages of the E1 cache at about 30 MB per second, and a whole plan, splice and check took about 8 ms per page. For 40,000 pages that is a few minutes.

### The fallback: parse and serialise

A page takes the fallback when:

| Condition | Code |
|---|---|
| A value is unlocatable (section 4) | `unlocatable` |
| Two edits overlap | `overlap` |
| The check fails | `check-failed` |
| Phase 9: `tidy: true` | `tidy` |

The fallback:

1. Decode the working bytes with the document's character set, after a byte order mark, and parse that text as in section 4.
2. Find the places in this tree. Values are taken from the tree, which now holds real text. Offsets are string offsets, and they order the places as before.
3. The number of places and the kind code of each must equal those of the first reading. If not, go to the last resort.
4. Apply the plan to the tree (step 5 above). Because copies share their attributes, they change too.
5. Delete every `meta` element that declares a character set, and insert `<meta charset="utf-8" data-slurpo="charset">` as the first child of `head`.
6. Write `serialize(document)` as UTF-8.

The result is a page in parse5's own formatting, in UTF-8. It is recorded as a notice `localize-serialised` with the code above, and counted in the summary. E1 met no such page in 108, and the prototype met none in 30,000 random broken documents (section 14). The golden trees should contain exactly one, forced by a C1 character in a `style` attribute.

**The last resort.** If the fallback cannot be used, or the check of a stylesheet fails, the working bytes are written unchanged and a warning `localize-failed` names the document. Its file exists, so links to it resolve, but its own relative links are not rewritten.

## 10. The localize pass

### Inputs and outputs

| Reads | From |
|---|---|
| The documents that hold a copy: URL, hash, media type, character set, path, and the document's own rival | `documents`, which returns `Doc` rows |
| The stored bytes | `readRaw` |
| For each link row: `seq`, kind code, the row at the end of redirects, whether it is held, its path, its rival | `linksOf` |
| The site's `output` folder and, in later phases, the settings of section 11 | The resolved project file |

| Writes | Through |
|---|---|
| The file of each document that should have one | `writeLocalized(doc, bytes)` |
| The removal of a twin's file | `removeLocalized(doc)` |
| Link rows of documents whose `links_key` is out of date | `recordLinks` |
| `meta` key `localize.key` | `setMeta` |

The localizer never opens a file in the mirror itself. `state-store.md` owns the temporary file, the rename, the comparison with what is already there, and the case-rename problem on APFS that `naming.md` section 9 describes.

### Steps

1. `runMoves`, so that every path read below is where its file is.
2. For each document from `documentsToExtract(links_key)`: read it, extract, let `urls-and-rules.md` decide the discoveries, `recordLinks`. New URLs found this way wait for the next crawl.
3. For each document from `documents`, in `id` order:
   1. If the document is a twin (the test of section 7, applied to the document's row and its `Doc.rival`): `removeLocalized`, and go to the next.
   2. Read the stored bytes, make the working bytes, extract the places.
   3. Match each link place to the row with its `seq`. A place without a row is "not saved". **A row whose kind code differs from the place's is an internal error**: the store and the extractor are out of step, which `links_key` exists to prevent. The pass stops.
   4. Make the plan, splice, check, fall back if needed.
   5. `writeLocalized`. It returns `unchanged` when the file is already there with these bytes, and then nothing is touched, the modification time included.
4. Store `localize.key`.

Documents are handled one at a time. Nothing is held for the whole site.

### When it runs

| Command | The pass |
|---|---|
| `slurpo localize <site>` | Runs alone, as a run of its own. It fetches nothing and fixes no path. |
| `slurpo mirror <site>` | Runs after the crawl when the crawl finished (the queue ran empty, or `max_files` was reached), and also when it stopped short because an anchor host was closed or, from phase 3, an error limit ended it. Only a finished crawl fixes paths (`state-store.md`, section 10); the pass runs in both cases. |
| `slurpo mirror`, stopped by a signal, by a failed login on a start URL, by an internal error, or because no start URL could be read | Does not run. The summary says that pages are not rewritten yet and names `slurpo localize <site>`. Phase 3's `stop-adding` runs it. |
| `slurpo get <url>…` | As `slurpo mirror`. |

### Why it can always be run again

- **It reads only stored facts and stored bytes.** The same store gives the same files. Run twice in a row, the second pass writes nothing.
- **After an interrupted crawl** some targets are not saved yet. Their links are absolute. When a later crawl saves them, the next pass computes other bytes for the pages that link to them, and `writeLocalized` replaces those files.
- **While paths are provisional** a URL can still move from its plain path to its marked one. The store moves the file. The next pass computes other bytes for every page that links to it, and for the page itself if it moved, because relative links depend on both ends.
- **After a kill during the pass** each file is either the old one or the new one. The store records a file after it is in place, so the next pass writes again whatever was not recorded.
- **Twins are decided afresh in every pass.** If two pages stop being identical, the twin's file appears at the path it always had.

### Deciding that a page needs rewriting

Phase 2 computes the output of every document in every pass and lets `writeLocalized` compare. That is simple and always right, and it already leaves unchanged files untouched. It costs a parse of every document.

Phase 3 skips the parse. The output of a document depends on exactly these inputs, and on nothing else:

| Input | Changes when |
|---|---|
| The hash of its stored bytes, and its character set | The page was fetched again and differs. |
| Its own path | A collision moved it. |
| For each link row, in `seq` order: whether `final` is held, and the path the link would get (`final.path`, or `rival.path` for a twin) | A target was saved, pruned, moved, became a redirect, or became or stopped being a twin. |
| Whether the document itself is a twin | As above. |
| `localize.key`: `LOCALIZER_VERSION` (1 at first) and the settings that change the output | The program or the project file changed. Phase 2 has no such setting. Phases 4, 7 and 9 add theirs (section 11). |

Phase 3 stores a fingerprint of these per document (`urls.localize_key` in `state-store.md`, section 16) and skips a document whose fingerprint is unchanged. The index `links_to` finds the pages a changed target touches.

## 11. Where later phases attach

Nothing here is built in phase 2. It says where each later feature meets this design, so that phase 2 code leaves the room.

| Phase | Feature | Where |
|---|---|---|
| 3 | Incremental localizing | The fingerprint of section 10. |
| 4 | Browser-rendered pages | The stored bytes of a rendered page are the page after scripts ran, as UTF-8 with a `<meta charset>`. The same extractor and the same pass read them. URLs the browser requested are discoveries without a place and without a sequence number. |
| 4 | `render.scripts: remove` | One more kind of edit: delete the span of each `script` element, and delete it from the expected tree. Joins `localize.key`. |
| 7 | `attach` | Below. |
| 9 | `scan_attributes`, `scan: [comments]` | More rows in the table. A comment's text is parsed as a fragment, and its places are shifted by the comment's offset. Both join `links_key`. |
| 9 | `encoding` | Step 0 of section 3. Joins `links_key`. |
| 9 | `tidy: true` | Forces the fallback of section 9 for every page. Joins `localize.key`. |
| 9 | `transforms` | `substitute-early` changes the working bytes before they are parsed, and joins `links_key`. `substitute-late` changes the output before `writeLocalized`. |
| 9 | `modify: none`, `delete-after-analysis` | The pass copies the stored bytes unchanged, or writes no file. |
| 9 | `naming.replace` | Changes paths only. Section 7 works on whatever path a URL has. |

**For `attach` (phase 7).** `docs/spec/attach.md` designs the kinds and the markup. The localizer offers it these, as more entries in a plan:

- **Insert HTML at a point.** Every element with a start tag in the source has four points: before its start tag, after its start tag, before its end tag (or at the end of the element when it has none), and after its end. "After an image" is the point after the `img` element, or after its `picture` parent. "Top of the article" is the point after the start tag of the element that `attach.md` picks. For an implied `body` or `head`, the point is before the first node inside it that has a source offset.
- **Set, add or remove an attribute**, for `alt-text`.
- **Replace an element**, for `text-replaces-image`.
- Inserted bytes are ASCII. Text is escaped with `&amp;`, `&lt;`, `&gt;` and numeric references for everything above U+007F, so OCR text is safe on a page in any character set.
- Every inserted element carries `data-slurpo`, as the `meta` element of section 8 does.
- Each such entry also changes the expected tree, so the check of section 9 covers it. Two inserts at one point keep the order in which they were planned.
- An image is matched to its results through its link row: kind codes 20 and 21 are a page's images, and the row gives the URL's id.
- A link to an attached file is `relative(page path, "_slurpo/<tool>/…")`, the same function as for every other link.
- The pass always starts from the stored bytes. So taking the `attach` rules away gives back exactly the page from before, as phase 7's acceptance check requires.
- The attach rules and the hashes of the results used join the fingerprint of section 10.

## 12. What `slurpo serve` must do

The copy must behave the same from `slurpo serve` and from the file system. These four rules are what that takes. `engine.md`, section 4, has the rest of the command: its options, the port, the methods it answers, and what it never serves.

- Send `Content-Type` from the file's extension, using the table of `naming.md` section 4, and **without a `charset` parameter** for HTML and CSS. The file itself then decides, as it does from the file system.
- Percent-decode the request path as UTF-8. Treat `+` as a plus sign.
- Serve only files below the site's output folder. A path that leaves it is a 404. A folder URL that ends in `/` gets that folder's `index.html` if there is one. No redirects and no folder listings. Links never rely on a folder URL, because section 7 always writes `index.html`.
- Listen on a loopback address by default.

## 13. Tests and fixtures

### Unit and property tests

1. **Every row** of the tables in sections 4, 5, 7 and 8, the `srcset` and refresh steps, and the escaping rules.
2. **Nothing to do, nothing changed.** For random bytes, and for every fixture page with no target saved and every link written absolute, the output equals the input byte for byte.
3. **The check holds** for random documents built from troublesome parts: all three kinds of quote, `&`, character references with and without `;`, `CR LF`, NUL, unclosed tags, misnested `<a>`, `<table>` with stray content, `<plaintext>`, `<template>`, `<svg>`, `style` and `script` text, non-ASCII bytes. Either the check passes or the page takes the fallback. Nothing throws.
4. **Escaping round trip.** For random printable ASCII URLs, the value written into each context and parsed again by parse5 or the finder is the URL.
5. **Relative paths.** For random pairs of valid mirror paths, resolving `relative(from, to)` against `file:///m/<from>` and decoding it gives `file:///m/<to>`.
6. **Run twice.** A second pass over an unchanged store calls `writeLocalized` with the same bytes and gets `unchanged` every time.
7. **Sequence numbers are stable.** Extracting the same bytes twice gives the same places, and the fallback's reading gives the same number of places with the same codes.
8. **Copies share attributes.** For `<p><a href="x">one<p>two</a>`, both `a` elements have the same attribute list object.
9. **Values.** For random ASCII attribute values, the text of section 4 equals parse5's value.
10. **The same structure in every character set.** For random documents in `shift_jis`, `big5`, `gbk`, `gb18030`, `euc-kr` and `euc-jp`, the Latin-1 reading and the decoded reading give the same elements and attribute names.
11. **Structure unchanged, with the stated exceptions.** For every fixture page of the scenarios below and for the random documents of test 3: list the elements of the input and of the output with their attributes and text. The lists are equal after these, and only these, are taken out of the comparison: the one `meta` element that carries `data-slurpo="charset"`; the attributes `integrity`, `crossorigin`, `href` of `base` and `http-equiv` of a Content-Security-Policy `meta`; and the values and `style` texts that the plan edited. A test fails if the output holds a second inserted element, an inserted element without `data-slurpo`, or a missing attribute that is not on this list. This is the table "The stated exceptions" of section 9 as a test, and it runs on the golden trees as well.

### The link check of phase 2

The acceptance check "every local link resolves and no link to a saved URL still points at the test website" uses this document's tables. It reads every HTML and CSS file of the produced mirror with the same extractor. For every **link** (not reference) place:

- a relative value must name a file that exists in the mirror, after percent-decoding and dropping the fragment;
- an absolute value must not be a URL whose row is held, nor one that resolves to a held row.

### What the scenarios must contain

Each line is one fixture or one detail of a fixture. "Unchanged" means the bytes of that place in the output equal those in the input.

**`assets`**

- `img` with `src` and a `srcset` with width and density descriptors, a line break inside the list, a URL with commas in the middle (`/w_300,h_200/a.jpg`), and a trailing comma.
- `picture` with `source srcset`; `video` with `poster`, `src`, `source` and `track`; `audio`; `object data`; `embed src`; `input type="image"`; `body background` and `td background`.
- `data-src`, `data-srcset`, `data-image`; a `data-lazy-src` with an absolute image URL on the asset host (fetched); a `data-href` with an absolute page URL out of scope (not fetched); a `data-options` holding JSON with a URL in it (unchanged).
- `link` elements: `stylesheet`, `alternate stylesheet`, `icon`, `apple-touch-icon`, `manifest`, `preload` with `imagesrcset`, `modulepreload`, `next`; and `canonical`, a feed and `shortlink` (not requested, absolute in the output); `dns-prefetch` (unchanged).
- `integrity` and `crossorigin` on `link` and `script`, and `crossorigin` on `img` (all gone in the output).
- A `style` attribute in each kind of quote and unquoted, one with `url(&quot;…&quot;)`, one with `image-set()`.
- A `<style>` element with `@import "a.css"`, `@import url(b.css) screen`, `url()` bare, quoted and with an escape (`\61`), `@font-face` with a font, a `url()` in a custom property, an Internet Explorer hack before a `url()`, `@namespace url(…)` (unchanged, not requested), a `url()` inside a comment and inside a `content` string (unchanged, not requested), `url(data:…)` and `url(#f)` (unchanged).
- A stylesheet in one folder that imports one in another folder, which names an image relative to itself. A stylesheet on the asset host. A stylesheet URL with a query.
- Inline SVG: `image` with `href`, `image` with `xlink:href`, `use` with an external file and a fragment, `use` with a fragment only (unchanged), `a` with `xlink:href`.
- `iframe` to a page in scope (fetched) and to one out of scope (not requested, absolute), and `srcdoc` (unchanged).
- A GET form (action fetched) and a POST form (action not requested, absolute); a `formaction`.
- A meta refresh in the forms `0; url=next.html` and `5;URL='x.html'`, and a `meta` Content-Security-Policy.
- `<noscript><img></noscript>` (not requested, unchanged), a `template` with an image (fetched), a script whose text holds a URL (unchanged), a comment with a link (not requested).
- Links with `javascript:`, `mailto:`, `tel:`, `data:` and `blob:`, a link `#top`, an empty `href`, an `href` without a value (all unchanged).
- A protocol-relative link to a host that is not saved (gets a scheme). A relative link to an image that answers 404 (absolute).
- **A page with `<base href="/other/dir/">`**: relative links, a link `#frag`, a second `base` element, and a `base` with only `target`.
- **A page of malformed markup**: unclosed tags, `<p><a href>one<p>two</a>`, duplicate attributes, attributes without quotes, `<a href=foo/>`, attributes with no space between them, a second `<body background>` (unchanged), upper-case names, `&amp;` and `&eacute;` in `href`, a line break inside a value, a stray `</p>`, content between table rows, `<image>`, and a tag that the end of the file cuts short.
- Two links that differ only in their fragment.
- One page with a C1 character in a `style` attribute that has a `url()`, to force the fallback.

**`names`**

- Links to files whose names hold `%`, `#`, `&`, a space, `[`, `'`, `+`, `,` and a query (`@`), from HTML, from `srcset` and from CSS.
- Vietnamese names in NFC and NFD.
- A name long enough to be hashed, and two names that differ only by case, both linked from one page (the links must lead to different files).
- `/` and `/index.html` with identical bytes, both linked: one file, every link to it. The same for `/a` and `/a.html`. And a pair that collides but differs: two files.
- A page three folders deep that links to the top folder and to another host's folder.
- A page that links to itself, with and without a fragment.

**`encoding`**

- `windows-1258` named only in the HTTP header (a `meta` is inserted), with a non-ASCII `href` and a `style` attribute holding a Vietnamese font name and a `url()`.
- `windows-1252` named in a `meta`. A page whose header and `meta` disagree (the header wins and the `meta` is corrected).
- No declaration, valid UTF-8. No declaration, not UTF-8.
- UTF-8 with a byte order mark and its stylesheet link in `<head>`.
- UTF-16LE with a byte order mark (the file in the mirror is UTF-8).
- Shift_JIS with a `<style>` element in which a `5C` second byte comes before a `url()`, and a link with a Japanese path.
- A UTF-8 page with `href="caf&eacute;.html"` beside `href="café.html"` (one target).
- A stylesheet with `@charset "windows-1252"` and a non-ASCII `url()`. A UTF-8 stylesheet with non-ASCII content whose character set is named only in the header (`@charset` is inserted).
- A stylesheet sent as `text/plain` (a direct file, linked but not read). A page sent as `text/plain` (not read). A page without `Content-Type`. Binary bytes sent as `text/html` (nothing throws).
- For every fixture here, a helper asserts that the output equals the input outside the listed edits. The inserted `meta` and a corrected declaration are listed edits; the UTF-16 page is compared after decoding.

**`redirects`**

- A link to a URL that redirects to a saved page: relative to the final file, with the link's own fragment.
- A chain of three. `/docs` and `/docs/` both linked.
- A link that redirects out of scope: absolute, naming the URL as written.
- A loop: absolute.
- An image that redirects to the asset host: relative to the file there.
- A link to the `http` URL of a page saved as `https`, with a redirect between them.
- A chain of meta refreshes, and a page that refreshes to itself.

## 14. What was checked by script

All on the development Mac with Node 24.24, parse5 8.1.1 and css-tree 3.2.1 from `experiments/e1/node_modules`, in a scratch folder. No request was made to any site: the real pages came from the E1 cache on disk.

| Check | Result |
|---|---|
| The whole procedure of sections 4 to 9 as a prototype, on the 165 HTML answers of the E1 cache, twice each with a made-up resolver that calls half of all targets saved and gives them names with spaces, `%`, `#`, `&`, `[`, `'`, `,` and a Vietnamese letter | 44,396 places, 21,571 edits, 0 unlocatable, 0 overlapping, 0 failures of the check of section 9 |
| The same prototype on 30,000 random broken documents | 6,847 edits, 0 unlocatable, 0 overlapping, 0 failures of the check, 0 exceptions |
| The finder against css-tree's parser, on 36 stylesheets, 759 `style` elements and 5 `style` attributes from the cache | The same 441 URLs. The finder took a quarter of the time |
| Source locations on odd markup | A duplicate attribute keeps the first. An attribute merged from a second `<body>` or `<html>` has no span. A tag cut by the end of the file gives no element. `<a href=foo/>` has the value `foo/` |
| Copies made by the parser | They have no location or the first one's, and share the attribute list object |
| A UTF-8 byte order mark read as Latin-1 | The three bytes land in `<body>` and pull the `<head>` elements after them. Hence the rule of section 3 |
| `caf&eacute;.html` on a UTF-8 page, decoded as the spike did | Gave `caf�.html`. Bytes first, references second gives `café.html` |
| Decoding an attribute value through parse5 against parsing it in place, 20,000 random ASCII values | No difference |
| Shift_JIS `font-family:"ソ"` before two `url()` | Without masking the finder finds none. With masking it finds both |
| Latin-1 reading against decoded reading for six multi-byte sets, 4,000 random documents each | The same elements and attribute names every time |
| The place of the inserted `meta`, on 16 document shapes | First child of `head` every time, nothing else moved |
| `TextDecoder` labels in Node 24 | Every label of the Encoding Standard tried is known, except those of the "replacement" set (`iso-2022-kr`, `hz-gb-2312`), which then count as unknown |
| `link` elements and forms in the E1 cache | Sites A, B and D: 9 to 11 reference `link` elements per page (`canonical`, `alternate`, `https://api.w.org/`, `EditURI`, `shortlink`). Site A: 136 of 215 forms are POST. Site D: 54 of 100 |
| Speed | parse5 with locations: about 30 MB per second. Plan, splice and check: about 8 ms for a page of 107 KB |

Not checked: the fallback of section 9 was not built in the prototype, and `slurpo serve` and the store calls of section 10 do not exist yet.

## Differences from the E1 spike

The spike is evidence that splicing works. It is not the design. An implementer who reads `experiments/e1/extract.mjs` should know where this document differs.

| Spike | Here | Why |
|---|---|---|
| Takes the parser's value and turns Latin-1 back into the page's character set | Bytes first, references second (section 4) | The spike breaks `caf&eacute;.html`. |
| Writes new values as UTF-8 | Every added byte is ASCII | On a page that is not UTF-8 the spike writes bytes the page cannot hold. |
| Rewrites a `style` attribute from the Latin-1 value | Replaces the value from real text, with numeric references | The same two faults. |
| CSS through css-tree's parser, with recoverable errors | The tokeniser | No errors to count, and URLs in declarations the parser gives up on are found. |
| Drops overlapping edits and carries on | Overlap sends the page to the fallback | A dropped edit is a broken link. |
| Compares element names, attribute names and text lengths | Compares the whole tree, values included | The spike's check cannot see a value that came out wrong. |
| Parses a byte order mark as text | Skips it | Section 14. |
| Counts a parser copy as a second link | A copy adds no place | It is one tag in the bytes. |
| `data-lazy-src`, `data-original` and `data-bg` by name | The plan's three names, plus the rule for absolute URLs | The plan fixed the built-in names. The rule covers the others where they are absolute. |
| Treats every `link` that is not a file as a followed link | References | Section 4. |
| Removes `integrity` and `crossorigin` on `link` and `script` | On every element | `img crossorigin` fails from the file system too. |

## Departures from the plan

| Plan | Here | Why |
|---|---|---|
| Section 10, "Forms: `action` and input `src` only. Same." | The action is fetched only for a GET form. | Asking a POST endpoint with GET is wrong and mostly answers 405. On site A, 136 of 215 forms in the E1 cache are POST. |
| Section 10, "The listed tags. Same list." | The tags are the same. A `link` element is fetched only for the `rel` values a page needs to display, and for `next` and `prev`. | Feeds, `shortlink`, oEmbed and `EditURI` on every WordPress post would multiply the requests to site A several times over (section 4). |
| Section 3, "rewrites every link to a relative path if its target was saved and to an absolute URL if not." | True for links. A reference (`canonical`, a POST action, `formaction`) stays absolute even when its target is saved. A link that was written absolute and is not saved is left untouched, not normalised. | A canonical link names the live page by meaning. A POST cannot go to a static file. Leaving bytes alone is the point of splicing. |
| D4 and phase 2 task 2, "how bytes are preserved". | Pages in UTF-16 and ISO-2022-JP are converted to UTF-8 in the mirror. The raw store keeps the original. | They cannot be read as ASCII, so they cannot be spliced. |
| Section 10, "Removes `crossorigin` and `integrity`. Same." | Also removes `<base href>`, disarms a `meta` Content-Security-Policy, and writes the character set into a file that only the HTTP header described. | Each of them breaks the copy when opened from the file system. |
| Section 10, "`data-*` URLs. Same." | Same, with the kind chosen by the file extension. | SiteSucker has no kinds. Slurpo must decide whether `assets: anywhere` applies. |
| Phase 3, "Incremental localizing: only pages whose own content or link targets changed are rewritten." | Phase 2 already writes only files whose bytes changed. Phase 3 adds skipping the parse. | It falls out of `writeLocalized`, and phase 2's own tests need stable modification times. |

## Settled with the sibling specifications

Nothing is in dispute. These points were settled in the review of the four specifications.

| With | Point | Outcome |
|---|---|---|
| `urls-and-rules.md` | Its section 3 named "frames in frames" as a reason for the chain limit, which treated a frame as a needed file. Here `iframe` and `frame` are kind `page`. | Frames are pages. With `assets: anywhere`, the default, a needed frame would fetch every embedded video player, map, advertisement and comment widget, with their scripts, and then show a dead local copy where the live frame would have worked. The plan's list of needed files (image, stylesheet, font, script, media) does not name frames. As pages, frames in scope are still fetched, one link deeper. `urls-and-rules.md` now says so and keeps the chain limit for stylesheets. |
| `urls-and-rules.md` | It asks that the localizer "uses `resolve`". | `linksOf` in `state-store.md` follows the records, and the localizer uses its result. The rule is the same. |
| `urls-and-rules.md` | `links_key` includes the version of `normalise`. | It defines `NORMALISE_VERSION` for this. If normalising ever changes, stored link rows would name URLs under their old spelling. |
| `naming.md` | Paths, moves and twins. | Relative links are computed between assigned paths and percent-encoded; paths are read only after `runMoves`; a page whose target moved is written again; twins are applied as its section 8 defines them. |
| `state-store.md` | `Target.rival` was given for the targets of links only, and `documents` returned plain rows. The localizer also needs the rival **of the document it is about to write**. | `documents` now returns `Doc` rows that carry `rival`. Without it a twin that nobody links to would be written, and a twin that is linked would be written although every link goes to the winner. |
| `state-store.md` | "Position" meant the place number here and the three counters there, and `LinkInput.kind` held a kind code. | The number is the sequence number, `seq`. The field and the column are `code`. |
| `state-store.md` | `charset` in the `files` view for a page converted from UTF-16 or ISO-2022-JP. | It names what the server sent, while the file in the mirror is UTF-8. A tool that reads the file should trust the file. |
| `state-store.md` | The store keeps one `charset`. | That is enough, because section 3 detects once and never again. If a later phase wants to detect again, it needs the label of the HTTP header, which is not kept. |
| The plan's reviewer | The inserted `meta`, the disarmed Content-Security-Policy, the removed `<base href>` and the converted character sets change bytes that "structure unchanged" seemed to promise. | Accepted, on the condition that they are stated exceptions of that invariant. Section 9 lists them and test 11 of section 13 enforces the list. |

## Decisions made here

1. **One table for three users.** The extractor, the localizer and the tests' link check read the same rows (sections 4 and 5).
2. **Three kinds of place:** `page`, `needed`, and reference. A reference is never fetched and never points into the mirror.
3. **`link` elements are fetched for display and for `next` and `prev` only.**
4. **Frames are pages**, not needed files.
5. **A form's action is followed only for GET.**
6. **Other `data-*` attributes with an absolute URL** are needed files or pages by their extension.
7. **`<noscript>` is not read.** The copy is made for a browser that runs scripts.
8. **The character set is detected once**, in the order byte order mark, header, `meta`, last resort, and stored.
9. **Bytes first, references second**, for attribute values and CSS escapes.
10. **CSS is read with the tokeniser**, masked for five multi-byte sets.
11. **UTF-16 and ISO-2022-JP are converted to UTF-8** in the mirror. Everything else keeps its bytes.
12. **A sequence number counts every place**, whatever its URL turns out to be.
13. **Attribute values are replaced whole and every added byte is ASCII.** Non-ASCII text in a rebuilt value becomes numeric references.
14. **Every edited document is checked against an expected tree** before it is written. A failure means parse and serialise for that page, never a guess.
15. **A link written absolute to a target that is not saved is not touched.**
16. **Links always name the file**, `index.html` included, and carry no query.
17. **Slurpo joins two URLs only on evidence:** a redirect, an alias row, or twins.
18. **`integrity`, `crossorigin`, `<base href>` and a `meta` Content-Security-Policy are removed or disarmed**, and a missing character-set declaration is written in.
19. **The pass computes everything and writes only what changed.** It does not run after a signal.
20. **`slurpo serve` sends no `charset`**, so the copy behaves as from the file system.

## What this specification assumes about the others

- **`urls-and-rules.md`: `normalise`.** `normalise(text, base)` takes real text and returns a normalised URL or one of four rejections. Its result is plain ASCII from `!` to `~` without `<`, `>`, `"` or a backtick. Its version, `NORMALISE_VERSION`, goes into `links_key` by way of `EXTRACTOR_VERSION`.
- **`urls-and-rules.md`: discoveries.** It takes one discovery per link place (text, base, kind, nofollow mark, source), decides it, and counts those that do not normalise. It reads the words of the robots `meta` contents it is given. It ignores a refresh to the page's own URL.
- **`urls-and-rules.md`: what a page is.** Its section 11 decides the media type of an answer, including the cases without a header. Section 2 here only names which of its results are documents.
- **`naming.md`: paths.** An assigned path is relative to the output folder, uses `/`, has at least two parts, and no part is empty, `.`, `..`, or contains `:`. Folder names are folded, so equal folders are spelled alike. The query of a URL is part of its file name.
- **`naming.md`: `_slurpo`.** No URL gets a path under `_slurpo`, so attached files there can be linked with the same function.
- **`naming.md`: twins.** Its section 8 is the whole definition. The collision record it stores is what `rival` is made from.
- **`state-store.md`: `linksOf` and `documents`.** `linksOf` returns the link rows of a document in `seq` order, follows redirects and aliases as `resolve` does, and sets `held` for a target that has a path and a copy. `documents` returns each document with its own rival.
- **`state-store.md`: `writeLocalized` and `removeLocalized`.** They do all file work in the mirror: the temporary file, the rename, leaving an identical file untouched, and removing a twin's old file. A file moved by `runMoves` is replaced by the next `writeLocalized` when its bytes differ.
- **`state-store.md`: `charset`.** `Answer.charset` holds the name section 3 detected, for documents only, and comes back on the rows of `documents`.
- **`state-store.md`: `recordLinks` and `documentsToExtract`.** They let the links of a saved document be written again when `links_key` changes, without a request.
- **`state-store.md`: the sink.** The engine may choose between `raw` and `mirror` after it has seen the first 512 bytes.
- **The commands (`engine.md`, section 4).** `slurpo mirror` runs the pass as section 10 says, and its summary counts `localize-serialised` and `localize-failed`. `slurpo serve` follows section 12.
- **The engine (`engine.md`, section 3).** It refuses a document above 32 MiB before the body is complete, detects the character set at step B6, and passes `basis` with the link rows.

## Open questions

None for the owner.
