// Writes the fixtures that are not in UTF-8, so that their bytes are exact:
//
//   node test/extract/make-fixtures.ts
//
// They are committed; run this only after changing something here. The other
// files in fixtures/ are written by hand.
//
// Every page is the same, except for the word in it. In the multi-byte sets
// the word holds characters whose second byte is a backslash or a brace.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The word of each fixture, by the name of its character set. */
export const WORDS: Record<string, string> = {
  "windows-1258": "Tên",
  "windows-1252": "caf\u20ac",
  "iso-8859-2": "łódź",
  "koi8-r": "Привет",
  "x-user-defined": "\uf7e9\uf780",
  shift_jis: "ソマ表",
  big5: "功許",
  gbk: "僜亇",
  gb18030: "僜亇💩",
  "euc-kr": "한글",
  "euc-jp": "日本語",
  "utf-16le": "Tên👻",
  "utf-16be": "Tên👻",
  "iso-2022-jp": "日本語",
};

export const page = (word: string, charset: string): string => `<!doctype html>
<html><head>
<meta charset="${charset}"><title>${word}</title>
<link rel="stylesheet" href="${word}.css" title='${word}'>
<style>p{font-family:"${word}";background:url("${word}.png")} q{background:url(b.png)}</style>
</head><body>
<a href="${word}.html#${word}">${word}</a>
<a title=x href='caf&eacute;-${word}.html'>${word}</a>
<img src = "${word}.gif" srcset="${word}.gif 1x, b.gif 2x">
<div style="font-family:'${word}';background:url('${word}.jpg')">${word}</div>
</body></html>
`;

export const sheet = (word: string, charset: string): string =>
  `@charset "${charset}";\n@import '${word}.css';\np{font-family:"${word}";background:url("${word}.png")}\nq{background:url(b.png)}\n`;

/** Writes a text in a character set, by asking the decoder what every one- and two-byte run means. */
function encode(text: string, charset: string): Buffer {
  if (charset === "utf-16le") return Buffer.from(`\ufeff${text}`, "utf16le");
  if (charset === "utf-16be") return Buffer.from(`\ufeff${text}`, "utf16le").swap16();
  if (charset === "iso-2022-jp") {
    // The two bytes of a character of EUC-JP without their top bits, between the escapes for JIS X 0208 and ASCII.
    return Buffer.concat(
      text.split(/([^\0-\x7f]+)/).map((run, i) =>
        i % 2 === 0 ? Buffer.from(run, "latin1") : Buffer.concat([Buffer.from("\x1b$B"), encode(run, "euc-jp").map((byte) => byte & 0x7f), Buffer.from("\x1b(B")]),
      ),
    );
  }
  const decoder = new TextDecoder(charset);
  const known = new Map<string, number[]>([["💩", [0x94, 0x39, 0xda, 0x33]]]);
  const learn = (bytes: number[]): void => {
    const char = decoder.decode(Uint8Array.from(bytes));
    if ([...char].length === 1 && char !== "\ufffd" && !known.has(char)) known.set(char, bytes);
  };
  for (let byte = 0; byte < 0x100; byte++) learn([byte]);
  for (let first = 0x81; first < 0xff; first++) for (let second = 0x40; second < 0xff; second++) learn([first, second]);
  return Buffer.from(
    [...text].flatMap((char) => {
      const bytes = known.get(char);
      if (bytes === undefined) throw new Error(`${charset} has no ${char}`);
      return bytes;
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [charset, word] of Object.entries(WORDS)) {
    writeFileSync(new URL(`fixtures/${charset}.html`, import.meta.url), encode(page(word, charset), charset));
    writeFileSync(new URL(`fixtures/${charset}.css`, import.meta.url), encode(sheet(word, charset), charset));
  }
}
