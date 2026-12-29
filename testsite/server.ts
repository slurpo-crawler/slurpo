// The local test website. Tests never contact a real site; they crawl this.
// See docs/plan.md, section 9, and docs/spec/engine.md, section 4.7.
//
// A scenario is a folder under testsite/scenarios/:
//   <name>/files/         static files, served as they are
//   <name>/scenario.ts    optional: a description, and code for behaviour
//                         that static files cannot show
//   <name>/project.yaml   the project file a test mirrors the scenario with
//                         (read by test/helpers/, not by this server)
//
// The website listens twice on the loopback address: plain HTTP on one port
// and TLS on another, with the certificate of testsite/tls/. A scenario is
// reachable in three ways:
//
//   http://<name>.slurpo.test/...             at the root of its own host and
//   https://<name>.slurpo.test/...            without a port, which is what
//                                             crawl tests use. The test port
//                                             map of src/core/http/guard.ts
//                                             sends ports 80 and 443 here.
//   http://<name>.slurpo.test:<port>/...      the same host with the real port,
//                                             for a client without the map
//   http://127.0.0.1:<port>/<name>/...        for a person with a browser
//
// More hosts of one scenario are labels in front of it
// (`www.scope.slurpo.test`, `cdn.assets.slurpo.test`), and a host of another
// site is `<name>.slurpo-other.test`. All of them reach the scenario `<name>`,
// which sees the host and the scheme and can answer differently for each.
//
// Service pages (never part of a scenario, never logged), on any host:
//   GET    /_scenarios   the list of scenarios (HTML, or JSON with ?format=json)
//   GET    /_log         every request received so far, as JSON
//   DELETE /_log         forget them
// POST /_control (change pages and the clock between runs) arrives with the
// `update` scenario in phase 3.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import type { AddressInfo, Socket } from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";
import type { TLSSocket } from "node:tls";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TEST_DOMAIN = "slurpo.test";
/** The domain for a host of another site. */
export const TEST_OTHER_DOMAIN = "slurpo-other.test";
export const TEST_DOMAINS: readonly string[] = [TEST_DOMAIN, TEST_OTHER_DOMAIN];
export const DEFAULT_PORT = 4700;
export const DEFAULT_HTTPS_PORT = 4701;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS_DIR = path.join(HERE, "scenarios");
const TLS_DIR = path.join(HERE, "tls");

/** The certificate authority that signed the test website's certificate. `SLURPO_TEST_CA` names this file. */
export const TEST_CA_FILE = path.join(TLS_DIR, "ca.pem");

export interface ScenarioContext {
  /** The scenario's name. */
  scenario: string;
  /** The request path inside the scenario, starting with `/`, without the query. */
  path: string;
  query: URLSearchParams;
  /** The host name the request was sent to, in lower case and without a port: `www.scope.slurpo.test`. */
  host: string;
  /** `https` when the request came in on the TLS port. */
  scheme: "http" | "https";
  /**
   * A place for what the scenario must remember between requests, such as how
   * often a URL was asked. Each test website has its own for each scenario, so
   * a test that starts a new website starts from nothing.
   */
  state: Map<string, unknown>;
  /** What the test passed for this scenario in `StartOptions.settings`, or an empty object. */
  settings: Readonly<Record<string, unknown>>;
}

/** What a scenario's `scenario.ts` exports as default. */
export interface ScenarioModule {
  description: string;
  /**
   * Handles a request before static files are tried. Return true when the
   * response has been sent.
   */
  handle?(request: IncomingMessage, response: ServerResponse, context: ScenarioContext): boolean | Promise<boolean>;
}

interface Scenario extends ScenarioModule {
  name: string;
  filesDir: string;
}

export interface LoggedRequest {
  /** Position in the log, from 1. */
  n: number;
  /** `started`, rounded to whole milliseconds. */
  time: number;
  /** When the request's header had arrived: milliseconds since the test website started, on a clock that never jumps. */
  started: number;
  /** When the last byte of the response was handed to the system, or the connection closed before that. On the same clock. Null while the response is open. */
  ended: number | null;
  method: string;
  /** `https` when the request came in on the TLS port. */
  scheme: "http" | "https";
  /** The Host header, as sent. */
  host: string;
  /** A number per socket, from 1, in the order the sockets were first used. Two requests with the same number shared a connection. */
  connection: number;
  /** The scenario that answered, or null. */
  scenario: string | null;
  /** Path and query inside the scenario. */
  url: string;
  /** 0 until the scenario has ended its response, and for good when the connection closed before that. */
  status: number;
  headers: Record<string, string>;
}

export interface Testsite {
  /** The port of plain HTTP. */
  port: number;
  /** The port of TLS. */
  httpsPort: number;
  /** `http://127.0.0.1:<port>` */
  url: string;
  /**
   * The URL of a scenario on its own host with the real port, for example
   * `http://basic.slurpo.test:<port>/`. Crawl tests use the same URL without
   * the port, through the test port map.
   */
  hostUrl(scenario: string, pathAndQuery?: string): string;
  /** The three variables of the test port map and the test certificate authority, for this website. */
  env: { SLURPO_TEST_HTTP_PORT: string; SLURPO_TEST_HTTPS_PORT: string; SLURPO_TEST_CA: string };
  scenarios: string[];
  log: LoggedRequest[];
  close(): Promise<void>;
}

const MEDIA_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".pdf": "application/pdf",
};

async function loadScenarios(): Promise<Map<string, Scenario>> {
  const scenarios = new Map<string, Scenario>();
  for (const entry of readdirSync(SCENARIOS_DIR, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(SCENARIOS_DIR, entry.name);
    const moduleFile = path.join(folder, "scenario.ts");
    let loaded: ScenarioModule = { description: "" };
    if (existsSync(moduleFile)) {
      loaded = ((await import(pathToFileURL(moduleFile).href)) as { default: ScenarioModule }).default;
    }
    scenarios.set(entry.name, { ...loaded, name: entry.name, filesDir: path.join(folder, "files") });
  }
  return scenarios;
}

/** The host name of a `Host` header: lower case, without a port and without a dot at the end. */
export function hostNameOf(hostHeader: string): string {
  return hostHeader
    .toLowerCase()
    .replace(/:\d*$/, "")
    .replace(/\.$/, "");
}

/**
 * The scenario a test host belongs to: the label just before the test domain.
 * `basic.slurpo.test`, `www.basic.slurpo.test` and `basic.slurpo-other.test`
 * all give `basic`. Null for a host that is not under a test domain.
 */
export function scenarioOfHost(hostname: string): string | null {
  for (const domain of TEST_DOMAINS) {
    if (!hostname.endsWith(`.${domain}`)) continue;
    return hostname.slice(0, -domain.length - 1).split(".").pop() ?? null;
  }
  return null;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] as string);
}

function send(response: ServerResponse, status: number, mediaType: string, body: string | Buffer, head = false): void {
  const bytes = typeof body === "string" ? Buffer.from(body) : body;
  response.writeHead(status, { "content-type": mediaType, "content-length": bytes.length, "cache-control": "no-store" });
  response.end(head ? undefined : bytes);
}

/** Serves a static file of a scenario. Returns false when there is none. */
function serveStatic(scenario: Scenario, requestPath: string, response: ServerResponse, head: boolean): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return false;
  }
  if (decoded.includes("\0")) return false;
  const file = path.join(scenario.filesDir, decoded);
  const inside = path.relative(scenario.filesDir, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return false;

  let target = file;
  if (existsSync(target) && statSync(target).isDirectory()) {
    if (!requestPath.endsWith("/")) {
      response.writeHead(301, { location: `${path.posix.basename(requestPath)}/`, "content-length": 0 });
      response.end();
      return true;
    }
    target = path.join(target, "index.html");
  }
  if (!existsSync(target) || !statSync(target).isFile()) return false;
  const mediaType = MEDIA_TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream";
  send(response, 200, mediaType, readFileSync(target), head);
  return true;
}

export interface StartOptions {
  /** The port of plain HTTP. 0 picks a free port, which is what tests use. */
  port?: number;
  /** The port of TLS. 0 picks a free port. */
  httpsPort?: number;
  /** Values for scenarios, by scenario name. A scenario reads its own as `context.settings`. */
  settings?: Record<string, Record<string, unknown>>;
  /**
   * Scenarios that exist only for this website, by name, for a test that needs
   * behaviour no committed scenario has. One with the name of a scenario folder
   * takes its place. `filesDir` is a folder of static files, if it has any.
   */
  scenarios?: Record<string, ScenarioModule & { filesDir?: string }>;
}

function listen(server: http.Server | https.Server, port: number): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    // Loopback only: the test website is never reachable from another machine.
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function closeServer(server: http.Server | https.Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

export async function startTestsite(options: StartOptions = {}): Promise<Testsite> {
  const scenarios = await loadScenarios();
  for (const [name, extra] of Object.entries(options.scenarios ?? {})) {
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(name)) throw new TypeError(`Not a scenario name: ${JSON.stringify(name)}. It must work as a label of a host name.`);
    // A scenario without files gets a folder that does not exist, so nothing is served from disk.
    scenarios.set(name, { ...extra, name, filesDir: extra.filesDir ?? path.join(SCENARIOS_DIR, name, "no-files") });
  }
  const log: LoggedRequest[] = [];
  const startedAt = performance.now();
  /** Milliseconds since the start, to a thousandth. */
  const clock = (): number => Math.round((performance.now() - startedAt) * 1000) / 1000;
  const connections = new WeakMap<Socket, number>();
  let connectionCount = 0;
  const states = new Map<string, Map<string, unknown>>();

  const scenarioList = (): string => {
    const items = [...scenarios.values()]
      .map((scenario) => `    <li><a href="/${scenario.name}/">${scenario.name}</a> ${escapeHtml(scenario.description)}</li>`)
      .join("\n");
    return `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>Slurpo test website</title>\n</head>\n<body>\n  <h1>Slurpo test website</h1>\n  <p>Scenarios:</p>\n  <ul>\n${items}\n  </ul>\n</body>\n</html>\n`;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const started = clock();
    const method = request.method ?? "GET";
    const head = method === "HEAD";
    const host = request.headers.host ?? "";
    const hostname = hostNameOf(host);
    const scheme = (request.socket as Partial<TLSSocket>).encrypted === true ? "https" : "http";
    const url = new URL(request.url ?? "/", "http://placeholder.invalid");
    const hostScenario = scenarioOfHost(hostname);

    // Service pages.
    if (url.pathname === "/_scenarios" || (url.pathname === "/" && hostScenario === null)) {
      if (url.searchParams.get("format") === "json") {
        const list = [...scenarios.values()].map(({ name, description }) => ({ name, description }));
        send(response, 200, "application/json", `${JSON.stringify(list)}\n`, head);
      } else {
        send(response, 200, "text/html; charset=utf-8", scenarioList(), head);
      }
      return;
    }
    if (url.pathname === "/_log") {
      if (method === "DELETE") log.length = 0;
      send(response, 200, "application/json", `${JSON.stringify(log)}\n`, head);
      return;
    }

    // Which scenario, and which path inside it.
    let scenario: Scenario | undefined;
    let inner = url.pathname;
    if (hostScenario !== null) {
      scenario = scenarios.get(hostScenario);
    } else {
      const [, first = "", ...rest] = url.pathname.split("/");
      scenario = scenarios.get(first);
      inner = rest.length === 0 ? "" : `/${rest.join("/")}`;
      if (scenario && inner === "") {
        response.writeHead(301, { location: `/${first}/${url.search}`, "content-length": 0 });
        response.end();
        return;
      }
    }

    let connection = connections.get(request.socket);
    if (connection === undefined) {
      connectionCount += 1;
      connection = connectionCount;
      connections.set(request.socket, connection);
    }
    const entry: LoggedRequest = {
      n: log.length + 1,
      time: Math.round(started),
      started,
      ended: null,
      method,
      scheme,
      host,
      connection,
      scenario: scenario?.name ?? null,
      url: inner + url.search,
      status: 0,
      headers: Object.fromEntries(
        Object.entries(request.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : (value ?? "")]),
      ),
    };
    log.push(entry);
    // "prefinish" comes when the scenario has ended its response, before the
    // last bytes are on their way. So a client that has read the whole response
    // always finds the status in the log.
    response.on("prefinish", () => {
      entry.status = response.statusCode;
    });
    response.on("finish", () => {
      entry.status = response.statusCode;
      entry.ended = clock();
    });
    response.on("close", () => {
      entry.ended ??= clock();
    });

    if (scenario) {
      let state = states.get(scenario.name);
      if (state === undefined) {
        state = new Map();
        states.set(scenario.name, state);
      }
      const context: ScenarioContext = {
        scenario: scenario.name,
        path: inner,
        query: url.searchParams,
        host: hostname,
        scheme,
        state,
        settings: options.settings?.[scenario.name] ?? {},
      };
      if (scenario.handle && (await scenario.handle(request, response, context))) return;
      if ((method === "GET" || head) && serveStatic(scenario, inner, response, head)) return;
    }
    send(response, 404, "text/html; charset=utf-8", "<!doctype html>\n<title>Not found</title>\n<h1>Not found</h1>\n", head);
  };

  const listener = (request: IncomingMessage, response: ServerResponse): void => {
    handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", `Test website error: ${String(error)}\n`);
      else response.destroy();
    });
  };

  const plain = http.createServer(listener);
  const secure = https.createServer(
    { key: readFileSync(path.join(TLS_DIR, "cert-key.pem")), cert: readFileSync(path.join(TLS_DIR, "cert.pem")) },
    listener,
  );

  let port: number;
  let httpsPort: number;
  try {
    port = await listen(plain, options.port ?? 0);
    httpsPort = await listen(secure, options.httpsPort ?? 0);
  } catch (error) {
    await closeServer(plain);
    throw error;
  }

  return {
    port,
    httpsPort,
    url: `http://127.0.0.1:${port}`,
    hostUrl: (scenario, pathAndQuery = "/") => `http://${scenario}.${TEST_DOMAIN}:${port}${pathAndQuery}`,
    env: { SLURPO_TEST_HTTP_PORT: String(port), SLURPO_TEST_HTTPS_PORT: String(httpsPort), SLURPO_TEST_CA: TEST_CA_FILE },
    scenarios: [...scenarios.keys()],
    log,
    close: async () => {
      await Promise.all([closeServer(plain), closeServer(secure)]);
    },
  };
}
