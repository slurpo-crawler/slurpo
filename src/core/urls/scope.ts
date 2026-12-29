// Whether a URL belongs to the site. See docs/spec/urls-and-rules.md, section 6.

import { getDomain } from "tldts";
import type { SiteSettings } from "../site.ts";
import { bareHost, splitUrl } from "./normalise.ts";

/** A URL that defines the scope: a start URL, or the URL its redirects end at. */
export interface Anchor {
  /** Normalised. */
  url: string;
  /** The start URL it came from; the same as `url` for a start URL. */
  start: string;
}

/**
 * The registrable domain of a host name: one label more than its longest
 * public suffix, by both sections of the public suffix list. Null for an IP
 * address, a single label, a public suffix, and a host with a dot at the end.
 * The argument is a host name as a normalised URL holds it, without a port.
 */
export function registrableDomain(host: string): string | null {
  // `tldts` would ignore the dot, but `example.com.` is another host than `example.com`.
  if (host.endsWith(".")) return null;
  return getDomain(host, { allowPrivateDomains: true });
}

/** The folder of a path: up to and including its last `/`. */
function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

/** Whether a normalised URL is in scope of at least one anchor. */
export function inScope(url: string, scope: SiteSettings["scope"], anchors: readonly Anchor[]): boolean {
  if (scope === "any") return true;
  if (scope === "rules-only") return false;
  const it = splitUrl(url);
  return anchors.some((anchor) => {
    const own = splitUrl(anchor.url);
    if (it.port !== own.port) return false;
    if (scope === "subdomains") {
      const domain = registrableDomain(own.host);
      if (domain !== null) return it.host === domain || it.host.endsWith(`.${domain}`);
      // Without a registrable domain, `subdomains` means the same as `host`.
    }
    if (bareHost(it.host) !== bareHost(own.host)) return false;
    if (scope !== "directory") return true;
    const folder = folderOf(own.path);
    return it.path.startsWith(folder) || `${it.path}/` === folder;
  });
}

/**
 * The start URLs for the notice `directory-is-parent`: with `scope: directory`,
 * those whose last segment is not empty and has no dot, such as `/docs`. Their
 * folder is the one above. `suggested` is the spelling with a slash.
 */
export function startsThatMeanTheirParent(scope: SiteSettings["scope"], startUrls: readonly string[]): { url: string; suggested: string }[] {
  if (scope !== "directory") return [];
  return startUrls.flatMap((url) => {
    const { path, query } = splitUrl(url);
    const last = path.slice(folderOf(path).length);
    if (last === "" || last.includes(".")) return [];
    return [{ url, suggested: `${url.slice(0, url.length - query.length)}/${query}` }];
  });
}
