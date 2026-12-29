// Character sets: which one a document is in, the bytes that are read as
// ASCII, and the copy the CSS finder reads. docs/spec/localize.md, sections 3
// and 5 ("Masking").

import { isUtf8 } from "node:buffer";
import { TextDecoder } from "node:util";
import { type DefaultTreeAdapterTypes, html } from "parse5";
import { asciiLower, bomLength, isWhiteSpace, latin1, type Span } from "./places.ts";
import { elementsOf, parseHtml, parserValue } from "./tree.ts";

/** A declaration counts when it starts, or in CSS stands, within this many bytes. */
const DECLARED_WITHIN = 1024;

/** Sets that cannot be read as ASCII. Their documents are converted to UTF-8 before anything reads them. */
const CONVERTED = new Set(["utf-16le", "utf-16be", "iso-2022-jp"]);

/** Sets in which a later byte of a character can be a letter, a backslash or a brace. */
const MASKED = new Set(["shift_jis", "big5", "gbk", "gb18030", "euc-kr"]);

/** Without a pattern: `/ +$/` takes quadratic time on a long run of spaces inside a text. */
function trimWhiteSpace(text: string): string {
  let [start, end] = [0, text.length];
  while (start < end && isWhiteSpace(text[start])) start++;
  while (end > start && isWhiteSpace(text[end - 1])) end--;
  return text.slice(start, end);
}

/** The name of the character set a label stands for, or null when the label is not known. */
export function charsetOfLabel(label: string): string | null {
  try {
    return new TextDecoder(trimWhiteSpace(label)).encoding;
  } catch {
    return null;
  }
}

/**
 * The character set of the working bytes of a document that is stored in
 * `charset`: `utf-8` for the sets that are converted, otherwise the same.
 */
export function workingCharset(charset: string): string {
  return CONVERTED.has(charset) ? "utf-8" : charset;
}

/** Decodes a part of a document. A byte order mark inside it is a character like any other. */
export function decoderOf(charset: string): TextDecoder {
  return new TextDecoder(charset, { ignoreBOM: true });
}

/**
 * Finds the character set of a document. The first of these that names a known
 * one wins: a byte order mark, the `charset` of the `Content-Type` header, the
 * declaration in the document, the last resort. This happens once, when the
 * answer is saved, because the header is not kept.
 */
export function detectCharset(stored: Uint8Array, contentType: string | null, as: "html" | "css"): string {
  if (bomLength(stored) > 0) return "utf-8";
  if (stored[0] === 0xff && stored[1] === 0xfe) return "utf-16le";
  if (stored[0] === 0xfe && stored[1] === 0xff) return "utf-16be";
  return (
    headerCharset(contentType) ??
    (as === "html" ? declaredInPage(stored) : findCssCharsetRule(stored)?.charset) ??
    (isUtf8(stored) ? "utf-8" : "windows-1252")
  );
}

/** The first `charset` parameter counts, also when its label is not known. */
function headerCharset(contentType: string | null): string | null {
  for (const parameter of (contentType ?? "").split(";").slice(1)) {
    const equals = parameter.indexOf("=");
    if (equals < 0 || asciiLower(trimWhiteSpace(parameter.slice(0, equals))) !== "charset") continue;
    const value = trimWhiteSpace(parameter.slice(equals + 1));
    return charsetOfLabel(value.length > 1 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value);
  }
  return null;
}

function declaredInPage(stored: Uint8Array): string | null {
  // A page is parsed to answer this, which costs as much as reading its links.
  // Without the text `<meta` near the start there is no such element.
  if (!/<meta/i.test(latin1(stored.subarray(0, DECLARED_WITHIN + "<meta".length)))) return null;
  return findCharsetMeta(parseHtml(latin1(stored)))?.charset ?? null;
}

/** The `meta` element that declares the character set of a page. */
export interface CharsetMeta {
  element: DefaultTreeAdapterTypes.Element;
  /** The attribute that holds the label. */
  attribute: "charset" | "content";
  /** What the declaration means: the known name of its label, except that `utf-16` in it means `utf-8` and `x-user-defined` means `windows-1252`. */
  charset: string;
}

/**
 * The first `meta` element that starts within the first 1,024 bytes and
 * carries a known label. The tree must be one of working or stored bytes read
 * as Latin-1, without a byte order mark.
 */
export function findCharsetMeta(document: DefaultTreeAdapterTypes.Document): CharsetMeta | null {
  for (const element of elementsOf(document)) {
    if (element.tagName !== "meta" || element.namespaceURI !== html.NS.HTML) continue;
    if ((element.sourceCodeLocation?.startOffset ?? DECLARED_WITHIN) >= DECLARED_WITHIN) continue;
    const label = parserValue(element, "charset");
    const direct = label === undefined ? null : declaredCharset(label);
    if (direct !== null) return { element, attribute: "charset", charset: direct };
    if (asciiLower(parserValue(element, "http-equiv") ?? "") !== "content-type") continue;
    const match = /charset\s*=\s*("[^"]*"|'[^']*'|[^\s;"']+)/i.exec(parserValue(element, "content") ?? "")?.[1];
    const inContent = match === undefined ? null : declaredCharset(match.replace(/^["']|["']$/g, ""));
    if (inContent !== null) return { element, attribute: "content", charset: inContent };
  }
  return null;
}

function declaredCharset(label: string): string | null {
  const charset = charsetOfLabel(label);
  return charset === "x-user-defined" ? "windows-1252" : withoutUtf16(charset);
}

/** A declaration that could be read as ASCII is not in UTF-16, whatever it says. */
function withoutUtf16(charset: string | null): string | null {
  return charset === "utf-16le" || charset === "utf-16be" ? "utf-8" : charset;
}

/** The `@charset "…";` a stylesheet starts with. */
export interface CssCharsetRule {
  /** What the rule means: the known name of its label, except that `utf-16` in it means `utf-8`. */
  charset: string;
  /** The label in the bytes, without its quotes. */
  label: Span;
}

/** The `@charset` rule at the very start of a stylesheet, or null when there is none or its label is not known. */
export function findCssCharsetRule(bytes: Uint8Array): CssCharsetRule | null {
  const match = /^@charset "([^"]*)";/.exec(latin1(bytes.subarray(0, DECLARED_WITHIN)));
  if (!match) return null;
  const label = match[1] as string;
  const charset = withoutUtf16(charsetOfLabel(label));
  const start = '@charset "'.length;
  return charset === null ? null : { charset, label: { start, end: start + label.length } };
}

/**
 * The bytes that the extractor and the localizer read, and their character
 * set. They are the stored bytes themselves, except for UTF-16 and
 * ISO-2022-JP, which are written again as UTF-8 without a byte order mark.
 */
export function workingBytes(stored: Uint8Array, charset: string): { bytes: Uint8Array; charset: string } {
  if (!CONVERTED.has(charset)) return { bytes: stored, charset };
  // The decoder drops one mark. A second one would be a mark of the new bytes.
  const text = new TextDecoder(charset).decode(stored).replace(/^\uFEFF+/, "");
  return { bytes: Buffer.from(text, "utf8"), charset: "utf-8" };
}

/**
 * Reads CSS bytes as Latin-1 for the finder. In five character sets a later
 * byte of a character can be a backslash or a brace, which would end or
 * swallow a string; there, each later byte below 0x80 is given as 0x80. The
 * length stays the same, so every offset is still a byte offset.
 */
export function finderText(bytes: Uint8Array, charset: string): string {
  if (!MASKED.has(charset)) return latin1(bytes);
  const check = characterCheck(charset);
  const copy = Buffer.from(bytes);
  let at = 0;
  while (at < bytes.length) {
    const lead = bytes[at] as number;
    if (lead < 0x80) {
      at++;
      continue;
    }
    const second = bytes[at + 1] ?? 0;
    const length = charset === "gb18030" && second >= 0x30 && second <= 0x39 ? 4 : 2;
    if (at + length > bytes.length || !check(bytes, at, length)) {
      at++;
      continue;
    }
    for (let i = at + 1; i < at + length; i++) if ((bytes[i] as number) < 0x80) copy[i] = 0x80;
    at += length;
  }
  return copy.toString("latin1");
}

type CharacterCheck = (bytes: Uint8Array, at: number, length: number) => boolean;
const checks = new Map<string, CharacterCheck>();

/**
 * Says whether a run of 2 or 4 bytes is one character of the set. Asking the
 * decoder takes about a microsecond, too long for each character of a large
 * file, so its answers are kept: 32 KiB for a set, and 1.5 MiB more for the
 * four-byte characters of gb18030 once one is seen.
 */
function characterCheck(charset: string): CharacterCheck {
  const known = checks.get(charset);
  if (known) return known;
  const decoder = decoderOf(charset);
  const ask = (bytes: Uint8Array, at: number, length: number): boolean => {
    const text = decoder.decode(bytes.subarray(at, at + length));
    return text !== "\uFFFD" && [...text].length === 1;
  };
  const remember = (answers: Uint8Array, index: number, bytes: Uint8Array, at: number, length: number): boolean => {
    if (answers[index] === 0) answers[index] = ask(bytes, at, length) ? 1 : 2;
    return answers[index] === 1;
  };
  const pairs = new Uint8Array(0x80 * 0x100);
  let fours: Uint8Array | null = null;
  const check: CharacterCheck = (bytes, at, length) => {
    const [first, second] = [bytes[at] as number, bytes[at + 1] as number];
    if (length === 2) return remember(pairs, (first - 0x80) * 0x100 + second, bytes, at, 2);
    const [third, fourth] = [bytes[at + 2] as number, bytes[at + 3] as number];
    if (third < 0x80 || fourth < 0x30 || fourth > 0x39) return false;
    fours ??= new Uint8Array(0x80 * 10 * 0x80 * 10);
    return remember(fours, (((first - 0x80) * 10 + second - 0x30) * 0x80 + third - 0x80) * 10 + fourth - 0x30, bytes, at, 4);
  };
  checks.set(charset, check);
  return check;
}
