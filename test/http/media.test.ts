// The media type of an answer (docs/spec/urls-and-rules.md, section 11, "What counts as a page").

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { mediaTypeOf } from "../../src/core/http/media.ts";
import { repoRoot } from "../helpers.ts";

const NONE = new Uint8Array(0);
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("the media type of an answer", () => {
  test("is the header up to the first semicolon, trimmed and in lower case", () => {
    const table: [string, string][] = [
      ["text/html", "text/html"],
      ["text/html; charset=utf-8", "text/html"],
      [" Text/HTML ;charset=UTF-8", "text/html"],
      ["application/xhtml+xml", "application/xhtml+xml"],
      ["image/svg+xml", "image/svg+xml"],
      ["application/vnd.ms-excel.sheet.macroEnabled.12", "application/vnd.ms-excel.sheet.macroenabled.12"],
      ["x-unknown/anything", "x-unknown/anything"],
    ];
    for (const [header, expected] of table) assert.equal(mediaTypeOf(header, NONE, "/a.css"), expected, header);
  });

  test("the header wins over the content and the path", () => {
    assert.equal(mediaTypeOf("text/plain", bytes("<!doctype html>"), "/a.css"), "text/plain");
  });

  test("every other spelling of naming.md, section 4, becomes the usual one", () => {
    const spec = readFileSync(path.join(repoRoot, "docs", "spec", "naming.md"), "utf8");
    const table = /^Other spellings:\r?\n([\s\S]*?)^Types that are not/m.exec(spec)?.[1] ?? "";
    let checked = 0;
    for (const row of table.matchAll(/^\| `([^`]+)` \| (`.*`) \|\r?$/gm)) {
      const usual = row[1] as string;
      assert.equal(mediaTypeOf(usual, NONE, "/"), usual);
      for (const other of (row[2] as string).matchAll(/`([^`]+)`/g)) {
        assert.equal(mediaTypeOf(`${other[1]?.toUpperCase()}; q=1`, NONE, "/"), usual, other[1]);
        checked += 1;
      }
    }
    assert.equal(checked, 42);
  });

  test("without a usable header, the first bytes say whether it is HTML", () => {
    for (const header of [null, "", ";charset=utf-8", "html", "text/", "/html", "text/html charset=utf-8", "*/*"]) {
      assert.equal(mediaTypeOf(header, bytes("<!DOCTYPE html><p>"), "/x"), "text/html", String(header));
      assert.equal(mediaTypeOf(header, bytes("hello"), "/x"), null, String(header));
    }
    for (const start of ["<!doctype html", "<HTML lang=en>", "<head>", "<body>", "<title>", "<meta charset", "<script>", "<!-- a -->", "\uFEFF<html>", " \t\r\n\f<html>", "\uFEFF\n<html>"]) {
      assert.equal(mediaTypeOf(null, bytes(start), "/x"), "text/html", JSON.stringify(start));
    }
    for (const start of ["", "<", "<p>text", "<?xml version='1.0'?><html>", "<svg>", "text <html>", "< html>", "\u00a0<html>"]) {
      assert.equal(mediaTypeOf(null, bytes(start), "/x"), null, JSON.stringify(start));
    }
  });

  test("a byte order mark of UTF-16 is understood", () => {
    const little = Buffer.from("\uFEFF<html>", "utf16le");
    assert.equal(mediaTypeOf(null, little, "/x"), "text/html");
    assert.equal(mediaTypeOf(null, Buffer.from(little).swap16(), "/x"), "text/html");
  });

  test("only the first 512 bytes count", () => {
    assert.equal(mediaTypeOf(null, bytes(`${" ".repeat(507)}<html>`), "/x"), "text/html");
    assert.equal(mediaTypeOf(null, bytes(`${" ".repeat(508)}<html>`), "/x"), null);
  });

  test("then the path says whether it is CSS", () => {
    assert.equal(mediaTypeOf(null, bytes("a { color: red }"), "/css/site.css"), "text/css");
    assert.equal(mediaTypeOf(null, bytes("a { color: red }"), "/css/SITE.CSS"), "text/css");
    assert.equal(mediaTypeOf(null, bytes("<!doctype html>"), "/css/site.css"), "text/html");
    for (const urlPath of ["/css", "/site.css/", "/site.css.map", "/"]) assert.equal(mediaTypeOf(null, bytes("a"), urlPath), null, urlPath);
  });
});
