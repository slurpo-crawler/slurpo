// The scenario of the HTTP client (docs/spec/engine.md, section 4.1): answers
// that are hard to receive. The paths:
//
//   /encoding/<name>   ENCODING_TEXT under a Content-Encoding; see ENCODINGS
//   /cut/<name>        a body that ends early:
//                        length    fewer bytes than Content-Length says
//                        chunked   no last chunk
//                        reset     the connection is reset in the middle
//                        <coding>  gzip, deflate or br data that stops in the
//                                  middle, in a complete HTTP body
//   /slow/headers      never answers
//   /slow/body         sends the headers and one piece, and then nothing
//   /slow/steady       ?pieces=<n>&gap=<ms>: keeps sending, one piece per gap
//   /raw/not-http      bytes that are not HTTP
//   /raw/headers       ?bytes=<n>: an answer whose headers are that large
//   /raw/close         closes the connection without an answer
//   /raw/early-hints   a 103 before the 200
//   /location/<name>   a 302 with the Location of LOCATIONS
//   /status/<number>   a short answer with that status
//   /empty/<number>    an answer with that status, Content-Encoding: gzip and no body
//   /large             ?bytes=<n>: that many bytes, sent as fast as they are
//                      taken. The setting `onSent` is a function that is told
//                      how many the system has accepted so far.
//   /bomb              ?bytes=<n>: that many zeros, in gzip
//   /cookies           two Set-Cookie lines, and X-Robots-Tag twice
//   /headers           the headers of the request as they were sent, as JSON

import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { brotliCompressSync, constants, createGzip, deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import type { ScenarioModule } from "../../server.ts";

/** The text behind every `/encoding/` path: long enough for several pieces, and not one repeated letter. */
export const ENCODING_TEXT = Array.from({ length: 4000 }, (_, i) => `Line ${i}: ${(i * 2654435761) % 4294967296} äöü €\n`).join("");
const TEXT = Buffer.from(ENCODING_TEXT);

const gzip = (bytes: Buffer): Buffer => gzipSync(bytes);
// Level 5 of 11: the highest takes a tenth of a second, and nothing here depends on the size.
const brotli = (bytes: Buffer): Buffer => brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });

/** The `Content-Encoding` and the body of each `/encoding/` path. */
const ENCODINGS: Record<string, { header: string | string[] | null; body: () => Buffer }> = {
  none: { header: null, body: () => TEXT },
  identity: { header: "identity", body: () => TEXT },
  gzip: { header: "gzip", body: () => gzip(TEXT) },
  "x-gzip": { header: "x-gzip", body: () => gzip(TEXT) },
  "upper-case": { header: "GZIP", body: () => gzip(TEXT) },
  "gzip-two-members": { header: "gzip", body: () => Buffer.concat([gzip(TEXT.subarray(0, 1000)), gzip(TEXT.subarray(1000))]) },
  deflate: { header: "deflate", body: () => deflateSync(TEXT) },
  "deflate-raw": { header: "deflate", body: () => deflateRawSync(TEXT) },
  br: { header: "br", body: () => brotli(TEXT) },
  "gzip-then-br": { header: "gzip, br", body: () => brotli(gzip(TEXT)) },
  "deflate-then-gzip": { header: ["deflate", "gzip"], body: () => gzip(deflateRawSync(TEXT)) },
  "deflate-and-more": { header: "deflate", body: () => Buffer.concat([deflateSync(TEXT), Buffer.alloc(200_000, "x")]) },
  // Not asked for, and not what the header says either: the client must not look.
  zstd: { header: "zstd", body: () => TEXT },
  "gzip-then-zstd": { header: "gzip, zstd", body: () => TEXT },
  "not-gzip": { header: "gzip", body: () => TEXT },
  "not-br": { header: "br", body: () => Buffer.alloc(5000, 0xff) },
  "not-deflate": { header: "deflate", body: () => Buffer.alloc(5000, 0xff) },
};

/** The `Location` of each `/location/` path, each byte one character. Null: the header is missing. */
export const LOCATIONS: Record<string, string | null> = {
  relative: "../a/b?c=d",
  absolute: "https://www.http.slurpo.test/x",
  "other-host": "//http.slurpo-other.test/y",
  fragment: "/page#part",
  "utf-8": Buffer.from("/caf\u00e9/\u20ac", "utf8").toString("latin1"),
  "latin-1": "/caf\u00e9",
  credentials: "http://user:pass@http.slurpo.test/",
  "other-scheme": "ftp://http.slurpo.test/file",
  "too-long": `/${"a".repeat(3000)}`,
  empty: "",
  missing: null,
};

function piece(response: ServerResponse, bytes: Buffer | string): Promise<void> {
  return new Promise((resolve) => {
    if (response.destroyed) resolve();
    else response.write(bytes, () => resolve());
  });
}

async function cut(response: ServerResponse, name: string): Promise<boolean> {
  const half = TEXT.subarray(0, TEXT.length / 2);
  if (name === "gzip" || name === "deflate" || name === "br") {
    const packed = (ENCODINGS[name] as { body(): Buffer }).body();
    const part = packed.subarray(0, packed.length / 2);
    response.writeHead(200, { "content-type": "text/plain", "content-encoding": name, "content-length": part.length });
    response.end(part);
    return true;
  }
  if (name !== "length" && name !== "chunked" && name !== "reset") return false;
  response.writeHead(200, { "content-type": "text/plain", ...(name === "chunked" ? {} : { "content-length": TEXT.length }) });
  await piece(response, half);
  if (name === "reset") {
    // Give the first half time to arrive: a reset throws away what the other side has not read.
    await delay(50);
    response.socket?.resetAndDestroy();
  } else {
    response.socket?.end();
  }
  return true;
}

async function slow(response: ServerResponse, name: string, query: URLSearchParams): Promise<boolean> {
  if (name === "headers") return true;
  if (name === "body") {
    response.writeHead(200, { "content-type": "text/plain" });
    await piece(response, "first piece\n");
    return true;
  }
  if (name !== "steady") return false;
  response.writeHead(200, { "content-type": "text/plain" });
  for (let i = 0; i < Number(query.get("pieces")) && !response.destroyed; i++) {
    await piece(response, `piece ${i}\n`);
    await delay(Number(query.get("gap")));
  }
  response.end();
  return true;
}

function raw(response: ServerResponse, name: string, query: URLSearchParams): boolean {
  const socket = response.socket;
  if (socket === null) return true;
  if (name === "not-http") socket.end("220 mail.example ESMTP ready\r\n");
  else if (name === "headers") {
    const lines = Array.from({ length: Math.ceil(Number(query.get("bytes")) / 1000) }, (_, i) => `x-filler-${String(i).padStart(4, "0")}: ${"f".repeat(987)}\r\n`);
    socket.end(`HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n${lines.join("")}\r\nok`);
  } else if (name === "close") socket.destroy();
  else if (name === "early-hints") {
    response.writeEarlyHints({ link: "</a.css>; rel=preload; as=style" });
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("after the hints");
  } else return false;
  return true;
}

async function large(response: ServerResponse, bytes: number, onSent: unknown): Promise<boolean> {
  response.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes });
  const block = Buffer.alloc(65_536, "0123456789abcdef");
  for (let sent = 0; sent < bytes && !response.destroyed; sent += block.length) {
    await piece(response, block.subarray(0, Math.min(block.length, bytes - sent)));
    if (typeof onSent === "function") onSent(sent + block.length);
  }
  response.end();
  return true;
}

function bomb(response: ServerResponse, bytes: number): boolean {
  response.writeHead(200, { "content-type": "application/octet-stream", "content-encoding": "gzip" });
  const packer = createGzip();
  packer.pipe(response);
  response.on("close", () => packer.destroy());
  const block = Buffer.alloc(65_536);
  let sent = 0;
  const more = (): void => {
    while (sent < bytes && !packer.destroyed) {
      sent += block.length;
      if (!packer.write(block)) {
        packer.once("drain", more);
        return;
      }
    }
    if (!packer.destroyed) packer.end();
  };
  more();
  return true;
}

const scenario: ScenarioModule = {
  description: "Answers that are hard to receive: encodings, cut and slow bodies, broken headers",

  async handle(request: IncomingMessage, response, { path, query, settings }) {
    const [, group, name = ""] = path.split("/");
    switch (group) {
      case "encoding": {
        const found = ENCODINGS[name];
        if (found === undefined) return false;
        const body = found.body();
        if (found.header !== null) response.setHeader("content-encoding", found.header);
        response.writeHead(200, { "content-type": "text/plain; charset=utf-8", "content-length": body.length });
        response.end(body);
        return true;
      }
      case "cut":
        return cut(response, name);
      case "slow":
        return slow(response, name, query);
      case "raw":
        return raw(response, name, query);
      case "location": {
        const location = LOCATIONS[name];
        if (location === undefined) return false;
        response.writeHead(302, { "content-type": "text/html", ...(location === null ? {} : { location }) });
        response.end("<p>Moved</p>");
        return true;
      }
      case "status":
        response.writeHead(Number(name), { "content-type": "text/plain" });
        response.end(`status ${name}`);
        return true;
      case "empty":
        response.writeHead(Number(name), { "content-encoding": "gzip", "content-length": 0 });
        response.end();
        return true;
      case "large":
        return large(response, Number(query.get("bytes")), settings.onSent);
      case "bomb":
        return bomb(response, Number(query.get("bytes")));
      case "cookies":
        response.writeHead(200, [
          ["Set-Cookie", "a=1; Path=/"],
          ["X-Robots-Tag", "noindex"],
          ["SET-COOKIE", "b=2; Path=/; Expires=Wed, 01 Jan 2098 00:00:00 GMT"],
          ["x-robots-tag", "slurpo: nofollow"],
          ["Content-Length", "0"],
        ] as never);
        response.end();
        return true;
      case "headers":
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(request.rawHeaders));
        return true;
      default:
        return false;
    }
  },
};

export default scenario;
