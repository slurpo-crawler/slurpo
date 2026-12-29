// The HTTP client (docs/spec/engine.md, section 4.1). It sends one GET and
// hands back the status, the headers and the decoded body as a stream. Pacing,
// retries, redirects, robots and cookies are done by its callers.
//
// Every request ends in exactly one way: its body was read to the end, it
// failed, the caller's signal fired, or the caller cancelled. `send` keeps the
// first of these and gives everything back that the request held: its timer,
// its listener on the signal, its decoder and its connection.

import type { IncomingHttpHeaders } from "node:http";
import type { Socket } from "node:net";
import type { Readable } from "node:stream";
import { Agent, buildConnector } from "undici";
import { type CreateHttpClient, type HttpAnswer, type HttpClient, HttpError, type HttpErrorCode, type HttpRequest } from "./api.ts";
import { decodeBody, parseContentEncoding } from "./decode.ts";
import { assertHostAllowed, assertUrlAllowed, guardedLookup, OfflineGuardError, testCertificateAuthorities, testPort } from "./guard.ts";

/** A connection outlives the gap between two requests, so a paced crawl uses it again. */
const KEEP_ALIVE_MS = 30_000;
/** Large cookie and policy headers. */
const MAX_HEADER_BYTES = 65_536;
/**
 * How long one address of a host may take before the next one is tried as
 * well. Node's 250 ms gives up on a server that is merely far away.
 */
const NEXT_ADDRESS_MS = 1_000;
/** The longest delay a timer can have. Node turns a longer one into 1 ms. */
const MAX_TIMER_MS = 2_147_483_647;

// --- Failures ---------------------------------------------------------------

const TIMEOUT_CODES = new Set(["UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "ETIMEDOUT"]);
/** OpenSSL's names for a certificate that fails verification, except those that `TLS_CODE` matches. */
const CERTIFICATE_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "ERROR_IN_CERT_NOT_BEFORE_FIELD",
  "ERROR_IN_CERT_NOT_AFTER_FIELD",
  "INVALID_CA",
  "INVALID_PURPOSE",
  "PATH_LENGTH_EXCEEDED",
  "HOSTNAME_MISMATCH",
  "EPROTO",
]);
const TLS_CODE = /^(?:CERT_|UNABLE_TO_|ERR_SSL_|ERR_TLS_)/;

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" ? code : "";
}

function messageOf(error: unknown): string {
  // Node reports several addresses that all failed as one error without a message.
  if (error instanceof AggregateError && error.message === "") return error.errors.map(messageOf).join("; ");
  return error instanceof Error ? error.message : String(error);
}

/** Turns any failure of a request into its request code, by the table "Failures" of engine.md, section 4.1. */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const code = codeOf(error);
  let result: HttpErrorCode = "network-error";
  if (TIMEOUT_CODES.has(code)) result = "timeout";
  else if (CERTIFICATE_CODES.has(code) || TLS_CODE.test(code)) result = "tls-error";
  const message = messageOf(error);
  return new HttpError(result, code === "" ? message : `${code}: ${message}`, { cause: error });
}

// --- The connector ----------------------------------------------------------

export interface GuardedConnector {
  connect: buildConnector.connector;
  /** Ends every connection that is still being made. */
  destroy(): void;
}

/**
 * Makes the connections of a client, all of them through the offline guard:
 * the check of the host, the lookup, the test port map and the test
 * certificate authority. Exported for the tests of the guard.
 */
export function createGuardedConnector(): GuardedConnector {
  const ca = testCertificateAuthorities();
  const connecting = new Set<Socket>();
  const open = buildConnector({
    // `buildConnector` offers HTTP/2 to the server unless it is told not to; the agent's own `allowH2` does not reach it.
    allowH2: false,
    // No time limit here: each request has its own timer, which includes the connection.
    timeout: 0,
    lookup: guardedLookup as never,
    autoSelectFamilyAttemptTimeout: NEXT_ADDRESS_MS,
    ...(ca ? { ca } : {}),
  }) as (options: buildConnector.Options, callback: buildConnector.Callback) => Socket;

  const connect = (options: buildConnector.Options, callback: buildConnector.Callback): Socket | undefined => {
    try {
      // Before anything else: `guardedLookup` is not asked about a host that is written as an address.
      assertHostAllowed(options.hostname);
    } catch (error) {
      callback(error as Error, null);
      return undefined;
    }
    const asked = options.port === "" ? (options.protocol === "https:" ? 443 : 80) : Number(options.port);
    const socket = open({ ...options, port: String(testPort(options.hostname, asked)) }, (...result) => {
      connecting.delete(socket);
      callback(...result);
    });
    connecting.add(socket);
    socket.once("close", () => connecting.delete(socket));
    // undici needs the socket to end a connection that no request waits for any more.
    return socket;
  };

  return {
    connect: connect as buildConnector.connector,
    destroy() {
      for (const socket of connecting) socket.destroy();
      connecting.clear();
    },
  };
}

// --- One request ------------------------------------------------------------

/** The headers as undici took them off the wire: name, value, name, value. Values are Latin-1. */
function readHeaders(raw: readonly string[]): Map<string, string[]> {
  const headers = new Map<string, string[]>();
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const name = (raw[i] as string).toLowerCase();
    const values = headers.get(name);
    if (values === undefined) headers.set(name, [raw[i + 1] as string]);
    else values.push(raw[i + 1] as string);
  }
  return headers;
}

/** A name written in two letter cases is one header: the later value takes the place of the earlier. */
function requestHeaders(headers: Record<string, string>): Record<string, string> {
  const byName = new Map<string, [string, string]>();
  for (const [name, value] of Object.entries(headers)) byName.set(name.toLowerCase(), [name, value]);
  return Object.fromEntries(byName.values());
}

async function send(agent: Agent, r: HttpRequest): Promise<{ answer: HttpAnswer; headers: Map<string, string[]> }> {
  const target = new URL(r.url);
  assertUrlAllowed(target);
  r.signal.throwIfAborted();

  const timeoutMs = Math.min(r.timeoutMs, MAX_TIMER_MS);
  // undici is given this signal and not the caller's, so there is one place that ends a request.
  const stopper = new AbortController();
  /** Why nothing more can be read. Set once, by whatever came first. */
  let over: { reason: unknown } | undefined;
  let decoded: AsyncIterator<Uint8Array> | undefined;

  const release = (): void => {
    clearTimeout(timer);
    r.signal.removeEventListener("abort", onAbort);
  };
  const stop = (reason: unknown): void => {
    if (over !== undefined) return;
    over = { reason };
    release();
    // Before the headers this takes the request off the queue, gives up a
    // connection attempt that nobody else waits for, or closes the connection.
    // After them it destroys the body, which closes the connection too, unless
    // the whole body is already here: then it is kept for the next request.
    stopper.abort(new Error("The request was stopped."));
    // Closes the decoders, also when the connection was done with before them.
    decoded?.return?.().catch(() => {});
  };
  const onAbort = (): void => stop(r.signal.reason);
  // One timer from the start of the request to the end of the headers, connection included.
  const timer = setTimeout(() => stop(new HttpError("timeout", `no response headers within ${timeoutMs} ms`)), timeoutMs);
  r.signal.addEventListener("abort", onAbort, { once: true });

  let response: Awaited<ReturnType<Agent["request"]>>;
  try {
    response = await agent.request({
      origin: target.origin,
      path: target.pathname + target.search,
      method: "GET",
      headers: requestHeaders(r.headers),
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
      responseHeaders: "raw",
      signal: stopper.signal,
    });
  } catch (error) {
    release();
    if (over !== undefined) throw (over as { reason: unknown }).reason;
    if (error instanceof OfflineGuardError) throw error;
    throw toHttpError(error);
  }
  clearTimeout(timer);

  const raw: Readable = response.body;
  // The error reaches the caller through `next`. Without a listener, one that comes while nobody reads would end the process.
  raw.on("error", () => {});
  // A body that failed and is never read lets go of the caller's signal as well.
  // One that has arrived in full does not yet: it may still be being unpacked.
  raw.once("close", () => {
    if (raw.errored !== null) release();
  });

  const headers = readHeaders(response.headers as unknown as string[]);
  const encoding = parseContentEncoding(headers.get("content-encoding") ?? []);
  let complete = false;

  const reader: AsyncIterableIterator<Uint8Array> = {
    [Symbol.asyncIterator]: () => reader,
    async next() {
      if (complete) return { done: true, value: undefined };
      try {
        if (over !== undefined) throw over.reason;
        // Said here and not by `request`, so that a redirect or an error with such a header is still an answer.
        if ("unknown" in encoding) {
          throw new HttpError("network-error", `Content-Encoding ${JSON.stringify(encoding.unknown)} was not asked for`, { retry: false });
        }
        decoded ??= decodeBody(raw, encoding.codings)[Symbol.asyncIterator]();
        const next = await decoded.next();
        // Stopped while the last piece was on its way: it does not count as read.
        if (over !== undefined) throw (over as { reason: unknown }).reason;
        if (next.done === true) {
          complete = true;
          release();
          return { done: true, value: undefined };
        }
        return next;
      } catch (error) {
        const reason = over === undefined ? toHttpError(error) : over.reason;
        stop(reason);
        throw reason;
      }
    },
    async return() {
      cancel();
      // Everything it could wait for is destroyed, so this ends soon.
      await decoded?.return?.().catch(() => {});
      return { done: true, value: undefined };
    },
  };
  /** A reader that goes on after this gets an error and not an end, so a part of a body never passes for the whole. */
  const cancel = (): void => {
    if (!complete) stop(new DOMException("The body was cancelled.", "AbortError"));
  };

  return {
    headers,
    answer: {
      status: response.statusCode,
      header: (name) => headers.get(name)?.[0] ?? null,
      headerAll: (name) => [...(headers.get(name) ?? [])],
      body: reader,
      cancel,
    },
  };
}

// --- The client -------------------------------------------------------------

function open(connections: number): { agent: Agent; close(): Promise<void> } {
  const connector = createGuardedConnector();
  const agent = new Agent({
    allowH2: false,
    pipelining: 1,
    connections,
    keepAliveTimeout: KEEP_ALIVE_MS,
    maxHeaderSize: MAX_HEADER_BYTES,
    connect: connector.connect,
  });
  let closed: Promise<void> | undefined;
  return {
    agent,
    close() {
      if (closed === undefined) {
        closed = agent.destroy();
        // undici waits for a connection that is still being made, and would only then close it.
        connector.destroy();
      }
      return closed;
    },
  };
}

/**
 * The HTTP client of one site. `close` ends everything at once: a request or a
 * body that is still open fails with `network-error`.
 */
export const createHttpClient: CreateHttpClient = ({ connectionsPerOrigin }): HttpClient => {
  const { agent, close } = open(connectionsPerOrigin);
  return {
    request: async (r) => (await send(agent, r)).answer,
    close,
  };
};

// --- Phase 1's helper -------------------------------------------------------

export interface HttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface GetOptions {
  headers?: Record<string, string>;
  /** Default: 60 seconds. */
  timeoutMs?: number;
}

/**
 * Fetches one URL with a client of its own and collects the body. Only the
 * tests of the test website still use it; the crawl uses `createHttpClient`.
 */
export async function httpGet(url: string | URL, options: GetOptions = {}): Promise<HttpResponse> {
  const { agent, close } = open(1);
  try {
    const { answer, headers } = await send(agent, {
      url: String(url),
      headers: options.headers ?? {},
      timeoutMs: options.timeoutMs ?? 60_000,
      signal: new AbortController().signal,
    });
    const chunks: Uint8Array[] = [];
    for await (const chunk of answer.body) chunks.push(chunk);
    return {
      status: answer.status,
      headers: Object.fromEntries([...headers].map(([name, values]) => [name, name === "set-cookie" ? values : values.join(", ")])),
      body: Buffer.concat(chunks),
    };
  } finally {
    await close();
  }
}
