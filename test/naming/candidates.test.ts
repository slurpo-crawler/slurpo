// What docs/spec/naming.md, section 3, says beyond the rows of its case table.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { candidates, namingId, outranks } from "../../src/core/naming/candidates.ts";
import { fold } from "../../src/core/naming/fold.ts";
import { isPage } from "../../src/core/naming/media-types.ts";

const of = (url: string, mediaType: string | null = "text/html", folder = false) => candidates({ url, mediaType, page: isPage(mediaType), folder });
const plain = (path: string, mediaType?: string | null): string => (of(`https://h.example/${path}`, mediaType).paths[0] as string).replace("h.example/", "");
const encoded = (text: string): string => encodeURIComponent(text);

describe("namingId", () => {
  test("is the URL without its scheme, still percent-encoded", () => {
    assert.equal(namingId("https://example.com/a%20b?x=1"), "example.com/a%20b?x=1");
    assert.equal(namingId("http://example.com/a%20b?x=1"), "example.com/a%20b?x=1");
    assert.equal(namingId("https://example.com/?u=http://x/"), "example.com/?u=http://x/");
  });

  test("encodes what a normalised URL cannot hold", () => {
    assert.equal(namingId("https://example.com/ệ/👻"), "example.com/%E1%BB%87/%F0%9F%91%BB");
  });
});

describe("the list of candidates", () => {
  test("is the plain path, then the marked paths with 12 and 24 characters of one hash", () => {
    const { paths } = of("https://example.com/logo.png", "image/png");
    assert.equal(paths.length, 3);
    assert.equal(paths[0], "example.com/logo.png");
    const [, short] = /^example\.com\/logo~([0-9a-f]{12})\.png$/.exec(paths[1] as string) ?? [];
    const [, long] = /^example\.com\/logo~([0-9a-f]{24})\.png$/.exec(paths[2] as string) ?? [];
    assert.ok(short !== undefined && long !== undefined);
    assert.ok(long.startsWith(short));
  });

  test("has no plain path when that would look marked, in any letter case and with either length", () => {
    for (const name of ["a~0123456789ab.html", "a~0123456789AB.html", "a~0123456789abcdef01234567.html", `a~${encoded("ﬀ")}23456789ab.html`]) {
      assert.equal(of(`https://h.example/${name}`).paths.length, 2, name);
    }
    for (const name of ["a~0123456789a.html", "a~0123456789abc.html", "a~0123456789ag.html", "a0123456789ab.html"]) {
      assert.equal(of(`https://h.example/${name}`).paths.length, 3, name);
    }
  });

  test("is the same for both schemes", () => {
    assert.deepEqual(of("http://h.example/a/B?c"), of("https://h.example/a/B?c"));
  });

  test("depends on `page`, not only on the type: a page without a type is text/html", () => {
    const input = { url: "https://h.example/a", mediaType: null, folder: true };
    assert.equal(candidates({ ...input, page: true }).paths[0], "h.example/a/index.html");
    assert.equal(candidates({ ...input, page: false }).paths[0], "h.example/a.bin");
    assert.equal(of("https://h.example/a", "application/xhtml+xml").paths[0], "h.example/a.xhtml");
  });
});

describe("the steps", () => {
  test("3: a % without two hex digits stays, and so does a byte order mark", () => {
    assert.equal(plain("100%.html"), "100%.html");
    assert.equal(plain("%zz%4.html"), "%zz%4.html");
    assert.equal(plain("%EF%BB%BFa.html"), "\uFEFFa.html");
  });

  test("3: encoded surrogates are not UTF-8", () => {
    assert.equal(plain("a%ED%A0%80%20b.html"), "a%ED%A0%80 b.html");
  });

  test("3: a plus sign is not a space", () => {
    assert.equal(plain("a+b?c+d"), "a+b@c+d.html");
  });

  test("4: a device name is found before spaces and in every spelling", () => {
    assert.equal(plain("con%20.html"), "con _.html");
    assert.equal(plain("NuL.a.b"), "NuL_.a.b.html");
    assert.equal(plain(encoded("COM¹")), "COM¹_.html");
    assert.equal(plain("conin$"), "conin$_.html");
    assert.equal(plain("com.html"), "com.html");
    assert.equal(plain("xcon.html"), "xcon.html");
    assert.equal(plain("con-.html"), "con-.html");
  });

  test("4: a forbidden character that composes with what follows is a letter of its own", () => {
    assert.equal(plain(`${encoded("<\u0338")}.html`), "\u226E.html");
  });

  test("4: code points assigned after Unicode 15.0 are replaced before they can compose", () => {
    // U+105D2 and U+0307 compose to U+105C9 since Unicode 16. In 15.0 the first is unassigned and the second a mark of its own.
    assert.equal(plain(`${encoded("\u{105D2}\u0307")}.html`), "_\u0307.html");
    // U+113C2 twice composes to U+113C5 since Unicode 16.
    assert.equal(plain(`a?${encoded("\u{113C2}\u{113C2}")}`), "a@__.html");
    assert.equal(plain(`${encoded("\u{105D2}\u0307")}/a.html`), "_\u0307/a.html");
  });

  test("5: a folder that folds to a device name, a short name or an extension is caught after folding", () => {
    assert.equal(plain(`${encoded("conın$")}/a.html`), "conin$_/a.html");
    assert.equal(plain("PROGRA~1.TXT/a.html"), "progra~1_.txt_/a.html");
    assert.equal(plain(`x.j${encoded("ſ")}/a.html`), "x.js_/a.html");
    assert.equal(plain("_LONG/_Slurpo/a.html"), "_long_/_slurpo_/a.html");
  });

  test("5: what is not a Windows short name is left alone", () => {
    for (const name of ["abcdefg~1", "~1", "ab~1x", "ab~1.x-yz", "ab~"]) assert.equal(plain(`${name}/a.html`), `${name}/a.html`);
    assert.equal(plain("ab~1.x-y/a.html"), "ab~1_.x-y/a.html");
  });

  test("5: a long folder is still folded where it is cut", () => {
    // Without the rule for the final sigma in `fold`, the cut would leave a `σ` that folds to `ς`.
    const { paths } = of(`https://h.example/${encoded(`${"α".repeat(92)}xσ${"α".repeat(40)}`)}/a.html`);
    const folder = (paths[0] as string).split("/")[1] as string;
    assert.match(folder, /^α+xσ~[0-9a-f]{12}$/);
    assert.equal(Buffer.byteLength(folder), 200);
    assert.equal(fold(folder), folder);
  });

  test("6: the host folder keeps an extension, and gives way to the start page of phase 9", () => {
    assert.equal(of("https://index.html/").paths[0], "index.html_/index.html");
    assert.equal(of("https://a.js/").paths[0], "a.js/index.html");
  });

  test("8: a page that becomes a folder keeps its query, and an extension keeps it a file", () => {
    assert.equal(of("https://h.example/a?b.js", "text/html", true).paths[0], "h.example/a/index@b.js.html");
    assert.equal(of("https://h.example/a.js", "text/html", true).paths[0], "h.example/a.js.html");
    assert.equal(of("https://h.example/a", "image/png", true).paths[0], "h.example/a.png");
  });

  test("10: the short-name rule looks at the stem with its query", () => {
    assert.equal(plain("a?~1"), "a@~1_.html");
    assert.equal(plain("abcdefgh?~1"), "abcdefgh@~1.html");
  });

  test("11: a folder that leaves 60 code units is kept, one that leaves 59 is not", () => {
    const at = (length: number): string => of(`https://h.example/${"d".repeat(length)}/${"e".repeat(190)}`).paths[0] as string;
    // 240 - (9 + 1 + 169) - 1 = 60
    assert.match(at(169), /^h\.example\/d{169}\/e+~[0-9a-f]{12}\.html$/);
    assert.equal(at(169).length, 240);
    assert.match(at(170), /^h\.example\/_long\/e+~[0-9a-f]{12}\.html$/);
  });

  test("11: a stem is cut between code points, not inside a surrogate pair", () => {
    const [path] = of(`https://h.example/${encoded("👻".repeat(60))}`).paths as [string];
    assert.match(path, /^h\.example\/(?:👻)+~[0-9a-f]{12}\.html$/u);
    assert.ok(path.isWellFormed());
  });
});

describe("the rank", () => {
  const beats = (winner: string, loser: string): void => {
    const [a, b] = [of(`https://${winner}`).rank, of(`https://${loser}`).rank];
    assert.equal(outranks(a, b), true, `${winner} beats ${loser}`);
    assert.equal(outranks(b, a), false, `${loser} does not beat ${winner}`);
  };

  test("a path that ends in / and has no query comes first", () => {
    beats("h.example/", "h.example/index.html");
    beats("h.example/a/", "h.example/z.html");
    beats("h.example/index.html", "h.example/?a");
    beats("h.example/", "h.example/?");
  });

  test("then a URL that is its plain path spelled out", () => {
    beats("h.example/a.html", "h.example/b");
    beats("h.example/a%20b.html", "h.example/z:z.html");
    beats("h.example/docs/", "h.example/Docs/");
  });

  test("then the greater naming id, compared as bytes", () => {
    beats("h.example/b.html", "h.example/a.html");
    beats("h.example/logo.html", "h.example/Logo.html");
    beats("h.example/ab.html", "h.example/a.html");
  });

  test("a URL ties with nothing but itself", () => {
    const { rank } = of("https://h.example/a");
    assert.equal(outranks(rank, rank), false);
  });
});
