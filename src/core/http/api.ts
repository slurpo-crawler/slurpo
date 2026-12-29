// The HTTP client and the logins as their callers see them: the interfaces of
// docs/spec/engine.md, sections 4.1 and 4.2, and the error the client throws.
// There is no behaviour in this file. The client is built in `client.ts`
// (`createHttpClient`) and the logins in `auth.ts` (`createAuth`); the crawl
// imports their types from here, so it can be written and tested against a
// fake of either before the real one exists.
//
// "urls 11" in the comments is section 11 of docs/spec/urls-and-rules.md.

import type { Secret } from "../config/secrets.ts";
import type { Millis } from "../store/api.ts";

// --- The client (engine.md, section 4.1) ------------------------------------

export interface HttpRequest {
  /** Normalised. */
  url: string;
  /** Complete: the client adds only `Host` and `Connection`. */
  headers: Record<string, string>;
  /** The site's `timeout`: the longest wait without progress. */
  timeoutMs: number;
  signal: AbortSignal;
}

export interface HttpAnswer {
  status: number;
  /**
   * The first value of a header, as received, each byte one character
   * (Latin-1). `name` is in lower case. Null when the answer has no such header.
   */
  header(name: string): string | null;
  /** Every line of a header, for `Set-Cookie` and `X-Robots-Tag`. Empty when there is none. */
  headerAll(name: string): string[];
  /**
   * The body after `Transfer-Encoding` and `Content-Encoding` are undone. It
   * must be read to its end or cancelled. Reading it throws `HttpError` when
   * the body is cut short or cannot be decoded.
   */
  body: AsyncIterable<Uint8Array>;
  /** Stops the download. The body of a redirect or an error is cancelled unread. */
  cancel(): void;
}

/** The three request codes a failed request can end in (urls-and-rules.md, section 7). */
export type HttpErrorCode = "timeout" | "network-error" | "tls-error";

/**
 * Thrown by `HttpClient.request`, and by reading `HttpAnswer.body`. The table
 * "Failures" of engine.md, section 4.1, says which failure gives which code.
 *
 * Two things are not an `HttpError`: the caller's signal, which rejects with
 * the signal's reason, and `OfflineGuardError`, which is thrown through.
 */
export class HttpError extends Error {
  readonly code: HttpErrorCode;
  /** The cause in a few words, for the report: the error's own code and message. Never a secret. */
  readonly detail: string;
  /**
   * False when the retry table of urls 11 says the failure is not tried again
   * now, whatever attempts are left: a certificate error, and a
   * `Content-Encoding` that Slurpo did not ask for. True for everything else.
   */
  readonly retry: boolean;

  constructor(code: HttpErrorCode, detail: string, options?: ErrorOptions & { retry?: boolean }) {
    super(`${code}: ${detail}`, options);
    this.name = "HttpError";
    this.code = code;
    this.detail = detail;
    this.retry = options?.retry ?? code !== "tls-error";
  }
}

/** Sends one GET and nothing more. Pacing, retries, redirects, robots and cookies are done by its callers. */
export interface HttpClient {
  /** Resolves when the response headers have arrived. Throws `HttpError`. */
  request(r: HttpRequest): Promise<HttpAnswer>;
  /** Closes every connection. */
  close(): Promise<void>;
}

export interface HttpClientOptions {
  /** `per_host.connections`: a second guard below the pacer. */
  connectionsPerOrigin: number;
}

/** `createHttpClient` of client.ts. */
export type CreateHttpClient = (o: HttpClientOptions) => HttpClient;

// --- Logins (engine.md, section 4.2; urls 11, "Logins") ---------------------

/**
 * What the logins of one run are built from. The command (`ops/mirror.ts`,
 * `ops/get.ts`) makes it at start-up: it resolves every secret reference once,
 * with `resolveSecretString` of config/secrets.ts, so a missing variable or
 * file ends the command with exit code 5 before any request. `auth.ts` gets
 * resolved values only and never reads the environment or a file.
 *
 * Phase 4 adds one more optional field here, for the cookies of a saved
 * browser session.
 */
export interface AuthSettings {
  /**
   * The site's start URLs as written in the project file, normalised. They
   * alone decide which requests get `basic` and `headers`: an anchor that came
   * from a redirect gets nothing (urls 11).
   */
  startUrls: string[];
  /** `auth.basic`, resolved. */
  basic?: { username: Secret; password: Secret };
  /** `auth.headers`, resolved: header name as written to its value. */
  headers?: Record<string, Secret>;
  /** The time, for the expiry of cookies. Default: the machine's. */
  now?: () => Millis;
}

/**
 * A login setting that cannot be sent: a user name that holds `:`, a header
 * value that a header cannot hold, or a header name that is not allowed
 * (engine.md, section 4.2). The command ends with exit code 2. The message
 * names the setting and never a value.
 */
export class AuthSettingsError extends Error {
  /** The key of the project file, for example `auth.basic.username` or `auth.headers.X-Token`. */
  readonly setting: string;

  constructor(setting: string, message: string) {
    super(message);
    this.name = "AuthSettingsError";
    this.setting = setting;
  }
}

/** What reading a `cookies.txt` gave. */
export interface CookiesFileResult {
  /** Cookies now in the jar from this file. Expired ones are dropped and not counted. */
  added: number;
  /** The numbers, from 1, of the lines that have fewer than seven fields. Each gives the note `cookies-file-line`. */
  skippedLines: number[];
}

/**
 * The logins of one run: the headers of `auth.basic` and `auth.headers`, and
 * one cookie jar in memory. Nothing is written to disk in phase 2.
 */
export interface Auth {
  /**
   * Every login header for a request to this normalised URL, complete and
   * ready to be added to the request: `Authorization` and the headers of
   * `auth.headers` when the host rules of urls 11 allow them for this URL, and
   * `Cookie` when the jar has cookies for it. A `Cookie` header from
   * `auth.headers` is joined with the jar's cookies by `; `. Empty when the
   * request gets none.
   *
   * The rule is applied to every request on its own, so a redirect never
   * carries a login to another host. `robots.txt` and sitemaps are asked for
   * with the same call.
   */
  headersFor(url: string): Record<string, string>;
  /** The jar's cookies for this URL as the value of a `Cookie` header, or null. `headersFor` already includes them. */
  cookieHeader(url: string): string | null;
  /**
   * Stores the `Set-Cookie` lines of an answer to this URL, as received
   * (`HttpAnswer.headerAll("set-cookie")`): of every answer, `robots.txt`,
   * redirects and errors included. Returns how many cookies are new or have
   * another value than before, which is what decides the one repeat of a URL
   * that redirects to itself (urls-and-rules.md, section 8).
   */
  storeCookies(url: string, setCookie: string[]): number;
  /**
   * Fills the jar from the text of a Netscape `cookies.txt` (`auth.cookies_file`;
   * the format is in engine.md, section 4.2). The command reads the file and
   * passes its text; a file that cannot be read is the command's exit code 2.
   */
  loadCookiesFile(text: string): CookiesFileResult;
}

/** `createAuth` of auth.ts. Throws `AuthSettingsError`. Every run has one, also a site without a login: the jar is always kept. */
export type CreateAuth = (o: AuthSettings) => Auth;
