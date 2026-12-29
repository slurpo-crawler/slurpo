// A site's settings for the tests of this folder: the defaults of the project
// file, with what a test changes.

import path from "node:path";
import type { SiteSettings } from "../../src/core/site.ts";

export function siteWith(changes: Partial<SiteSettings> = {}): SiteSettings {
  return {
    name: "test",
    startUrls: ["https://example.com/"],
    outputDir: path.resolve("/work/mirrors/test"),
    stateDir: path.resolve("/work/.slurpo"),
    scope: "host",
    assets: "anywhere",
    rules: [],
    maxDepth: null,
    maxFiles: null,
    maxFileSize: null,
    userAgent: "Slurpo/0.1.0",
    connections: 4,
    perHost: { connections: 1, delayMs: 1000, jitter: 0.5 },
    timeoutMs: 60_000,
    attempts: 3,
    robots: "obey",
    nofollow: "obey",
    sitemaps: false,
    ambiguousAsFolder: false,
    auth: null,
    ...changes,
  };
}
