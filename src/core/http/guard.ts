// The offline guard. Tests must never contact a real site, and this is the
// code that enforces it: when the environment variable SLURPO_TEST_OFFLINE is
// "1" (the test runner always sets it), every request to an address that is
// not on this machine is refused before a connection is made.
//
// The same switch turns on three things for tests, all of them ignored
// without it (docs/spec/engine.md, section 4.1):
//
// - The test host map: names under `slurpo.test` and `slurpo-other.test` go
//   to the loopback address, so the test website can play several hosts of
//   two sites without DNS or hosts-file changes.
// - The test port map: a connection to a test host on port 80 or 443 goes to
//   the port named by SLURPO_TEST_HTTP_PORT or SLURPO_TEST_HTTPS_PORT, still
//   on the loopback address. So a test URL needs no port, and the paths in a
//   mirror are the same on every run.
// - The test certificate authority: the PEM file named by SLURPO_TEST_CA is
//   trusted as well, so the test website can be asked over https.
//
// None of the three can send a request off this machine. The port map only
// chooses a port, and only for a name that `guardedLookup` resolves to
// 127.0.0.1.
//
// The flag and the three variables are read from the process environment
// here, on purpose, and not passed in by callers: no caller can forget the
// guard or switch it off.

import { lookup as dnsLookup } from "node:dns";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { getCACertificates } from "node:tls";

/** Host names at or under this domain belong to the local test website. */
export const TEST_DOMAIN = "slurpo.test";
/** A second domain of the test website, for a host outside the registrable domain `slurpo.test`. */
export const TEST_OTHER_DOMAIN = "slurpo-other.test";
/** Every domain of the test website. */
export const TEST_DOMAINS: readonly string[] = [TEST_DOMAIN, TEST_OTHER_DOMAIN];

export function offlineGuardActive(): boolean {
  return process.env.SLURPO_TEST_OFFLINE === "1";
}

/** True for 127.0.0.0/8, ::1 and their IPv4-mapped IPv6 forms. */
export function isLoopbackAddress(address: string): boolean {
  const text = address.startsWith("[") && address.endsWith("]") ? address.slice(1, -1) : address;
  const version = isIP(text);
  if (version === 4) return text.startsWith("127.");
  if (version === 6) {
    const lower = text.toLowerCase();
    if (lower === "::1" || lower === "0:0:0:0:0:0:0:1") return true;
    const mapped = /^::ffff:(.+)$/.exec(lower);
    if (!mapped) return false;
    const tail = mapped[1] as string;
    if (isIP(tail) === 4) return tail.startsWith("127.");
    return /^7f[0-9a-f]{2}:/.test(tail); // ::ffff:7f00:1
  }
  return false;
}

/** True for a name at or under one of the test domains, in any letter case, with or without a dot at the end. */
export function isTestHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return TEST_DOMAINS.some((domain) => lower === domain || lower.endsWith(`.${domain}`));
}

/** True when a host may be contacted while the guard is active, judged by name alone. */
export function isHostAllowedOffline(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || isTestHost(lower) || isLoopbackAddress(lower);
}

export class OfflineGuardError extends Error {
  readonly target: string;

  constructor(target: string) {
    super(
      `Refused to contact ${target}: SLURPO_TEST_OFFLINE=1 allows only this machine (loopback addresses, *.${TEST_DOMAIN} and *.${TEST_OTHER_DOMAIN}).`,
    );
    this.name = "OfflineGuardError";
    this.target = target;
  }
}

/**
 * Throws OfflineGuardError when the guard is active and the URL's host is not
 * this machine. Call it before any request; `guardedLookup` checks again at
 * connection time.
 */
export function assertUrlAllowed(url: URL | string): void {
  if (!offlineGuardActive()) return;
  const parsed = typeof url === "string" ? new URL(url) : url;
  if (!isHostAllowedOffline(parsed.hostname)) throw new OfflineGuardError(parsed.host);
}

/**
 * The same check for a place that has a host and no URL: the connector of the
 * HTTP client, which must call it before every connection. `guardedLookup` is
 * only asked about names, so a host that is written as an address
 * (`192.0.2.1`, `2001:db8::1`, with or without brackets) is caught here or
 * nowhere.
 */
export function assertHostAllowed(hostname: string): void {
  if (offlineGuardActive() && !isHostAllowedOffline(hostname)) throw new OfflineGuardError(hostname);
}

type LookupAddress = { address: string; family: number };
type LookupCallback = (error: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void;

/**
 * A replacement for the DNS lookup of `node:http`, `node:https` and (from
 * phase 2) undici. With the guard active it sends test hosts to 127.0.0.1 and
 * fails on any answer that is not a loopback address, so a host name that
 * resolves somewhere unexpected is caught too.
 */
export function guardedLookup(hostname: string, options: unknown, callback: LookupCallback): void {
  const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all === true;
  const answer = (addresses: LookupAddress[]): void => {
    const first = addresses[0] as LookupAddress;
    if (wantsAll) callback(null, addresses);
    else callback(null, first.address, first.family);
  };

  if (!offlineGuardActive()) {
    dnsLookup(hostname, { all: true }, (error, addresses) => {
      if (error) callback(error);
      else answer(addresses);
    });
    return;
  }
  if (isTestHost(hostname) || hostname.toLowerCase() === "localhost") {
    answer([{ address: "127.0.0.1", family: 4 }]);
    return;
  }
  if (isLoopbackAddress(hostname)) {
    answer([{ address: hostname, family: isIP(hostname) }]);
    return;
  }
  callback(new OfflineGuardError(hostname) as NodeJS.ErrnoException);
}

/** A port number from an environment variable, or undefined when it is missing or not a port. */
function portFromEnv(name: "SLURPO_TEST_HTTP_PORT" | "SLURPO_TEST_HTTPS_PORT"): number | undefined {
  const text = process.env[name];
  if (text === undefined || !/^[1-9][0-9]{0,4}$/.test(text)) return undefined;
  const port = Number(text);
  return port <= 65535 ? port : undefined;
}

/**
 * The test port map. Returns the port to connect to for a request to
 * `hostname` on `port`: with the guard active, a test host on port 80 goes to
 * SLURPO_TEST_HTTP_PORT and on port 443 to SLURPO_TEST_HTTPS_PORT, when the
 * variable is set. Every other request keeps its port.
 *
 * Only the port of the connection changes. The URL, the `Host` header and the
 * name the certificate is checked against stay as they are, and the address
 * still comes from `guardedLookup`, which gives 127.0.0.1 for a test host.
 */
export function testPort(hostname: string, port: number): number {
  if (!offlineGuardActive() || !isTestHost(hostname)) return port;
  if (port === 80) return portFromEnv("SLURPO_TEST_HTTP_PORT") ?? port;
  if (port === 443) return portFromEnv("SLURPO_TEST_HTTPS_PORT") ?? port;
  return port;
}

let testCa: { file: string; pem: string } | undefined;

/**
 * The certificate authorities to trust, for the `ca` option of a TLS
 * connection. Undefined means Node's defaults, which is the answer whenever
 * the guard is off or SLURPO_TEST_CA is not set. With both, it is Node's
 * defaults and the certificates of that PEM file as well. A file that cannot
 * be read is an error: a test that asked for it must not go on without it.
 */
export function testCertificateAuthorities(): string[] | undefined {
  const file = process.env.SLURPO_TEST_CA;
  if (!offlineGuardActive() || file === undefined || file === "") return undefined;
  if (testCa?.file !== file) testCa = { file, pem: readFileSync(file, "utf8") };
  return [...getCACertificates("default"), testCa.pem];
}
