// Checks src/core/urls/normalise.ts: the case table of
// docs/spec/urls-and-rules.md, section 2, read from the document itself;
// properties 2 and 3 of section 15; and the helpers the other modules build on.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { rejectedText } from "../../src/core/urls/decide.ts";
import { bareHost, bareHostOf, MAX_URL_LENGTH, NORMALISE_VERSION, normalise, originOf, readable, readLocation, splitUrl, tidy, trimUrl, URLS_VERSION } from "../../src/core/urls/normalise.ts";
import { repoRoot } from "../helpers.ts";
import { code, specSection, specTable, specText } from "./spec-tables.ts";

/** How many random texts each property is tried on. */
const TEXTS = 20_000;
const BASE = "https://example.com/docs/page.html?x=1";
const url = (text: string, base?: string): string => {
  const result = normalise(text, base);
  return "url" in result ? result.url : `!${result.error}`;
};

describe("normalise", () => {
  test("every row of the case table in the specification", () => {
    const rows = specTable("### Case table", ["#", "Input", "Output", "Why"]);
    assert.equal(rows.length, 74);
    for (const [index, row] of rows.entries()) {
      const number = Number(row["#"]);
      assert.equal(number, index + 1, "the rows are numbered in order");
      const input = specText(code(row.Input));
      const output = row.Output ?? "";
      const expected = output.startsWith("rejected: ") ? `!${code(output.slice("rejected: ".length))}` : specText(code(output));
      const base = number >= 16 && number <= 21 ? BASE : undefined;
      assert.equal(url(input, base), expected, `row ${number}: ${JSON.stringify(input.slice(0, 200))}`);
      if (!expected.startsWith("!")) assert.equal(url(expected), expected, `row ${number}, applied twice`);
    }
  });

  test("the base of rows 16 to 21 is the one the specification names", () => {
    assert.ok(specSection("### Case table").includes(`Rows 16 to 21 use the base \`${BASE}\`.`));
  });

  test("tidy and normalise are the code printed in the specification", () => {
    const file = readFileSync(path.join(repoRoot, "src/core/urls/normalise.ts"), "utf8").replace(/^ *\/\/.*\r?\n/gm, "");
    // The document may still print the first form of the trimming, a pattern that took quadratic time.
    // `trimUrl` replaces that one line. Once the document prints `trimUrl`, it is compared too.
    const firstForm = String.raw`text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, "")`;
    const printed = specSection("### The function").replace(firstForm, "trimUrl(text)");
    for (const name of printed.includes("function trimUrl(") ? ["tidy", "trimUrl", "normalise"] : ["tidy", "normalise"]) {
      const body = (text: string): string | undefined => new RegExp(`function ${name}\\([\\s\\S]*?\\n}`).exec(text)?.[0].replaceAll("\r", "");
      assert.ok(body(printed), `${name} is printed`);
      assert.equal(body(file), body(printed));
    }
  });

  test("a relative text without a base is refused, and the longest URL has 2,000 characters", () => {
    assert.equal(url("a.html"), "!bad-url");
    assert.equal(MAX_URL_LENGTH, 2000);
  });

  /** Texts made of the parts that give trouble, the same on every run. */
  function* troublesome(count: number): Generator<string> {
    const parts = ["%", "%2", "%41", "%2e", "%2F", "%C3%A9", "%e1%bb%87", "//", "..", "/./", "\\", "^", "?", "#", "&", "=", " ", "a", "B", "é", "e\u0301", "ệ", "\uD83D", "\uDC7B", "👻", "+", ":", "@", ";", "~", "\t"];
    let seed = 0x2f6e2b1;
    const next = (): number => {
      seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
      return seed / 2 ** 32;
    };
    for (let i = 0; i < count; i += 1) {
      let text = next() < 0.8 ? "https://example.com/" : "";
      const length = 1 + Math.floor(next() * 12);
      for (let j = 0; j < length; j += 1) text += parts[Math.floor(next() * parts.length)];
      yield text;
    }
  }

  test("applying it twice gives the same as applying it once", () => {
    let normalised = 0;
    for (const text of troublesome(TEXTS)) {
      const once = normalise(text, BASE);
      if (!("url" in once)) continue;
      normalised += 1;
      assert.deepEqual(normalise(once.url), once, JSON.stringify(text));
      assert.deepEqual(normalise(once.url, BASE), once, JSON.stringify(text));
    }
    assert.ok(normalised > TEXTS * 0.6, `${normalised} of ${TEXTS} texts normalised`);
  });

  test("a normalised URL holds only ! to ~, no #, and no % without two upper-case hex digits", () => {
    for (const text of troublesome(TEXTS)) {
      const result = normalise(text, BASE);
      if (!("url" in result)) continue;
      assert.match(result.url, /^https?:\/\/[!-~]+$/, JSON.stringify(text));
      assert.ok(!result.url.includes("#"), JSON.stringify(text));
      assert.ok(!/%(?![0-9A-F]{2})/.test(result.url), `${JSON.stringify(text)} gave ${result.url}`);
      assert.ok(result.url.length <= MAX_URL_LENGTH);
    }
  });

  test("very long runs of white space take linear time", () => {
    const run = " ".repeat(500_000);
    const from = performance.now();
    assert.equal(url(`https://example.com/a${run}b`), "!too-long");
    assert.equal(url(`${run}https://example.com/a`), "https://example.com/a");
    assert.equal(url(`https://example.com/a${run}`), "https://example.com/a");
    assert.equal(url(`https://example.com/a${"\n".repeat(500_000)}b`), "https://example.com/ab");
    assert.equal(rejectedText(`https://user:pw@example.com/${run}b`).length, 200);
    // A fraction of a second. The pattern that was here first needed more than a minute.
    assert.ok(performance.now() - from < 10_000);
  });

  test("trimUrl takes C0 controls and spaces from the ends, and tabs and line breaks from anywhere", () => {
    assert.equal(trimUrl("\0\x1F \t a\t b\r\n\0c \n\x01"), "a b\0c");
    assert.equal(trimUrl("\u00A0a\x7F"), "\u00A0a\x7F");
    assert.equal(trimUrl(" \n "), "");
    assert.equal(trimUrl(""), "");
  });

  test("tidy on its own", () => {
    assert.equal(tidy("/a b/%7e%2f%zz^"), "/a%20b/~%2F%25zz%5E");
    assert.equal(tidy(""), "");
    assert.equal(tidy("?q=ma trơi"), "?q=ma%20tr%C6%A1i");
  });

  test("both version numbers are 1", () => {
    assert.deepEqual([NORMALISE_VERSION, URLS_VERSION], [1, 1]);
  });
});

describe("bare host and origin", () => {
  test("a bare host is the host without one leading www., if a dot is left", () => {
    const rows: [string, string][] = [
      ["www.example.com", "example.com"],
      ["example.com", "example.com"],
      ["www.www.example.com", "www.example.com"],
      ["www.com", "www.com"],
      ["www.co.uk", "co.uk"],
      ["wwww.example.com", "wwww.example.com"],
      ["www2.example.com", "www2.example.com"],
      ["blog.www.example.com", "blog.www.example.com"],
      ["www.example.com.", "example.com."],
      ["www.localhost", "www.localhost"],
      ["localhost", "localhost"],
      ["127.0.0.1", "127.0.0.1"],
      ["[2001:db8::1]", "[2001:db8::1]"],
      ["www.", "www."],
      ["www", "www"],
      ["www.slurpo.test", "slurpo.test"],
      ["www.scope.slurpo.test", "scope.slurpo.test"],
    ];
    for (const [host, bare] of rows) assert.equal(bareHost(host), bare, host);
  });

  test("the bare host and the origin of a normalised URL", () => {
    const rows: [url: string, bare: string, origin: string][] = [
      ["https://www.example.com/", "example.com", "https://www.example.com"],
      ["https://www.example.com:8443/a?b=c", "example.com", "https://www.example.com:8443"],
      ["http://example.com:8080/", "example.com", "http://example.com:8080"],
      ["http://example.com/a:b@c/d?e=f:1", "example.com", "http://example.com"],
      ["http://example.com/?u=http://b.example:81/", "example.com", "http://example.com"],
      ["https://xn--bcher-kva.example/", "xn--bcher-kva.example", "https://xn--bcher-kva.example"],
      ["http://127.0.0.1:4700/_scenarios", "127.0.0.1", "http://127.0.0.1:4700"],
      ["http://[2001:db8::1]:8080/a", "[2001:db8::1]", "http://[2001:db8::1]:8080"],
      ["http://[::1]/", "[::1]", "http://[::1]"],
      ["https://www.com/", "www.com", "https://www.com"],
      ["https://example.com./a", "example.com.", "https://example.com."],
      ["http://www.scope.slurpo.test/", "scope.slurpo.test", "http://www.scope.slurpo.test"],
    ];
    for (const [input, bare, origin] of rows) {
      assert.equal(url(input), input, "the row is a normalised URL");
      assert.equal(bareHostOf(input), bare, input);
      assert.equal(originOf(input), origin, input);
    }
  });

  test("the origin is what the URL standard says, for anything normalise returns", () => {
    for (const text of ["HTTP://Example.COM:80/a", "https://example.com:443/", "https://bücher.example:444/ü", "http://0x7f.1:8080/"]) {
      const normalised = url(text);
      assert.equal(originOf(normalised), new URL(normalised).origin, text);
      assert.equal(bareHostOf(normalised), bareHost(new URL(normalised).hostname), text);
    }
  });

  test("a text that is not a normalised URL is refused, not guessed at", () => {
    for (const text of ["", "example.com/a", "ftp://example.com/", "//example.com/", "mailto:a@example.com"]) {
      assert.throws(() => bareHostOf(text), TypeError, text);
      assert.throws(() => originOf(text), TypeError, text);
    }
  });
});

describe("splitUrl", () => {
  test("the parts put together again are the URL", () => {
    for (const text of ["https://example.com/", "http://[::1]:8080/a:b?c=/d?e", "https://www.example.com:8443/a//b/?", "https://example.com/a??x"]) {
      const { scheme, host, port, path, query } = splitUrl(text);
      assert.equal(`${scheme}://${host}${port === "" ? "" : `:${port}`}${path}${query}`, text);
    }
    assert.deepEqual(splitUrl("http://[2001:db8::1]:8080/a/b?c=d?e"), { scheme: "http", host: "[2001:db8::1]", port: "8080", path: "/a/b", query: "?c=d?e" });
  });

  test("path and query are those of the URL standard", () => {
    for (const row of specTable("### Case table", ["#", "Input", "Output", "Why"])) {
      if (row.Output?.startsWith("rejected")) continue;
      const text = specText(code(row.Output));
      const { path, query } = splitUrl(text);
      // The standard drops a query that is only `?`, and a normalised URL never has one.
      assert.deepEqual([path, query], [new URL(text).pathname, new URL(text).search], text.slice(0, 200));
    }
  });
});

describe("readable", () => {
  const rows: [url: string, readable: string, why: string][] = [
    ["https://example.com/truy%E1%BB%87n-ma/", "https://example.com/truyện-ma/", "letters outside ASCII are decoded"],
    ["https://example.com/truye%CC%A3%CC%82n", "https://example.com/truyện", "and put into NFC"],
    ["https://example.com/my%20file%2Fx%25", "https://example.com/my%20file%2Fx%25", "ASCII escapes stay"],
    ["https://example.com/caf%E9", "https://example.com/caf%E9", "bytes that are not UTF-8 stay"],
    ["https://example.com/%E1%BB%87%E9/%E1%BB%87", "https://example.com/%E1%BB%87%E9/ệ", "a run is decoded whole or not at all"],
    ["https://example.com/%ED%A0%80", "https://example.com/%ED%A0%80", "a surrogate is not valid UTF-8"],
    ["https://example.com/t%C3%ACm?q=tr%C6%A1i%F0%9F%91%BB", "https://example.com/tìm?q=trơi👻", "in the query too, and outside the basic plane"],
    ["https://xn--bcher-kva.example/", "https://xn--bcher-kva.example/", "the host stays punycode"],
  ];
  for (const [input, expected, why] of rows) {
    test(why, () => {
      assert.equal(url(input), input, "the row is a normalised URL");
      assert.equal(readable(input), expected.normalize("NFC"));
    });
  }
});

describe("readLocation", () => {
  const asked = "https://example.com/docs/old?x=1";
  /** A header value as Node gives it: each byte of the text one character. */
  const latin1 = (text: string): string => Buffer.from(text, "utf8").toString("latin1");

  test("an ASCII value is normalised against the URL that was asked for", () => {
    assert.deepEqual(readLocation("/docs/new", asked), { url: "https://example.com/docs/new" });
    assert.deepEqual(readLocation("new?y=2#top", asked), { url: "https://example.com/docs/new?y=2" });
    assert.deepEqual(readLocation("HTTP://Other.example:80/a", asked), { url: "http://other.example/a" });
    assert.deepEqual(readLocation("//cdn.example.net/a", asked), { url: "https://cdn.example.net/a" });
  });

  test("bytes that are valid UTF-8 are read as UTF-8", () => {
    assert.deepEqual(readLocation(latin1("/truyện-ma/"), asked), { url: "https://example.com/truy%E1%BB%87n-ma/" });
    assert.deepEqual(readLocation(latin1("https://bücher.example/ü"), asked), { url: "https://xn--bcher-kva.example/%C3%BC" });
  });

  test("bytes that are not UTF-8 are percent-encoded one by one", () => {
    assert.deepEqual(readLocation("/caf\u00E9", asked), { url: "https://example.com/caf%E9" });
    assert.deepEqual(readLocation("/a\u00FF\u0080b", asked), { url: "https://example.com/a%FF%80b" });
  });

  test("a value that already holds real characters is taken as it is", () => {
    assert.deepEqual(readLocation("/truyện-ma/", asked), { url: "https://example.com/truy%E1%BB%87n-ma/" });
  });

  test("a target that does not normalise gives its rejection code", () => {
    assert.deepEqual(readLocation("mailto:a@example.com", asked), { error: "bad-scheme" });
    assert.deepEqual(readLocation("https://user:pw@example.com/", asked), { error: "credentials" });
    assert.deepEqual(readLocation(`/${"a".repeat(2000)}`, asked), { error: "too-long" });
    assert.deepEqual(readLocation("http://", asked), { error: "bad-url" });
    assert.deepEqual(readLocation("", asked), { url: "https://example.com/docs/old?x=1" });
  });
});
