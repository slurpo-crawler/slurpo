// The two definitions naming shares with the store, and the store's check of a
// path (docs/spec/naming.md, section 2; docs/spec/state-store.md, section 6).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EXTENSION, fold, isWellFormedPath } from "../../src/core/naming/fold.ts";

describe("fold", () => {
  test("removes differences of letter case", () => {
    assert.equal(fold("Docs/Index.HTML"), "docs/index.html");
    assert.equal(fold("ĐỒNG HỒ"), fold("đồng hồ"));
  });

  test("removes differences of Unicode form", () => {
    const composed = "truy\u1EC7n";
    const decomposed = "truye\u0323\u0302n";
    assert.notEqual(composed, decomposed);
    assert.equal(fold(composed), fold(decomposed));
    assert.equal(fold(decomposed), composed);
  });

  test("finds the pairs that one pass misses", () => {
    assert.equal(fold("STRA\u1E9EE"), "strasse"); // ẞ becomes ß, and only then ss
    assert.equal(fold("straße"), "strasse");
    assert.equal(fold("\u017F"), "s"); // long s
    assert.equal(fold("\u212A"), "k"); // the Kelvin sign
    assert.equal(fold("Σ"), fold("ς"));
    assert.equal(fold("ǅ"), fold("Ǆ"));
  });

  test("does not depend on the locale: the Turkish letters fold as everywhere", () => {
    assert.equal(fold("I"), "i");
    assert.equal(fold("TITLE"), "title");
    assert.equal(fold("İ"), "i\u0307");
    assert.equal(fold("ı"), "i");
  });

  test("applied twice it gives what it gives once", () => {
    for (const name of ["Straße", "ẞ", "İstanbul", "ǅ", "ΣΑΣ", "ﬁle", "Å", "A\u030A", "\u0390", "ŉ", "ǰ", "\u1E9E\u0307"]) {
      assert.equal(fold(fold(name)), fold(name), name);
    }
  });

  test("leaves what is already folded as it is", () => {
    for (const name of ["example.com/a/b.html", "logo~82adacd3cbd1.png", "truyện-ma", "_slurpo", "a@x=1.css"]) assert.equal(fold(name), name);
  });
});

describe("EXTENSION", () => {
  const split = (name: string): [string, string] | null => {
    const match = EXTENSION.exec(name);
    return match ? [match[1] as string, match[2] as string] : null;
  };

  test("an extension is 1 to 12 letters and digits with at least one letter, after a dot that is not first", () => {
    assert.deepEqual(split("logo.png"), ["logo", "png"]);
    assert.deepEqual(split("photo.JPG"), ["photo", "JPG"]);
    assert.deepEqual(split("archive.tar.gz"), ["archive.tar", "gz"]);
    assert.deepEqual(split("a.7z"), ["a", "7z"]);
    assert.deepEqual(split("a.mp4"), ["a", "mp4"]);
    assert.deepEqual(split("page.webmanifest"), ["page", "webmanifest"]);
    assert.deepEqual(split("x.abcdefghijkl"), ["x", "abcdefghijkl"]);
    assert.deepEqual(split("line\nbreak.txt"), ["line\nbreak", "txt"]);
  });

  test("these names have none", () => {
    for (const name of ["v1.2", ".htaccess", "end.", "noext", "x.abcdefghijklm", "a.b-c", "a.tar gz", "a.日本", ".", "..", "a.", ""]) {
      assert.equal(split(name), null, JSON.stringify(name));
    }
  });
});

describe("isWellFormedPath", () => {
  test("a relative path with / and at least two parts is well formed", () => {
    for (const path of [
      "example.com/index.html",
      "example.com/a/b/c.png",
      "example.com_8443/a.html",
      "[2001_db8__1]/index.html",
      "example.com/_slurpo_/a.html",
      "example.com/_slurpo/a.html",
      "example.com/truyện-ma/index.html",
      "example.com/ a .html",
      "example.com/...x",
      "_slurpo_/a.html",
      "slurpo/a.html",
    ]) {
      assert.equal(isWellFormedPath(path), true, path);
    }
  });

  test("anything else is not", () => {
    for (const path of [
      "",
      "index.html",
      "example.com",
      "/example.com/a.html",
      "example.com/",
      "example.com//a.html",
      "example.com/./a.html",
      "example.com/../a.html",
      "../example.com/a.html",
      "./a.html",
      "..",
      "example.com/..",
      "example.com\\a.html",
      "example.com/a\\b.html",
      "C:\\mirror\\a.html",
      "example.com/a\0.html",
      "_slurpo/_tmp/1.part",
      "_slurpo/a.html",
      "_SLURPO/a.html",
      "_Slurpo/_state/crawl.db",
    ]) {
      assert.equal(isWellFormedPath(path), false, JSON.stringify(path));
    }
  });
});
