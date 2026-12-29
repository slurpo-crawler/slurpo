// The offline guard. Tests must never contact a real site, and this is the
// code that enforces it: when the environment variable SLURPO_TEST_OFFLINE is
// "1" (the test runner always sets it), every request to an address that is
// not on this machine is refused before a connection is made.
//
// The same switch turns on the test host map: names under `slurpo.test` go to
// the loopback address, so the test website can play several hosts without
// DNS or hosts-file changes. See docs/plan.md, section 9.
//
// The flag is read from the process environment here, on purpose, and not
// passed in by callers: no caller can forget it or switch it off.

import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";

/** Host names at or under this domain belong to the local test website. */
export const TEST_DOMAIN = "slurpo.test";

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

export function isTestHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return lower === TEST_DOMAIN || lower.endsWith(`.${TEST_DOMAIN}`);
}

/** True when a host may be contacted while the guard is active, judged by name alone. */
export function isHostAllowedOffline(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || isTestHost(lower) || isLoopbackAddress(lower);
}

export class OfflineGuardError extends Error {
  readonly target: string;

  constructor(target: string) {
    super(`Refused to contact ${target}: SLURPO_TEST_OFFLINE=1 allows only this machine (loopback addresses and *.${TEST_DOMAIN}).`);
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
