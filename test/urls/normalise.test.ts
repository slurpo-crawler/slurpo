// The foundation's checks of src/core/urls/normalise.ts: a few rows of each
// group of the case table, the two properties, and the helpers the other
// modules build on. The whole table of docs/spec/urls-and-rules.md, section 2,
// is work package 2's test.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bareHost, bareHostOf, MAX_URL_LENGTH, NORMALISE_VERSION, normalise, originOf, readLocation, tidy, URLS_VERSION } from "../../src/core/urls/normalise.ts";

const BASE = "https://example.com/docs/page.html?x=1";
const url = (text: string, base?: string): string => {
  const result = normalise(text, base);
  return "url" in result ? result.url : `!${result.error}`;
};

describe("normalise", () => {
  test("rows of each group of the case table", () => {
    const rows: [input: string, base: string | undefined, expected: string][] = [
      ["HTTPS://Example.COM/Docs", undefined, "https://example.com/Docs"],
      ["http://example.com:80/", undefined, "http://example.com/"],
      ["http://example.com:443/a", undefined, "http://example.com:443/a"],
      ["https://example.com?a=1", undefined, "https://example.com/?a=1"],
      ["https://TRUYỆN.example/a", undefined, "https://xn--truyn-471b.example/a"],
      ["http://[2001:DB8:0:0::1]:8080/a", undefined, "http://[2001:db8::1]:8080/a"],
      ["../img/a.png", BASE, "https://example.com/img/a.png"],
      ["#top", BASE, "https://example.com/docs/page.html?x=1"],
      ["//cdn.example.net/a.js", BASE, "https://cdn.example.net/a.js"],
      ["https://example.com/a/%2E%2e/b", undefined, "https://example.com/b"],
      ["https:\\\\example.com\\a\\b.html", undefined, "https://example.com/a/b.html"],
      ["https://example.com/a//b", undefined, "https://example.com/a//b"],
      ["https://example.com/%7Euser/%61", undefined, "https://example.com/~user/a"],
      ["https://example.com/a%2fb%3a", undefined, "https://example.com/a%2Fb%3A"],
      ["https://example.com/100%.html", undefined, "https://example.com/100%25.html"],
      ["https://example.com/%%36%31", undefined, "https://example.com/%2561"],
      ["https://example.com/a^b|c[0]", undefined, "https://example.com/a%5Eb|c[0]"],
      ["https://example.com/truyện-ma/ngôi-nhà-hoang/", undefined, "https://example.com/truy%E1%BB%87n-ma/ng%C3%B4i-nh%C3%A0-hoang/"],
      ["https://example.com/truye\u0323\u0302n", undefined, "https://example.com/truye%CC%A3%CC%82n"],
      ["https://example.com/caf%e9", undefined, "https://example.com/caf%E9"],
      ["https://example.com/物語/👻", undefined, "https://example.com/%E7%89%A9%E8%AA%9E/%F0%9F%91%BB"],
      ["https://example.com/a?", undefined, "https://example.com/a"],
      ["https://example.com/a??", undefined, "https://example.com/a??"],
      ["https://example.com/a?n=%4a%27'", undefined, "https://example.com/a?n=J%27%27"],
      ["https://example.com/a#b?c", undefined, "https://example.com/a"],
      ["  https://example.com/a\n", undefined, "https://example.com/a"],
      ["https://example.com/a\nb", undefined, "https://example.com/ab"],
      ["mailto:a@example.com", BASE, "!bad-scheme"],
      ["JavaScript:void(0)", BASE, "!bad-scheme"],
      ["file:///etc/passwd", undefined, "!bad-scheme"],
      ["https://user:pw@example.com/", undefined, "!credentials"],
      ["https://user@example.com/", undefined, "!credentials"],
      ["https://exa mple.com/", undefined, "!bad-url"],
      ["http://", undefined, "!bad-url"],
      ["a.html", undefined, "!bad-url"],
      [`https://example.com/${"a".repeat(1980)}`, undefined, `https://example.com/${"a".repeat(1980)}`],
      [`https://example.com/${"a".repeat(1981)}`, undefined, "!too-long"],
      [`https://example.com/${"ệ".repeat(221)}`, undefined, "!too-long"],
    ];
    for (const [input, base, expected] of rows) assert.equal(url(input, base), expected, JSON.stringify(input));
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
    for (const text of troublesome(3000)) {
      const once = normalise(text, BASE);
      if (!("url" in once)) continue;
      normalised += 1;
      assert.deepEqual(normalise(once.url), once, JSON.stringify(text));
      assert.deepEqual(normalise(once.url, BASE), once, JSON.stringify(text));
    }
    assert.ok(normalised > 2000, `${normalised} of 3000 texts normalised`);
  });

  test("a normalised URL holds only ! to ~, no #, and no % without two upper-case hex digits", () => {
    for (const text of troublesome(3000)) {
      const result = normalise(text, BASE);
      if (!("url" in result)) continue;
      assert.match(result.url, /^https?:\/\/[!-~]+$/, JSON.stringify(text));
      assert.ok(!result.url.includes("#"), JSON.stringify(text));
      assert.ok(!/%(?![0-9A-F]{2})/.test(result.url), `${JSON.stringify(text)} gave ${result.url}`);
      assert.ok(result.url.length <= MAX_URL_LENGTH);
    }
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
