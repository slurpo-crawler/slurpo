// The local test website. Tests never contact a real site; they crawl this.
// See docs/plan.md, section 9.
//
// A scenario is a folder under testsite/scenarios/:
//   <name>/files/         static files, served as they are
//   <name>/scenario.ts    optional: a description, and code for behaviour
//                         that static files cannot show
//
// A scenario is reachable in two ways:
//   http://127.0.0.1:<port>/<name>/...        for a person with a browser
//   http://<name>.slurpo.test:<port>/...      at the root of its own host,
//                                             which is what crawl tests use
//
// Service pages (never part of a scenario, never logged):
//   GET    /_scenarios   the list of scenarios (HTML, or JSON with ?format=json)
//   GET    /_log         every request received so far, as JSON
//   DELETE /_log         forget them
// POST /_control (change pages and the clock between runs) arrives with the
// `update` scenario in phase 3.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TEST_DOMAIN = "slurpo.test";
export const DEFAULT_PORT = 4700;

const SCENARIOS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "scenarios");

export interface ScenarioContext {
  /** The scenario's name. */
  scenario: string;
  /** The request path inside the scenario, starting with `/`, without the query. */
  path: string;
  query: URLSearchParams;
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
  /** Milliseconds since the test website started. */
  time: number;
  method: string;
  /** The Host header, as sent. */
  host: string;
  /** The scenario that answered, or null. */
  scenario: string | null;
  /** Path and query inside the scenario. */
  url: string;
  status: number;
  headers: Record<string, string>;
}

export interface Testsite {
  port: number;
  /** `http://127.0.0.1:<port>` */
  url: string;
  /** The URL of a scenario on its own host, for example `http://basic.slurpo.test:<port>/`. */
  hostUrl(scenario: string, pathAndQuery?: string): string;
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
  for (const entry of readdirSync(SCENARIOS_DIR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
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
  /** 0 picks a free port, which is what tests use. */
  port?: number;
}

export async function startTestsite(options: StartOptions = {}): Promise<Testsite> {
  const scenarios = await loadScenarios();
  const log: LoggedRequest[] = [];
  const startedAt = Date.now();

  const scenarioList = (): string => {
    const items = [...scenarios.values()]
      .map((scenario) => `    <li><a href="/${scenario.name}/">${scenario.name}</a> ${escapeHtml(scenario.description)}</li>`)
      .join("\n");
    return `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>Slurpo test website</title>\n</head>\n<body>\n  <h1>Slurpo test website</h1>\n  <p>Scenarios:</p>\n  <ul>\n${items}\n  </ul>\n</body>\n</html>\n`;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const method = request.method ?? "GET";
    const head = method === "HEAD";
    const host = request.headers.host ?? "";
    const hostname = host.replace(/:\d+$/, "").toLowerCase();
    const url = new URL(request.url ?? "/", "http://placeholder.invalid");

    // Service pages.
    if (url.pathname === "/_scenarios" || (url.pathname === "/" && !hostname.endsWith(`.${TEST_DOMAIN}`))) {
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
    if (hostname.endsWith(`.${TEST_DOMAIN}`)) {
      scenario = scenarios.get(hostname.slice(0, -TEST_DOMAIN.length - 1).split(".").pop() as string);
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

    const entry: LoggedRequest = {
      n: log.length + 1,
      time: Date.now() - startedAt,
      method,
      host,
      scenario: scenario?.name ?? null,
      url: inner + url.search,
      status: 0,
      headers: Object.fromEntries(
        Object.entries(request.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : (value ?? "")]),
      ),
    };
    log.push(entry);
    response.on("finish", () => {
      entry.status = response.statusCode;
    });

    if (scenario) {
      const context: ScenarioContext = { scenario: scenario.name, path: inner, query: url.searchParams };
      if (scenario.handle && (await scenario.handle(request, response, context))) return;
      if ((method === "GET" || head) && serveStatic(scenario, inner, response, head)) return;
    }
    send(response, 404, "text/html; charset=utf-8", "<!doctype html>\n<title>Not found</title>\n<h1>Not found</h1>\n", head);
  };

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", `Test website error: ${String(error)}\n`);
      else response.destroy();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // Loopback only: the test website is never reachable from another machine.
    server.listen(options.port ?? 0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    port,
    url: `http://127.0.0.1:${port}`,
    hostUrl: (scenario, pathAndQuery = "/") => `http://${scenario}.${TEST_DOMAIN}:${port}${pathAndQuery}`,
    scenarios: [...scenarios.keys()],
    log,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
