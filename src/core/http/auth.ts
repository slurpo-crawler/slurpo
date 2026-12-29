// The logins of one run, and the other request header that depends on where a
// request goes, `Referer`. The rules are in docs/spec/urls-and-rules.md,
// section 11 ("Headers", "Logins"), and docs/spec/engine.md, section 4.2.
//
// This file is given resolved secrets and resolves nothing. It reads no file
// and no environment, and no message it makes holds a value.

import { isIP } from "node:net";
import { Cookie, CookieJar } from "tough-cookie";
import { bareHostOf, originOf } from "../urls/normalise.ts";
import { type Auth, AuthSettingsError, type CreateAuth } from "./api.ts";

// --- Headers ----------------------------------------------------------------

/**
 * Names that `auth.headers` may not set. The first six are those of engine.md,
 * section 4.2: the client or another setting owns them. The other three belong
 * to the connection as well, and undici refuses to send them.
 */
const RESERVED_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
  "user-agent",
  "keep-alive",
  "upgrade",
  "expect",
]);

/** What is wrong with a header name of `auth.headers`, or null when it can be sent. The command asks this before it resolves a secret. */
export function headerNameProblem(name: string): string | null {
  if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) return "is not a valid header name.";
  if (RESERVED_HEADERS.has(name.toLowerCase())) return "cannot be set here: Slurpo sends this header itself.";
  return null;
}

/** True when a header can hold this value: a tab, and the characters from space to U+00FF except the control characters. */
export function isHeaderValue(value: string): boolean {
  return /^[\t\x20-\x7E\x80-\xFF]*$/.test(value);
}

/**
 * The `Referer` of a request to `to` for a link found on `from`, the page or
 * stylesheet that held it. Both are normalised URLs. Null means that none is
 * sent. `from` is null for start URLs, `robots.txt` and sitemaps.
 */
export function refererFor(from: string | null, to: string): string | null {
  if (from === null) return null;
  if (from.startsWith("https:") && to.startsWith("http:")) return null;
  const origin = originOf(from);
  return origin === originOf(to) ? from : `${origin}/`;
}

// --- Which requests get a login ---------------------------------------------

/** Bare host and port as written in a normalised URL. The port is empty for the default of either scheme. */
function hostAndPort(url: string): string {
  const port = /:([0-9]+)$/.exec(originOf(url))?.[1] ?? "";
  return `${bareHostOf(url)}:${port}`;
}

// --- Cookies ----------------------------------------------------------------

/** Text as the bytes of its UTF-8 form, one character each: the form in which every header value is held. */
function asHeaderBytes(text: string): string {
  return Buffer.from(text, "utf8").toString("latin1");
}

/** One line of a `cookies.txt` as a cookie and the URL that may set it. Null when it has fewer than seven fields. */
function readCookieLine(line: string): { cookie: Cookie; url: string } | null {
  const httpOnly = line.startsWith("#HttpOnly_");
  const fields = (httpOnly ? line.slice("#HttpOnly_".length) : line).split("\t");
  if (fields.length < 7) return null;
  const [domainField, subdomains, path, secureField, expiry, name] = fields as [string, string, string, string, string, string];
  const domain = domainField.trim().replace(/^\./, "").toLowerCase();
  const secure = secureField.toUpperCase() === "TRUE";
  const seconds = Number(expiry);
  const cookie = new Cookie({
    key: asHeaderBytes(name),
    value: asHeaderBytes(fields.slice(6).join("\t")),
    // Without a domain the cookie is for this host alone. An address has no subdomains.
    domain: subdomains.toUpperCase() === "TRUE" && isIP(domain) === 0 ? domain : null,
    path: path.startsWith("/") ? path : "/",
    secure,
    httpOnly,
    expires: seconds === 0 || Number.isNaN(seconds) ? "Infinity" : new Date(seconds * 1000),
  });
  return { cookie, url: `${secure ? "https" : "http"}://${isIP(domain) === 6 ? `[${domain}]` : domain}/` };
}

/** When a cookie ends, in milliseconds since 1970. `Infinity` for a cookie without an end, `NaN` for a date that is none. */
function endOf(cookie: Cookie): number {
  return cookie.expires instanceof Date ? cookie.expires.getTime() : Number.POSITIVE_INFINITY;
}

// --- The logins -------------------------------------------------------------

export const createAuth: CreateAuth = (settings) => {
  const now = settings.now ?? Date.now;

  if (settings.basic?.username.reveal().includes(":")) {
    throw new AuthSettingsError("auth.basic.username", "The user name of auth.basic cannot hold a colon.");
  }
  for (const [name, value] of Object.entries(settings.headers ?? {})) {
    const setting = `auth.headers.${name}`;
    const problem = headerNameProblem(name);
    if (problem !== null) throw new AuthSettingsError(setting, `The header ${JSON.stringify(name)} of auth.headers ${problem}`);
    if (!isHeaderValue(value.reveal())) {
      throw new AuthSettingsError(setting, `The value of ${setting} holds a character that a header cannot hold, such as a line break.`);
    }
  }

  /** Bare host and port of each start URL, and whether every start URL there is https. */
  const loginHosts = new Map<string, { httpsOnly: boolean }>();
  for (const url of settings.startUrls) {
    const key = hostAndPort(url);
    const secure = url.startsWith("https:");
    loginHosts.set(key, { httpsOnly: secure && (loginHosts.get(key)?.httpsOnly ?? true) });
  }
  const getsLogin = (url: string): boolean => {
    const host = loginHosts.get(hostAndPort(url));
    return host !== undefined && (!host.httpsOnly || url.startsWith("https:"));
  };

  const jar = new CookieJar();
  /** The value and the end of every cookie in the jar, to see what an answer changed. */
  const known = new Map<string, { value: string; end: number }>();

  /** Puts a cookie into the jar. Returns its identity and whether it is new or has another value, or null when the cookie rules refuse it or it has expired. */
  const put = (cookie: Cookie, url: string): { id: string; changed: boolean } | null => {
    const time = now();
    // tough-cookie counts Max-Age from the last use of the cookie, so one in use would never expire. An end is fixed here instead.
    if (cookie.maxAge !== null) {
      const { maxAge } = cookie;
      const seconds = typeof maxAge === "number" ? maxAge : maxAge === "Infinity" ? Number.POSITIVE_INFINITY : 0;
      const end = seconds <= 0 ? 0 : time + seconds * 1000;
      // The largest date there is. A cookie that lasts longer has no end.
      cookie.expires = end > 8.64e15 ? "Infinity" : new Date(end);
      cookie.maxAge = null;
    }
    // The jar compares with a decoded path.
    if (cookie.path?.includes("%")) {
      try {
        cookie.path = decodeURI(cookie.path);
      } catch {
        // Not an escaped path after all: it is compared as it is.
      }
    }
    let stored: Cookie | undefined;
    try {
      stored = jar.setCookieSync(cookie, url, { ignoreError: true, now: new Date(time) }) ?? undefined;
    } catch {
      return null;
    }
    if (stored === undefined) return null;
    const id = JSON.stringify([stored.domain, stored.path, stored.key]);
    const before = known.get(id);
    const end = endOf(stored);
    // An answer deletes a cookie by sending it with an end in the past.
    if (end <= time) {
      known.delete(id);
      return null;
    }
    known.set(id, { value: stored.value, end });
    return { id, changed: before === undefined || before.end <= time || before.value !== stored.value };
  };

  const auth: Auth = {
    cookieHeader(url) {
      const time = now();
      // Without `sort` the jar gives them in no order. The usual one is the longest path first, then the oldest.
      const cookies = jar
        .getCookiesSync(url, { expire: false, sort: true })
        .filter((cookie) => !(endOf(cookie) <= time))
        .map((cookie) => cookie.cookieString())
        // One cookie that cannot be sent must not stop every request to its host.
        .filter(isHeaderValue);
      return cookies.length === 0 ? null : cookies.join("; ");
    },

    headersFor(url) {
      const headers: Record<string, string> = {};
      const cookies: string[] = [];
      if (getsLogin(url)) {
        if (settings.basic !== undefined) {
          const pair = `${settings.basic.username.reveal()}:${settings.basic.password.reveal()}`;
          headers.Authorization = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
        }
        for (const [name, value] of Object.entries(settings.headers ?? {})) {
          if (name.toLowerCase() === "cookie") cookies.push(value.reveal());
          else headers[name] = value.reveal();
        }
      }
      const fromJar = auth.cookieHeader(url);
      if (fromJar !== null) cookies.push(fromJar);
      if (cookies.length > 0) headers.Cookie = cookies.join("; ");
      return headers;
    },

    storeCookies(url, setCookie) {
      const changed = new Set<string>();
      for (const line of setCookie) {
        const cookie = Cookie.parse(line);
        const result = cookie === undefined ? null : put(cookie, url);
        if (result?.changed) changed.add(result.id);
      }
      return changed.size;
    },

    loadCookiesFile(text) {
      const added = new Set<string>();
      const skippedLines: number[] = [];
      text
        .replace(/^\uFEFF/, "")
        .split(/\r\n|\n|\r/)
        .forEach((line, index) => {
          if (line.trim() === "" || (line.startsWith("#") && !line.startsWith("#HttpOnly_"))) return;
          const read = readCookieLine(line);
          if (read === null) {
            skippedLines.push(index + 1);
            return;
          }
          const result = put(read.cookie, read.url);
          if (result !== null) added.add(result.id);
        });
      return { added: added.size, skippedLines };
    },
  };
  return auth;
};
