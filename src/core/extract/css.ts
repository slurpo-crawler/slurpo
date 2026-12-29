// Finds every URL in a CSS text. docs/spec/localize.md, section 5.
//
// This uses css-tree's tokeniser and not its parser: the tokeniser never
// fails, and it never skips a declaration it does not understand.

import { ident, string, tokenize, tokenTypes, url } from "css-tree";
import { CODE } from "../types.ts";
import { asciiLower, type Span } from "./places.ts";

/** One URL in a CSS text. The span is the whole url-token, or the string token with its quotes. */
export interface CssUrl extends Span {
  form: "css-bare" | "css-string";
  code: typeof CODE.cssUrl | typeof CODE.cssImport;
}

/** At-rules whose prelude holds a name or a pattern and not a file. */
const SKIPPED_PRELUDES = new Set(["namespace", "document", "-moz-document"]);
const IMAGE_SETS = new Set(["image-set", "-webkit-image-set"]);

/**
 * Walks the tokens once. They are not collected: a large stylesheet has
 * millions, and what must be remembered between two of them is little.
 */
export function findCssUrls(text: string): CssUrl[] {
  const css = prepared(text);
  const found: CssUrl[] = [];
  /** Inside the prelude of one of SKIPPED_PRELUDES. */
  let skipping = false;
  /** Only white space and comments since `@import`. */
  let afterImport = false;
  /** Only white space since `url(`. Holds the code that a string there gets. */
  let afterUrl: CssUrl["code"] | null = null;
  // The stack of open functions and parentheses. Only one question is ever
  // asked of it, whether the innermost is an image-set, so it is kept as its
  // depth and the depths at which an image-set was opened.
  let depth = 0;
  const imageSets: number[] = [];

  tokenize(css, (type, start, end) => {
    if (skipping) {
      if (type !== tokenTypes.Semicolon && type !== tokenTypes.LeftCurlyBracket) return;
      skipping = false;
    }
    if (type === tokenTypes.WhiteSpace) return;
    const importing = afterImport;
    const inUrl = afterUrl;
    afterUrl = null;
    if (type === tokenTypes.Comment) return;
    afterImport = false;
    const code = importing ? CODE.cssImport : CODE.cssUrl;

    switch (type) {
      case tokenTypes.AtKeyword: {
        const name = asciiLower(ident.decode(css.slice(start + 1, end)));
        if (SKIPPED_PRELUDES.has(name)) skipping = true;
        else if (name === "import") afterImport = true;
        break;
      }
      case tokenTypes.Url:
        found.push({ start, end, form: "css-bare", code });
        break;
      case tokenTypes.String:
        if (inUrl !== null) found.push({ start, end, form: "css-string", code: inUrl });
        else if (importing || imageSets.at(-1) === depth) found.push({ start, end, form: "css-string", code });
        break;
      case tokenTypes.Function: {
        const name = asciiLower(ident.decode(css.slice(start, end - 1)));
        depth++;
        if (name === "url") afterUrl = code;
        else if (IMAGE_SETS.has(name)) imageSets.push(depth);
        break;
      }
      case tokenTypes.LeftParenthesis:
        depth++;
        break;
      case tokenTypes.RightParenthesis:
        if (imageSets.at(-1) === depth) imageSets.pop();
        if (depth > 0) depth--;
        break;
    }
  });
  return found;
}

/**
 * What css-tree leaves to its caller, without changing the length. CSS reads a
 * NUL as U+FFFD, where css-tree drops an unquoted URL that holds one. And
 * css-tree skips a byte order mark at the start, which in a `style` element is
 * a character like any other. (In a stylesheet it is gone before this.)
 */
function prepared(text: string): string {
  return text.replaceAll("\0", "\uFFFD").replace(/^[\uFEFF\uFFFE]/, "\uFFFD");
}

/** The URL that a token found by `findCssUrls` stands for. `token` is the whole token, in real characters. As in CSS, every line break in it is a line feed. */
export function cssValue(token: string, form: CssUrl["form"]): string {
  const text = token.replaceAll("\0", "\uFFFD").replace(/\r\n?|\f/g, "\n");
  return form === "css-bare" ? url.decode(text) : string.decode(text);
}
