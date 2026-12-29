// The logins and the Referer (docs/spec/urls-and-rules.md, section 11; docs/spec/engine.md, section 4.2).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inspect } from "node:util";
import { Secret } from "../../src/core/config/secrets.ts";
import { type AuthSettings, AuthSettingsError } from "../../src/core/http/api.ts";
import { createAuth, headerNameProblem, isHeaderValue, refererFor } from "../../src/core/http/auth.ts";

const NOW = Date.UTC(2026, 0, 1);
const secrets = (values: Record<string, string>): Record<string, Secret> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, new Secret(value)]));
const basic = { username: new Secret("reader"), password: new Secret("p\u00e4ss:w\u20acrd") };
const BASIC = `Basic ${Buffer.from("reader:p\u00e4ss:w\u20acrd", "utf8").toString("base64")}`;

describe("Referer", () => {
  test("the table of urls-and-rules.md, with the rows of experiments/urls/t-ref.mjs", () => {
    const table: [string | null, string, string | null][] = [
      ["https://e.com/a?b", "https://e.com/c", "https://e.com/a?b"],
      ["https://e.com/a", "https://cdn.e.com/c", "https://e.com/"],
      ["https://e.com/a", "http://e.com/c", null],
      ["http://e.com/a", "https://e.com/c", "http://e.com/"],
      ["http://e.com/a", "http://e.com/c", "http://e.com/a"],
      ["https://e.com/a", "https://e.com:8443/c", "https://e.com/"],
      ["https://e.com:8443/a", "https://e.com:8443/c", "https://e.com:8443/a"],
      ["https://e.com/a", "https://www.e.com/c", "https://e.com/"],
      ["https://e.com/a", "http://other.example/c", null],
      [null, "https://e.com/c", null],
    ];
    for (const [from, to, expected] of table) assert.equal(refererFor(from, to), expected, `${from} to ${to}`);
  });
});

describe("which requests get auth.basic and auth.headers", () => {
  const gets = (startUrls: string[], url: string): boolean => {
    const headers = createAuth({ startUrls, basic, headers: secrets({ "X-Token": "t0ken" }) }).headersFor(url);
    if (Object.keys(headers).length === 0) return false;
    assert.deepEqual(headers, { Authorization: BASIC, "X-Token": "t0ken" });
    return true;
  };

  test("the host rules", () => {
    const table: [string[], string, boolean][] = [
      [["https://example.com/docs/"], "https://example.com/other?x", true],
      [["https://example.com/"], "https://example.com/robots.txt", true],
      [["https://example.com/"], "https://www.example.com/", true],
      [["https://www.example.com/"], "https://example.com/", true],
      [["https://example.com/"], "https://cdn.example.com/", false],
      [["https://example.com/"], "https://example.org/", false],
      [["https://example.com/"], "https://notexample.com/", false],
      [["https://example.com/"], "https://example.com.evil.test/", false],
      // The port must be the same.
      [["https://example.com/"], "https://example.com:8443/", false],
      [["https://example.com:8443/"], "https://example.com:8443/a", true],
      [["https://example.com:8443/"], "https://example.com/a", false],
      // Only over https when every start URL there is https.
      [["https://example.com/"], "http://example.com/", false],
      [["https://example.com:8443/"], "http://example.com:8443/", false],
      [["http://example.com/"], "http://example.com/a", true],
      [["http://example.com/"], "https://example.com/a", true],
      [["https://example.com/", "http://www.example.com/x"], "http://example.com/a", true],
      [["http://www.example.com/x", "https://example.com/"], "http://example.com/a", true],
      // A plain start URL on another port does not open the plain default port.
      [["https://example.com/", "http://example.com:8080/"], "http://example.com/a", false],
      [["https://a.example/", "http://b.example/"], "http://a.example/", false],
      [["http://[::1]:81/"], "http://[::1]:81/a", true],
      [["http://[::1]:81/"], "http://[::1]/a", false],
      [[], "https://example.com/", false],
    ];
    for (const [startUrls, url, expected] of table) assert.equal(gets(startUrls, url), expected, `${startUrls.join(" ")} asks ${url}`);
  });
});

describe("the headers", () => {
  const start = "https://example.com/";

  test("a Cookie header of auth.headers is joined with the jar's cookies, in any letter case", () => {
    const auth = createAuth({ startUrls: [start], headers: secrets({ cookie: "own=1; two=2", "X-A": "b" }) });
    assert.deepEqual(auth.headersFor(start), { "X-A": "b", Cookie: "own=1; two=2" });
    auth.storeCookies(start, ["jar=3"]);
    assert.deepEqual(auth.headersFor(start), { "X-A": "b", Cookie: "own=1; two=2; jar=3" });
    assert.equal(auth.cookieHeader(start), "jar=3");
    auth.storeCookies("https://other.example/", ["o=1"]);
    assert.deepEqual(auth.headersFor("https://other.example/"), { Cookie: "o=1" }, "the jar is not limited to the start hosts, the header is");
  });

  test("what cannot be sent is refused, by its name and never by its value", () => {
    const refused: [Partial<AuthSettings>, string][] = [
      [{ basic: { username: new Secret("a:hunter2"), password: new Secret("x") } }, "auth.basic.username"],
      [{ headers: secrets({ "X-Token": "hunter2\nX-Evil: 1" }) }, "auth.headers.X-Token"],
      [{ headers: secrets({ "X-Token": "hunter2\u20ac" }) }, "auth.headers.X-Token"],
      [{ headers: secrets({ "X-Token": "hunter2\u0000" }) }, "auth.headers.X-Token"],
      [{ headers: secrets({ "X Token": "hunter2" }) }, "auth.headers.X Token"],
      [{ headers: secrets({ "": "hunter2" }) }, "auth.headers."],
      ...["Host", "Connection", "Content-Length", "Transfer-Encoding", "Accept-Encoding", "User-Agent", "HOST", "keep-alive", "Upgrade", "Expect"].map(
        (name): [Partial<AuthSettings>, string] => [{ headers: secrets({ [name]: "hunter2" }) }, `auth.headers.${name}`],
      ),
    ];
    for (const [settings, setting] of refused) {
      assert.throws(
        () => createAuth({ startUrls: [start], ...settings }),
        (error: unknown) => {
          assert.ok(error instanceof AuthSettingsError, String(error));
          assert.equal(error.setting, setting);
          assert.ok(!inspect(error).includes("hunter2"), error.message);
          return true;
        },
      );
    }
    assert.equal(headerNameProblem("X-Token"), null);
    assert.equal(headerNameProblem("Accept"), null);
    assert.ok(isHeaderValue("caf\u00e9\t~") && isHeaderValue("") && !isHeaderValue("a\rb") && !isHeaderValue("\u007f"));
  });

  test("an Auth does not print its secrets", () => {
    const auth = createAuth({ startUrls: [start], basic, headers: secrets({ "X-Token": "t0ken" }) });
    auth.storeCookies(start, ["sid=c00kie"]);
    assert.ok(!/reader|t0ken|c00kie/.test(`${inspect(auth, { depth: 9, showHidden: true })}${JSON.stringify(auth)}`));
  });
});

describe("the cookie jar", () => {
  const url = "https://www.example.com/dir/page";
  const jar = (): ReturnType<typeof createAuth> => createAuth({ startUrls: [], now: () => NOW });

  test("the usual cookie rules decide where a cookie goes", () => {
    const table: [string, string, boolean][] = [
      ["a=1", "https://www.example.com/dir/x", true],
      ["a=1", "https://www.example.com/other", false], // the default path is the folder
      ["a=1; Path=/", "https://www.example.com/other", true],
      ["a=1; Path=/", "https://example.com/", false],
      ["a=1; Path=/", "https://cdn.www.example.com/", false],
      ["a=1; Path=/; Domain=example.com", "https://cdn.example.com/", true],
      ["a=1; Path=/; Domain=.example.com", "https://example.com/", true],
      ["a=1; Path=/; Domain=example.org", "https://example.org/", false],
      ["a=1; Path=/; Domain=com", "https://www.example.com/", false],
      ["a=1; Path=/; Secure", "http://www.example.com/", false],
      ["a=1; Path=/; Secure", "https://www.example.com/", true],
      ["a=1; Path=/", "http://www.example.com/", true],
      ["a=1; Path=/; HttpOnly; SameSite=Strict", "https://www.example.com/", true],
      ["__Host-a=1; Path=/", "https://www.example.com/", false], // needs Secure
      ["a=1; Path=/caf%C3%A9", "https://www.example.com/caf%C3%A9/x", true],
    ];
    for (const [line, target, expected] of table) {
      const auth = jar();
      auth.storeCookies(url, [line]);
      assert.equal(auth.cookieHeader(target) !== null, expected, `${line} at ${target}`);
      assert.equal("Cookie" in auth.headersFor(target), expected);
    }
  });

  test("a cookie of the test website's own domain works", () => {
    const auth = jar();
    auth.storeCookies("http://www.http.slurpo.test/", ["a=1; Domain=http.slurpo.test", "b=2"]);
    assert.equal(auth.cookieHeader("http://http.slurpo.test/"), "a=1");
    auth.storeCookies("http://127.0.0.1:4700/", ["c=3"]);
    assert.equal(auth.cookieHeader("http://127.0.0.1:4700/x"), "c=3");
  });

  test("storeCookies counts cookies that are new or have another value", () => {
    const auth = jar();
    assert.equal(auth.storeCookies(url, []), 0);
    assert.equal(auth.storeCookies(url, ["a=1", "b=2; Path=/"]), 2);
    assert.equal(auth.storeCookies(url, ["a=1", "b=2; Path=/"]), 0);
    assert.equal(auth.storeCookies(url, ["a=1", "b=3; Path=/"]), 1);
    assert.equal(auth.storeCookies(url, ["a=1; Path=/"]), 1, "another path is another cookie");
    assert.equal(auth.storeCookies(url, ["c=1", "c=2"]), 1, "the same cookie twice in one answer is one");
    for (const refused of ["d=1; Domain=example.org", "", ";", "no-equals-sign", "\u0000=\u0001"]) {
      assert.equal(auth.storeCookies(url, [refused]), 0, JSON.stringify(refused));
    }
  });

  test("a cookie an answer deletes is gone, is not counted, and is new when it comes again", () => {
    for (const end of ["Max-Age=0", "Max-Age=-1", "Expires=Thu, 01 Jan 1970 00:00:00 GMT"]) {
      const auth = jar();
      assert.equal(auth.storeCookies(url, ["a=1; Path=/"]), 1);
      assert.equal(auth.storeCookies(url, [`a=1; Path=/; ${end}`]), 0, end);
      assert.equal(auth.cookieHeader(url), null, end);
      assert.equal(auth.storeCookies(url, ["a=1; Path=/"]), 1, end);
    }
  });

  test("a cookie ends when it says, however often it is used", () => {
    for (const end of ["Max-Age=60", `Expires=${new Date(NOW + 60_000).toUTCString()}`]) {
      let time = NOW;
      const auth = createAuth({ startUrls: [], now: () => time });
      auth.storeCookies(url, [`a=1; Path=/; ${end}`]);
      for (; time < NOW + 60_000; time += 20_000) assert.equal(auth.cookieHeader(url), "a=1", `${end}, after ${time - NOW} ms`);
      assert.equal(auth.cookieHeader(url), null, end);
      assert.equal(auth.storeCookies(url, ["a=1; Path=/"]), 1, "it is new again");
    }
    const auth = jar();
    auth.storeCookies(url, ["a=1; Path=/; Max-Age=99999999999999999999"]);
    assert.equal(auth.cookieHeader(url), "a=1");
  });
});

describe("a cookies.txt", () => {
  const line = (...fields: string[]): string => fields.join("\t");
  const load = (text: string): { auth: ReturnType<typeof createAuth>; result: { added: number; skippedLines: number[] } } => {
    const auth = createAuth({ startUrls: [], now: () => NOW });
    return { auth, result: auth.loadCookiesFile(text) };
  };
  const later = String(NOW / 1000 + 1000);

  test("a file as browsers' add-ons write it", () => {
    const { auth, result } = load(
      [
        "# Netscape HTTP Cookie File",
        "# https://curl.se/docs/http-cookies.html",
        "",
        line(".example.com", "TRUE", "/", "TRUE", later, "sid", "abc"),
        line("example.com", "FALSE", "/docs", "FALSE", "0", "pref", "x=y"),
        line("#HttpOnly_.example.com", "TRUE", "/", "FALSE", later, "http", "only"),
        line("#example.com", "TRUE", "/", "FALSE", later, "comment", "1"),
        line(".example.com", "TRUE", "/", "FALSE", String(NOW / 1000 - 1), "old", "1"),
        line(".example.com", "TRUE", "/", "FALSE", later, "short"),
        "broken",
        line("other.example", "FALSE", "/", "FALSE", later, "o", "1"),
        "",
      ].join("\n"),
    );
    assert.deepEqual(result, { added: 4, skippedLines: [9, 10] });
    assert.equal(auth.cookieHeader("https://example.com/docs/a"), "pref=x=y; sid=abc; http=only");
    assert.equal(auth.cookieHeader("https://www.example.com/docs/a"), "sid=abc; http=only", "FALSE: this host alone");
    assert.equal(auth.cookieHeader("http://example.com/"), "http=only", "TRUE for secure: https only");
    assert.equal(auth.cookieHeader("https://other.example/"), "o=1");
  });

  test("line endings of Windows, a byte order mark, and an empty value", () => {
    const { auth, result } = load(`\uFEFF${line("example.com", "TRUE", "/", "FALSE", "0", "a", "1")}\r\nbad\r\n${line("example.com", "TRUE", "/", "FALSE", "0", "b", "")}\r\n`);
    assert.deepEqual(result, { added: 2, skippedLines: [2] });
    assert.equal(auth.cookieHeader("https://example.com/"), "a=1; b=");
  });

  test("a value outside ASCII is sent as its UTF-8 bytes, and one that cannot be sent is left out", () => {
    const { auth } = load([line("example.com", "FALSE", "/", "FALSE", "0", "a", "caf\u00e9 \u20ac"), line("example.com", "FALSE", "/", "FALSE", "0", "b", "x\u0001y")].join("\n"));
    const header = auth.cookieHeader("https://example.com/") as string;
    assert.ok(isHeaderValue(header));
    assert.equal(Buffer.from(header, "latin1").toString("utf8"), "a=caf\u00e9 \u20ac");
  });

  test("addresses, a public suffix, and the same cookie twice", () => {
    const { auth, result } = load(
      [
        line("127.0.0.1", "TRUE", "/", "FALSE", "0", "ip", "4"),
        line("co.uk", "TRUE", "/", "FALSE", "0", "wide", "1"),
        line("example.com", "TRUE", "/", "FALSE", "0", "a", "1"),
        line("example.com", "TRUE", "/", "FALSE", "0", "a", "2"),
      ].join("\n"),
    );
    assert.deepEqual(result, { added: 2, skippedLines: [] });
    assert.equal(auth.cookieHeader("http://127.0.0.1:8080/"), "ip=4");
    assert.equal(auth.cookieHeader("https://a.co.uk/"), null);
    assert.equal(auth.cookieHeader("https://example.com/"), "a=2");
  });

  test("an answer replaces a cookie of the file", () => {
    const { auth } = load(line(".example.com", "TRUE", "/", "FALSE", "0", "sid", "old"));
    assert.equal(auth.storeCookies("https://example.com/", ["sid=new; Domain=example.com; Path=/"]), 1);
    assert.equal(auth.cookieHeader("https://example.com/"), "sid=new");
  });
});
