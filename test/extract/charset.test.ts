// Character sets: detection, working bytes and masking.
// docs/spec/localize.md, sections 3 and 5.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { charsetOfLabel, findCharsetMeta, findCssCharsetRule, finderText, workingCharset } from "../../src/core/extract/charset.ts";
import { findCssUrls } from "../../src/core/extract/css.ts";
import { detectCharset, workingBytes } from "../../src/core/extract/extract.ts";
import { parseHtml } from "../../src/core/extract/tree.ts";
import { randomNumbers } from "./read.ts";

const html = (body: string | Buffer, contentType: string | null = null): string => detectCharset(Buffer.from(body as string, "latin1"), contentType, "html");
const css = (body: string | Buffer, contentType: string | null = null): string => detectCharset(Buffer.from(body as string, "latin1"), contentType, "css");

describe("detecting the character set of a page", () => {
  test("step 1: a byte order mark wins over everything", () => {
    const rest = '<meta charset="koi8-r">';
    assert.equal(html(`\xef\xbb\xbf${rest}`, "text/html; charset=koi8-r"), "utf-8");
    assert.equal(html(`\xff\xfe${rest}`, "text/html; charset=koi8-r"), "utf-16le");
    assert.equal(html(`\xfe\xff${rest}`, "text/html; charset=koi8-r"), "utf-16be");
    assert.equal(css('\xef\xbb\xbf@charset "koi8-r";', "text/css; charset=koi8-r"), "utf-8");
  });

  test("step 2: the charset parameter of the header", () => {
    const rows: [header: string | null, charset: string][] = [
      ["text/html; charset=windows-1258", "windows-1258"],
      ['text/html;charset="Shift_JIS"', "shift_jis"],
      ["text/html; a=b;  CharSet = \t LATIN1 ", "windows-1252"],
      ['text/html; charset=" utf-8 "', "utf-8"],
      ["text/html; charset=utf-16", "utf-16le"],
      // The first parameter counts, even when its label is not known. The meta is asked next.
      ["text/html; charset=nonsense; charset=utf-8", "koi8-r"],
      ["text/html; charset=iso-2022-kr", "koi8-r"],
      ["text/html; charset=", "koi8-r"],
      ["text/html; charset", "koi8-r"],
      ["text/html", "koi8-r"],
      ["", "koi8-r"],
      [null, "koi8-r"],
    ];
    for (const [header, charset] of rows) assert.equal(html('<meta charset="koi8-r">', header), charset, String(header));
  });

  test("step 3: the first meta element that carries a known label", () => {
    const rows: [html: string, charset: string][] = [
      ["<META CHARSET=' Windows-1258\n'>", "windows-1258"],
      ['<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">', "windows-1251"],
      ["<meta http-equiv=content-type content=\"text/html; CHARSET = 'big5' ; x\">", "big5"],
      ['<meta http-equiv=content-type content="text/html; charset=&quot;gb2312&quot;">', "gbk"],
      ['<meta http-equiv=content-type content="charset=euc-kr;charset=big5">', "euc-kr"],
      // Not a declaration: no http-equiv, or another one.
      ['<meta content="text/html; charset=windows-1251">', "utf-8"],
      ['<meta http-equiv="x-content-type" content="text/html; charset=windows-1251">', "utf-8"],
      // The first with a known label, not the first.
      ['<meta charset="nonsense"><meta name=a><meta charset="koi8-r"><meta charset="big5">', "koi8-r"],
      ['<meta charset="nonsense" http-equiv="content-type" content="text/html; charset=koi8-r">', "koi8-r"],
      ["<meta charset><meta charset=''><meta charset=koi8-r>", "koi8-r"],
      // Labels that cannot be true.
      ["<meta charset=utf-16>", "utf-8"],
      ["<meta charset=utf-16be>", "utf-8"],
      ["<meta charset=x-user-defined>", "windows-1252"],
      // Found in the tree: not in a comment, a script or a title, but in the body too.
      ["<!--<meta charset=big5>--><script>'<meta charset=big5>'</script><title><meta charset=big5></title><p><meta charset=koi8-r>", "koi8-r"],
    ];
    for (const [text, charset] of rows) assert.equal(html(text), charset, text);
  });

  test("step 3: the element must start within the first 1,024 bytes", () => {
    const at = (offset: number): string => html(`${" ".repeat(offset)}<meta${" ".repeat(2000)}charset=koi8-r>`);
    assert.equal(at(1023), "koi8-r");
    assert.equal(at(1024), "utf-8");
  });

  test("step 4: UTF-8 if the bytes are valid, otherwise windows-1252", () => {
    assert.equal(html(""), "utf-8");
    assert.equal(html("abc"), "utf-8");
    assert.equal(html("caf\xc3\xa9"), "utf-8");
    assert.equal(html("caf\xe9"), "windows-1252");
    assert.equal(html("\xed\xa0\x80"), "windows-1252");
    assert.equal(css("a{b:url(caf\xe9.png)}"), "windows-1252");
    // The test is the one the specification names.
    const random = randomNumbers(4);
    for (let i = 0; i < 3000; i++) {
      const bytes = Buffer.from(Array.from({ length: 1 + Math.floor(random() * 4) }, () => 0x70 + Math.floor(random() * 0x90)));
      if (bytes[0] === 0xfe || bytes[0] === 0xff) continue;
      let valid = true;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        valid = false;
      }
      assert.equal(detectCharset(bytes, null, "html"), valid ? "utf-8" : "windows-1252", bytes.toString("hex"));
    }
  });

  test("a stylesheet has an @charset rule in place of the meta element", () => {
    const rows: [css: string, charset: string][] = [
      ['@charset "windows-1258";', "windows-1258"],
      ['@charset " KOI8-R ";', "koi8-r"],
      ['@charset "utf-16le";', "utf-8"],
      // The bytes must be exactly these.
      ["@charset 'koi8-r';", "utf-8"],
      ['@CHARSET "koi8-r";', "utf-8"],
      ['@charset  "koi8-r";', "utf-8"],
      ['@charset "koi8-r" ;', "utf-8"],
      [' @charset "koi8-r";', "utf-8"],
      ['@charset "nonsense";', "utf-8"],
      ['<meta charset="koi8-r">', "utf-8"],
      [`@charset "koi8-r${" ".repeat(1024 - 18)}";`, "koi8-r"],
      [`@charset "koi8-r${" ".repeat(1024 - 17)}";`, "utf-8"],
    ];
    for (const [text, charset] of rows) assert.equal(css(text), charset, text.slice(0, 40));
    assert.equal(css('@charset "koi8-r";', "text/css; charset=big5"), "big5");
  });

  test("the localizer can find the declaration it must correct", () => {
    const meta = findCharsetMeta(parseHtml('<meta http-equiv=content-type content="text/html; charset=latin1">'));
    assert.deepEqual([meta?.attribute, meta?.charset, meta?.element.tagName], ["content", "windows-1252", "meta"]);
    assert.equal(findCharsetMeta(parseHtml("<meta charset=big5>"))?.attribute, "charset");
    assert.equal(findCharsetMeta(parseHtml("<meta charset=nonsense>")), null);
    const rule = findCssCharsetRule(Buffer.from('@charset "latin1";'));
    assert.deepEqual(rule, { charset: "windows-1252", label: { start: 10, end: 16 } });
  });
});

describe("the character sets of Node", () => {
  test("a label is known when TextDecoder takes it", () => {
    for (const [label, charset] of [["UTF8", "utf-8"], ["\t\n\f\r latin1 ", "windows-1252"], ["x-sjis", "shift_jis"], ["cp1258", "windows-1258"]] as const) assert.equal(charsetOfLabel(label), charset);
    for (const label of ["", "nonsense", "iso-2022-kr", "hz-gb-2312", "\u00a0utf-8"]) assert.equal(charsetOfLabel(label), null, label);
  });

  test("letters, digits and syntax are ASCII in every set that is read as it stands", () => {
    // Splicing rests on this. Three control characters differ in the Shift_JIS of ICU.
    const ascii = `\t\n\f\r\0${Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join("")}`;
    const sets =
      "utf-8 ibm866 iso-8859-2 iso-8859-3 iso-8859-4 iso-8859-5 iso-8859-6 iso-8859-7 iso-8859-8 iso-8859-8-i iso-8859-10 iso-8859-13 iso-8859-14 iso-8859-15 iso-8859-16 koi8-r koi8-u macintosh windows-874 windows-1250 windows-1251 windows-1252 windows-1253 windows-1254 windows-1255 windows-1256 windows-1257 windows-1258 x-mac-cyrillic x-user-defined gbk gb18030 big5 euc-jp shift_jis euc-kr";
    for (const charset of sets.split(" ")) assert.equal(new TextDecoder(charset).decode(Buffer.from(ascii, "latin1")), ascii, charset);
  });

  test("windows-1252 is not Latin-1", () => {
    assert.equal(new TextDecoder("windows-1252").decode(Uint8Array.of(0x80, 0x95, 0xe9)), "€•é");
  });
});

describe("working bytes", () => {
  test("are the stored bytes themselves, a byte order mark included", () => {
    const stored = Buffer.from("\xef\xbb\xbfa\xe9", "latin1");
    for (const charset of ["utf-8", "windows-1258", "euc-jp", "shift_jis", "big5", "gbk", "gb18030", "euc-kr", "x-user-defined"]) {
      const working = workingBytes(stored, charset);
      assert.equal(working.bytes, stored);
      assert.equal(working.charset, charset);
      assert.equal(workingCharset(charset), charset);
    }
  });

  test("are UTF-8 without a byte order mark for UTF-16 and ISO-2022-JP", () => {
    const rows: [charset: string, stored: Buffer, text: string][] = [
      ["utf-16le", Buffer.from("\ufeffTên👻", "utf16le"), "Tên👻"],
      ["utf-16le", Buffer.from("Tên", "utf16le"), "Tên"],
      ["utf-16be", Buffer.from("\ufeffTên", "utf16le").swap16(), "Tên"],
      ["utf-16le", Buffer.from("\ufeff\ufeffa", "utf16le"), "a"],
      ["utf-16le", Buffer.from([0x61, 0x00, 0x00, 0xd8, 0x62]), "a\ufffd"],
      ["iso-2022-jp", Buffer.from("a\x1b$BF|K\\\x1b(Bb", "latin1"), "a日本b"],
    ];
    for (const [charset, stored, text] of rows) {
      const working = workingBytes(stored, charset);
      assert.equal(Buffer.from(working.bytes).toString("utf8"), text);
      assert.equal(working.charset, "utf-8");
      assert.equal(workingCharset(charset), "utf-8");
    }
  });
});

describe("masking", () => {
  test("a backslash inside a character does not hide what follows", () => {
    // `font-family:"ソ"` in Shift_JIS, whose second byte is a backslash.
    const bytes = Buffer.from('a{font-family:"\x83\x5c";b:url(c.png)}d{e:url("f.png")}', "latin1");
    assert.equal(findCssUrls(bytes.toString("latin1")).length, 0);
    assert.equal(findCssUrls(finderText(bytes, "shift_jis")).length, 2);
  });

  test("only the later bytes of a character change, and only below 0x80", () => {
    const mask = (bytes: string, charset: string): string => finderText(Buffer.from(bytes, "latin1"), charset);
    assert.equal(mask("\\\x83\\\\", "shift_jis"), "\\\x83\x80\\");
    assert.equal(mask("\xb1\\", "shift_jis"), "\xb1\\", "a half-width letter is one byte");
    assert.equal(mask("\x83", "shift_jis"), "\x83", "cut short");
    assert.equal(mask("\x83\"", "shift_jis"), "\x83\"", "no character");
    assert.equal(mask("\x94\x39\xda\x33\\", "gb18030"), "\x94\x80\xda\x80\\");
    assert.equal(mask("\x94\x39\xda", "gb18030"), "\x94\x39\xda");
    assert.equal(mask("\x83\\", "windows-1252"), "\x83\\");
    assert.equal(mask("\x83\\", "euc-jp"), "\x83\\");
  });

  test("equals the procedure of the specification, on random bytes", () => {
    const literal = (bytes: Buffer, charset: string): string => {
      const copy = Buffer.from(bytes);
      const decoder = new TextDecoder(charset);
      let i = 0;
      while (i < bytes.length) {
        if ((bytes[i] as number) < 0x80) {
          i += 1;
          continue;
        }
        const next = bytes[i + 1] ?? 0;
        const n = charset === "gb18030" && next >= 0x30 && next <= 0x39 ? 4 : 2;
        const text = i + n <= bytes.length ? decoder.decode(bytes.subarray(i, i + n)) : "";
        if ([...text].length === 1 && text !== "\ufffd") {
          for (let k = i + 1; k < i + n; k++) if ((bytes[k] as number) < 0x80) copy[k] = 0x80;
          i += n;
        } else {
          i += 1;
        }
      }
      return copy.toString("latin1");
    };
    const random = randomNumbers(5);
    for (const charset of ["shift_jis", "big5", "gbk", "gb18030", "euc-kr"]) {
      for (let k = 0; k < 2000; k++) {
        // Half of all bytes are digits or from 0x81 up, so that four-byte characters occur.
        const bytes = Buffer.from(Array.from({ length: 12 }, () => (random() < 0.3 ? 0x30 + Math.floor(random() * 10) : 0x40 + Math.floor(random() * 0xc0))));
        assert.equal(finderText(bytes, charset), literal(bytes, charset), `${charset} ${bytes.toString("hex")}`);
      }
    }
  });
});
