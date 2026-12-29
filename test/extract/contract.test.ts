// The small promises of docs/spec/localize.md, sections 2 and 6: which files
// are documents, the version, and the key.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { version } from "css-tree";
import { documentKind, EXTRACTOR_VERSION, extract, linksKey, MAX_DOCUMENT_BYTES } from "../../src/core/extract/extract.ts";
import { NORMALISE_VERSION } from "../../src/core/urls/normalise.ts";
import { UTF8 } from "./read.ts";

test("which media types are documents", () => {
  assert.equal(documentKind("text/html"), "html");
  assert.equal(documentKind("application/xhtml+xml"), "html");
  assert.equal(documentKind("text/css"), "css");
  for (const type of [null, "", "text/plain", "image/svg+xml", "application/manifest+json", "application/xml", "text/javascript", "application/pdf"]) assert.equal(documentKind(type), null);
  assert.equal(MAX_DOCUMENT_BYTES, 32 * 1024 * 1024);
});

test("the version stands for these parsers and this normalise", () => {
  // When this fails, raise EXTRACTOR_VERSION in the same change and write the new numbers here.
  const parse5 = JSON.parse(readFileSync(new URL("../package.json", import.meta.resolve("parse5")), "utf8")) as { version: string };
  assert.deepEqual(
    { extractor: EXTRACTOR_VERSION, parse5: parse5.version, cssTree: version, normalise: NORMALISE_VERSION },
    { extractor: 1, parse5: "8.1.1", cssTree: "3.2.1", normalise: 1 },
  );
  assert.equal(linksKey(), "1");
});

test("the character set comes back as given, and either one reads a converted document", () => {
  const working = Buffer.from('<a href="tên">');
  for (const charset of ["utf-16le", "utf-8"]) {
    const extraction = extract(working, { as: "html", charset, url: UTF8.url });
    assert.equal(extraction.charset, charset);
    assert.equal(extraction.places[0]?.text, "tên");
  }
});

test("a page nested deeper than the call stack", () => {
  const extraction = extract(Buffer.from(`${"<div>".repeat(50_000)}<a href="a.html">`), { as: "html", ...UTF8 });
  assert.equal(extraction.places.length, 1);
});

test("long runs of white space take linear time", () => {
  const spaces = " ".repeat(300_000);
  const html = `<a href="a${spaces}b"><img srcset="a${spaces}b, c"><meta http-equiv=refresh content="0;${spaces}a${spaces}b"><p data-x="${spaces}https:"><base href="x${spaces}y">`;
  const start = performance.now();
  extract(Buffer.from(html), { as: "html", ...UTF8 });
  assert.ok(performance.now() - start < 5_000);
});
