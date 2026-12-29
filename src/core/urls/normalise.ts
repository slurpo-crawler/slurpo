// The normalised URL: the one string that identifies a URL everywhere. It is
// the database key, the text that rules match, the thing that is fetched only
// once, and what is sent to the server.
//
// `normalise` and `tidy` are the code printed in docs/spec/urls-and-rules.md,
// section 2. A change to either, or to the ten rules listed there, raises
// NORMALISE_VERSION. The bare host and the origin are defined in section 1, the
// readable form in section 5, and reading a `Location` header in section 8.
//
// This file imports nothing but a type. The store imports it for the bare
// host of a URL, so it must stay that way.

import type { Rejection } from "../types.ts";

export type { Rejection };

/** Raised with any change to `normalise`, `tidy` or rules 1 to 10 of urls-and-rules.md, section 2. Part of `links_key`. */
export const NORMALISE_VERSION = 1;
/** Raised with any change to sections 3 to 6 or 9 of urls-and-rules.md that can change a decision. Part of the fingerprint. */
export const URLS_VERSION = 1;

/** The longest normalised URL, in characters. */
export const MAX_URL_LENGTH = 2000;

const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

/**
 * Brings the path or the query of a parsed URL into its one spelling: a `%`
 * without two hex digits becomes `%25`, encoded letters, digits, `-`, `.`, `_`
 * and `~` are decoded, every other `%XX` gets upper-case hex, and everything
 * outside `!` to `~` is encoded as UTF-8.
 */
export function tidy(part: string): string {
  return part
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => {
      const char = String.fromCharCode(Number.parseInt(hex, 16));
      return UNRESERVED.test(char) ? char : `%${hex.toUpperCase()}`;
    })
    .replace(/[^\x21-\x7E]/gu, (char) => encodeURIComponent(char))
    .replace(/\^/g, "%5E");
}

/**
 * Removes what the URL standard removes before it reads a text: C0 controls
 * and spaces at both ends, and tabs and line breaks anywhere. The ends are
 * found with a loop, because a pattern for the end of a text tries every run of
 * spaces inside it, and a page can hold a very long one.
 */
export function trimUrl(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text.charCodeAt(start) <= 0x20) start += 1;
  while (end > start && text.charCodeAt(end - 1) <= 0x20) end -= 1;
  return text.slice(start, end).replace(/[\t\n\r]/g, "");
}

/**
 * Takes a text as it stood in a page, after entities are decoded, and the base
 * URL to resolve it against. Returns the normalised URL or a rejection code.
 * Applying it twice gives the same result as applying it once.
 */
export function normalise(text: string, base?: string): { url: string } | { error: Rejection } {
  const trimmed = trimUrl(text);
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(trimmed)?.[1];
  if (scheme !== undefined && !/^https?$/i.test(scheme)) return { error: "bad-scheme" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    return { error: "bad-url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { error: "bad-scheme" };
  if (parsed.username !== "" || parsed.password !== "") return { error: "credentials" };
  const url = `${parsed.protocol}//${parsed.host}${tidy(parsed.pathname)}${tidy(parsed.search)}`;
  return url.length > MAX_URL_LENGTH ? { error: "too-long" } : { url };
}

/**
 * A host name without one leading `www.`, if what is left still contains a
 * dot: `www.example.com` becomes `example.com`, `www.com` stays. The unit of
 * pacing and of the queue. The argument is a host name without a port, in
 * lower case, as a normalised URL holds it.
 */
export function bareHost(host: string): string {
  if (!host.startsWith("www.")) return host;
  const rest = host.slice(4);
  return rest.includes(".") ? rest : host;
}

/** The parts of a normalised URL. `url` is `scheme://host[:port]` followed by `path` and `query`. */
export interface UrlParts {
  scheme: string;
  /** The host name, without the port. An IPv6 address keeps its brackets. */
  host: string;
  /** "" when the URL has none, which is the default port of its scheme. */
  port: string;
  /** Without the query. */
  path: string;
  /** With its `?`, or "". */
  query: string;
}

/** Splits a normalised URL. Any other text is a TypeError: it is a mistake in the program, not in a page. */
export function splitUrl(url: string): UrlParts {
  const match = /^(https?):\/\/(\[[^\]]*\]|[^/?:]*)(?::([0-9]*))?(?=[/?]|$)([^?]*)(.*)$/.exec(url);
  if (!match) throw new TypeError(`Not a normalised URL: ${url.slice(0, 200)}`);
  const [, scheme = "", host = "", port = "", path = "", query = ""] = match;
  return { scheme, host, port, path, query };
}

/** The bare host of a normalised URL, without the port: `example.com` for `https://www.example.com:8443/a`. */
export function bareHostOf(url: string): string {
  return bareHost(splitUrl(url).host);
}

/**
 * The origin of a normalised URL: scheme, host and port, written without a
 * default port. `https://www.example.com` or `http://example.com:8080`. The
 * unit of `robots.txt`.
 */
export function originOf(url: string): string {
  const { scheme, host, port } = splitUrl(url);
  return port === "" ? `${scheme}://${host}` : `${scheme}://${host}:${port}`;
}

/**
 * The readable form of a normalised URL (urls-and-rules.md, section 5): every
 * run of `%80` to `%FF` that is valid UTF-8 is decoded, and the result is put
 * into NFC. ASCII escapes such as `%20` and `%2F` stay. Rules written with
 * letters outside ASCII are matched against this form. It identifies nothing:
 * two different URLs can have the same readable form.
 */
export function readable(url: string): string {
  return url
    .replace(/(?:%[89A-F][0-9A-F])+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    })
    .normalize("NFC");
}

/**
 * Reads the `Location` header of a redirect (urls-and-rules.md, section 8).
 * `header` is the value as the HTTP client gives it: each byte one character
 * (Latin-1). If the bytes are valid UTF-8 they are read as UTF-8; if not,
 * every byte from 0x80 up is percent-encoded. The result is normalised against
 * the URL that was asked for, which drops the fragment.
 */
export function readLocation(header: string, requestUrl: string): { url: string } | { error: Rejection } {
  let text = header;
  // Only a value that is bytes throughout can be read again as UTF-8.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the test is for bytes, and 0x00 to 0x7F are bytes.
  if (/[\x80-\xFF]/.test(header) && /^[\x00-\xFF]*$/.test(header)) {
    const bytes = Uint8Array.from(header, (char) => char.charCodeAt(0));
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      text = header.replace(/[\x80-\xFF]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    }
  }
  return normalise(text, requestUrl);
}
