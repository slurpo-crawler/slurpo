// A resolved site in the units the engine works in: milliseconds, bytes,
// fractions and absolute folders, where the project file has `1s`, `50MB`,
// `50%` and paths relative to the project.
//
// See docs/spec/engine.md, section 1 ("Shared types"), and section 3.1,
// step 2, for who builds one.

import path from "node:path";
import type { ResolvedSite } from "./config/resolve.ts";
import { parseDuration, parsePercent, parseSize } from "./config/values.ts";

export interface SiteRule {
  action: "include" | "exclude";
  /** Exactly one of `prefix` and `regex` is set. */
  prefix?: string;
  regex?: string;
}

export interface SiteAuth {
  /** Secret strings as written in the project file, not resolved. */
  basic?: { username: string; password: string };
  /** Header name to a secret string, not resolved. */
  headers?: Record<string, string>;
  /** An absolute path. */
  cookiesFile?: string;
}

export interface SiteSettings {
  /** The name under `sites:`. */
  name: string;
  /** Normalised (urls-and-rules.md, section 2), without repeats, in the order written. */
  startUrls: string[];
  /** The mirror folder, as an absolute path. */
  outputDir: string;
  /** The state folder (`.slurpo` unless moved), as an absolute path. */
  stateDir: string;
  scope: "host" | "subdomains" | "directory" | "any" | "rules-only";
  assets: "in-scope" | "anywhere";
  /** One list after merging, read top to bottom. A rule's number is its index plus 1. */
  rules: SiteRule[];
  maxDepth: number | null;
  /** `limits.max_files` of the project file. `--max-files` is passed to the crawl beside the settings. */
  maxFiles: number | null;
  /** In bytes. */
  maxFileSize: number | null;
  userAgent: string;
  /** Open requests across the whole site. */
  connections: number;
  /** `jitter` is a fraction from 0 to 1. */
  perHost: { connections: number; delayMs: number; jitter: number };
  timeoutMs: number;
  /** Tries per URL, counting the first. */
  attempts: number;
  robots: "obey" | "pages-only" | "ignore";
  nofollow: "obey" | "ignore";
  sitemaps: boolean;
  ambiguousAsFolder: boolean;
  auth: SiteAuth | null;
}

export interface SiteSettingsSources {
  /** The name under `sites:`. */
  name: string;
  /** The project folder, as an absolute path. `output` and `auth.cookies_file` are relative to it. */
  projectDir: string;
  /** The state folder, as an absolute path (`resolveStateDir` in config/project.ts). */
  stateDir: string;
  /** The site's start URLs after `normalise`, without repeats. */
  startUrls: string[];
}

/**
 * Turns a site of the project file, with every layer applied, into engine
 * units. It checks nothing: the caller has normalised the start URLs and has
 * stopped on keys that are not built yet (engine.md, section 3.1, steps 1 and 2).
 */
export function siteSettings(site: ResolvedSite, from: SiteSettingsSources): SiteSettings {
  const rules: SiteRule[] = site.rules.map((rule) => {
    const action = rule.include !== undefined ? "include" : "exclude";
    const matcher = rule.include ?? rule.exclude ?? {};
    return {
      action,
      ...(matcher.prefix !== undefined ? { prefix: matcher.prefix } : {}),
      ...(matcher.regex !== undefined ? { regex: matcher.regex } : {}),
    };
  });

  // The project file allows one way of logging in per site. `auth.session`
  // (phase 4) is not an engine setting, so a site that has only that gets null.
  const login: SiteAuth = {
    ...(site.auth?.basic !== undefined ? { basic: { username: site.auth.basic.username, password: site.auth.basic.password } } : {}),
    ...(site.auth?.headers !== undefined ? { headers: { ...site.auth.headers } } : {}),
    ...(site.auth?.cookies_file !== undefined ? { cookiesFile: path.resolve(from.projectDir, site.auth.cookies_file) } : {}),
  };
  const auth = Object.keys(login).length === 0 ? null : login;

  return {
    name: from.name,
    startUrls: [...from.startUrls],
    outputDir: path.resolve(from.projectDir, site.output),
    stateDir: from.stateDir,
    scope: site.scope,
    assets: site.assets,
    rules,
    maxDepth: site.max_depth ?? null,
    maxFiles: site.limits.max_files ?? null,
    maxFileSize: site.limits.max_file_size === undefined ? null : parseSize(site.limits.max_file_size),
    userAgent: site.user_agent,
    connections: site.connections,
    perHost: {
      connections: site.per_host.connections,
      delayMs: parseDuration(site.per_host.delay),
      jitter: parsePercent(site.per_host.jitter),
    },
    timeoutMs: parseDuration(site.timeout),
    attempts: site.attempts,
    robots: site.robots,
    nofollow: site.nofollow,
    sitemaps: site.sitemaps,
    ambiguousAsFolder: site.ambiguous_as_folder,
    auth,
  };
}
