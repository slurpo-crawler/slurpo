// docs/spec/naming.md, section 4. The tables are read from the specification.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { defaultExtension, extensionFits, isPage, mediaTypeOfExtension, usualMediaType } from "../../src/core/naming/media-types.ts";
import { mediaTypes, otherSpellings } from "./spec-tables.ts";

const everyExtension = [...new Set([...mediaTypes.flatMap(([, extensions]) => extensions), "txt", "bin", "php", "exe"])];

describe("the table of media types", () => {
  test("was read from the specification", () => {
    assert.equal(mediaTypes.length, 58);
    assert.equal(otherSpellings.length, 27);
  });

  for (const [type, extensions] of mediaTypes) {
    test(`${type}: ${extensions.join(", ")}`, () => {
      assert.equal(defaultExtension(type), extensions[0]);
      assert.deepEqual(
        everyExtension.filter((extension) => extensionFits(type, extension)).sort(),
        [...extensions].sort(),
      );
      assert.equal(extensionFits(type, (extensions[0] as string).toUpperCase()), true, "letter case is ignored");
      assert.equal(usualMediaType(type), type);
    });
  }

  test("plain text takes any extension but a page's", () => {
    assert.equal(defaultExtension("text/plain"), "txt");
    assert.deepEqual(
      everyExtension.filter((extension) => !extensionFits("text/plain", extension)).sort(),
      ["htm", "html", "xht", "xhtml"],
    );
    assert.equal(extensionFits("text/plain", "HTML"), false);
  });

  test("any other type, or none, takes any extension", () => {
    for (const type of ["application/octet-stream", "application/x-unheard-of", "constructor", "__proto__", null]) {
      assert.equal(defaultExtension(type), "bin");
      for (const extension of everyExtension) assert.equal(extensionFits(type, extension), true);
    }
  });
});

describe("usualMediaType", () => {
  test("replaces every other spelling of the specification", () => {
    for (const [usual, others] of otherSpellings) {
      for (const other of others) assert.equal(usualMediaType(other), usual, other);
    }
  });

  test("every usual spelling is a type of the first table", () => {
    const known = new Set(mediaTypes.map(([type]) => type));
    for (const [usual] of otherSpellings) assert.ok(known.has(usual), usual);
  });

  test("drops parameters, space and letter case", () => {
    assert.equal(usualMediaType(" Text/HTML ; charset=UTF-8"), "text/html");
    assert.equal(usualMediaType("IMAGE/JPG;q=1;x=2"), "image/jpeg");
  });

  test("is null when there is no type", () => {
    for (const none of [null, "", "  ", ";charset=utf-8"]) assert.equal(usualMediaType(none), null);
  });
});

test("a page is text/html or application/xhtml+xml", () => {
  for (const type of ["text/html", "application/xhtml+xml", "Text/Html; charset=utf-8"]) assert.equal(isPage(type), true);
  for (const type of ["text/plain", "application/xml", "text/htmlx", "", null]) assert.equal(isPage(type), false);
});

describe("mediaTypeOfExtension", () => {
  test("gives each type back for its default extension", () => {
    assert.equal(new Set(mediaTypes.map(([, [first]]) => first)).size, mediaTypes.length, "no extension is the default of two types");
    for (const [type, [first]] of mediaTypes) assert.equal(mediaTypeOfExtension(`a.${first}`), type);
    assert.equal(mediaTypeOfExtension("a.txt"), "text/plain");
  });

  test("gives a type that fits for every other extension of the table", () => {
    for (const extension of mediaTypes.flatMap(([, extensions]) => extensions)) {
      const type = mediaTypeOfExtension(`a.${extension}`);
      assert.equal(extensionFits(type, extension), true, extension);
      assert.notEqual(type, "application/octet-stream", extension);
    }
    assert.equal(mediaTypeOfExtension("a.htm"), "text/html");
    assert.equal(mediaTypeOfExtension("a.map"), "application/json");
    assert.equal(mediaTypeOfExtension("a.rdf"), "application/xml");
  });

  test("takes a name or a path, in any letter case", () => {
    assert.equal(mediaTypeOfExtension("example.com/v1.2/Photo.JPG"), "image/jpeg");
    assert.equal(mediaTypeOfExtension("example.com/a/archive.tar.gz"), "application/gzip");
  });

  test("is application/octet-stream for what it does not know", () => {
    for (const name of ["a.bin", "a.xyz", "a", "example.com/a", "example.com/.html", ""]) assert.equal(mediaTypeOfExtension(name), "application/octet-stream", name);
  });
});
