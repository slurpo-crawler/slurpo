// The two attribute values that hold a URL among other things: a `srcset`
// list and the `content` of a meta refresh. docs/spec/localize.md, section 4.

import { isWhiteSpace, type Span } from "./places.ts";

/**
 * The URL of every candidate of a `srcset` list, as the HTML standard finds
 * them. Descriptors are not checked: a candidate that a browser would drop for
 * a bad descriptor is still reported.
 */
export function parseSrcset(value: string): Span[] {
  const found: Span[] = [];
  const length = value.length;
  let at = 0;
  for (;;) {
    while (at < length && (isWhiteSpace(value[at]) || value[at] === ",")) at++;
    if (at >= length) return found;
    const start = at;
    while (at < length && !isWhiteSpace(value[at])) at++;
    let end = at;
    if (value[end - 1] === ",") {
      while (value[end - 1] === ",") end--;
    } else {
      // The descriptors. Parentheses do not nest in the standard: the first `)` ends them.
      let inParentheses = false;
      for (; at < length; at++) {
        const char = value[at];
        if (char === "(") inParentheses = true;
        else if (char === ")") inParentheses = false;
        else if (char === "," && !inParentheses) break;
      }
    }
    found.push({ start, end });
  }
}

/** The URL in the `content` of a meta refresh, or null when there is no refresh or it names no URL. */
export function parseRefresh(value: string): Span | null {
  const length = value.length;
  let at = 0;
  const skipWhiteSpace = (): void => {
    while (at < length && isWhiteSpace(value[at])) at++;
  };
  const isDigit = (char: string | undefined): boolean => char !== undefined && char >= "0" && char <= "9";

  // 1 and 2. The time.
  skipWhiteSpace();
  if (!isDigit(value[at]) && value[at] !== ".") return null;
  while (isDigit(value[at]) || value[at] === ".") at++;
  if (at >= length) return null;
  // 3 and 4. What stands between the time and the URL.
  if (value[at] !== ";" && value[at] !== "," && !isWhiteSpace(value[at])) return null;
  skipWhiteSpace();
  if (value[at] === ";" || value[at] === ",") at++;
  skipWhiteSpace();
  // 5. An optional `url=`. Without the `=`, the letters are the start of the URL.
  const prefix = /^url[\t\n\f\r ]*=/i.exec(value.slice(at));
  if (prefix) {
    at += prefix[0].length;
    skipWhiteSpace();
  }
  // 6. The URL, in quotes or not.
  let end = length;
  const quote = value[at];
  if (quote === '"' || quote === "'") {
    at++;
    const close = value.indexOf(quote, at);
    if (close >= 0) end = close;
  }
  return at < end ? { start: at, end } : null;
}
