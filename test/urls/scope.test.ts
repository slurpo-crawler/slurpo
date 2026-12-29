// Checks src/core/urls/scope.ts against docs/spec/urls-and-rules.md, section 6.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SiteSettings } from "../../src/core/site.ts";
import { normalise } from "../../src/core/urls/normalise.ts";
import { type Anchor, inScope, registrableDomain, startsThatMeanTheirParent } from "../../src/core/urls/scope.ts";
import { code, specTable } from "./spec-tables.ts";

const anchor = (url: string): Anchor => ({ url, start: url });

describe("inScope", () => {
  test("every row of the scope table in the specification", () => {
    const rows = specTable("## 6. Scope", ["#", "Start URL", "`scope`", "URL", "Result", "Why"]);
    assert.equal(rows.length, 29);
    for (const [index, row] of rows.entries()) {
      assert.equal(Number(row["#"]), index + 1, "the rows are numbered in order");
      const start = code(row["Start URL"]);
      const url = code(row.URL);
      for (const text of [start, url]) assert.deepEqual(normalise(text), { url: text }, `row ${index + 1} holds normalised URLs`);
      assert.ok(row.Result === "in" || row.Result === "out");
      assert.equal(inScope(url, code(row["`scope`"]) as SiteSettings["scope"], [anchor(start)]), row.Result === "in", `row ${index + 1}: ${row.Why}`);
    }
  });

  test("one anchor is enough, and without anchors nothing is in scope but under any", () => {
    const anchors = [anchor("https://example.com/docs/"), { url: "https://example.org/new/", start: "https://example.com/docs/" }];
    assert.equal(inScope("https://www.example.org/new/a", "directory", anchors), true);
    assert.equal(inScope("https://example.org/old/a", "directory", anchors), false);
    assert.equal(inScope("https://example.com/", "host", []), false);
    assert.equal(inScope("https://example.com/", "any", []), true);
  });

  test("ports count under subdomains and directory, and not under any", () => {
    const anchors = [anchor("https://example.com:8443/docs/")];
    assert.equal(inScope("https://a.example.com:8443/", "subdomains", anchors), true);
    assert.equal(inScope("https://a.example.com/", "subdomains", anchors), false);
    assert.equal(inScope("https://example.com/docs/a", "directory", anchors), false);
    assert.equal(inScope("https://example.com/docs/a", "any", anchors), true);
  });

  test("a host without a registrable domain: subdomains means host, with and without www.", () => {
    assert.equal(inScope("https://www.example.com./a", "subdomains", [anchor("https://example.com./")]), true);
    assert.equal(inScope("https://a.example.com./", "subdomains", [anchor("https://example.com./")]), false);
    assert.equal(inScope("https://example.com./", "subdomains", [anchor("https://example.com/")]), false);
    assert.equal(inScope("https://alice.github.io/", "subdomains", [anchor("https://github.io/")]), false);
    assert.equal(inScope("http://[::1]/a", "subdomains", [anchor("http://[::1]/")]), true);
  });
});

describe("registrableDomain", () => {
  const rows: [host: string, domain: string | null][] = [
    ["docs.example.com", "example.com"],
    ["example.com", "example.com"],
    ["shop.example.co.uk", "example.co.uk"],
    ["other.co.uk", "other.co.uk"],
    ["co.uk", null],
    ["com", null],
    ["a.b.alice.github.io", "alice.github.io"],
    ["github.io", null],
    ["cdn.slurpo.test", "slurpo.test"],
    ["a.b.nosuchtld", "b.nosuchtld"],
    ["xn--bcher-kva.example", "xn--bcher-kva.example"],
    ["my_cdn.example.com", "example.com"],
    ["localhost", null],
    ["127.0.0.1", null],
    ["[2001:db8::1]", null],
    ["example.com.", null],
  ];
  for (const [host, domain] of rows) test(host, () => assert.equal(registrableDomain(host), domain));
});

describe("startsThatMeanTheirParent", () => {
  test("a last segment without a dot, only under directory", () => {
    const starts = ["https://example.com/docs", "https://example.com/docs/", "https://example.com/a/intro.html", "https://example.com/", "https://example.com/a/b?c=/d"];
    assert.deepEqual(startsThatMeanTheirParent("directory", starts), [
      { url: "https://example.com/docs", suggested: "https://example.com/docs/" },
      { url: "https://example.com/a/b?c=/d", suggested: "https://example.com/a/b/?c=/d" },
    ]);
    assert.deepEqual(startsThatMeanTheirParent("host", starts), []);
  });
});
