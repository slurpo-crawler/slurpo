import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import type { Project } from "../../src/core/config/project.ts";
import { type SiteSettings, siteSettings } from "../../src/core/site.ts";
import { defaultUserAgent } from "../../src/core/version.ts";
import { loadText } from "../helpers.ts";

describe("siteSettings", () => {
  const from = { name: "docs", projectDir: path.resolve("/work/project"), stateDir: path.resolve("/work/project/.slurpo"), startUrls: ["https://example.com/"] };
  const settings = (project: Project | undefined, name = "docs"): SiteSettings => {
    assert.ok(project, "the project is valid");
    const site = project.resolved.sites[name];
    assert.ok(site);
    return siteSettings(site, { ...from, name });
  };

  test("a site with nothing but start URLs gets the defaults, in engine units", (t) => {
    const { project } = loadText(t, "version: 1\nsites:\n  docs:\n    start_urls: [https://example.com/]\n");
    assert.deepEqual(settings(project), {
      name: "docs",
      startUrls: ["https://example.com/"],
      outputDir: path.resolve("/work/project/mirrors/docs"),
      stateDir: path.resolve("/work/project/.slurpo"),
      scope: "host",
      assets: "anywhere",
      rules: [],
      maxDepth: null,
      maxFiles: null,
      maxFileSize: null,
      userAgent: defaultUserAgent(),
      connections: 4,
      perHost: { connections: 1, delayMs: 1000, jitter: 0.5 },
      timeoutMs: 60_000,
      attempts: 3,
      robots: "obey",
      nofollow: "obey",
      sitemaps: false,
      ambiguousAsFolder: false,
      auth: null,
    } satisfies SiteSettings);
  });

  test("every key is carried over, with durations, sizes, percentages and paths converted", (t) => {
    const { project } = loadText(
      t,
      `version: 1
defaults:
  rules:
    - exclude: { regex: '/logout\\b' }
sites:
  docs:
    start_urls: [https://example.com/docs/]
    output: out/docs
    scope: directory
    assets: in-scope
    rules:
      - include: { prefix: https://cdn.example.com/docs/ }
    max_depth: 0
    limits: { max_files: 500, max_file_size: 20MB }
    user_agent: ExampleBot/1.0
    connections: 8
    per_host: { connections: 2, delay: 250ms, jitter: 0% }
    timeout: 5m
    attempts: 1
    robots: pages-only
    nofollow: ignore
    sitemaps: true
    ambiguous_as_folder: true
`,
    );
    assert.deepEqual(settings(project), {
      name: "docs",
      startUrls: ["https://example.com/"],
      outputDir: path.resolve("/work/project/out/docs"),
      stateDir: path.resolve("/work/project/.slurpo"),
      scope: "directory",
      assets: "in-scope",
      rules: [
        { action: "exclude", regex: "/logout\\b" },
        { action: "include", prefix: "https://cdn.example.com/docs/" },
      ],
      maxDepth: 0,
      maxFiles: 500,
      maxFileSize: 20 * 1024 * 1024,
      userAgent: "ExampleBot/1.0",
      connections: 8,
      perHost: { connections: 2, delayMs: 250, jitter: 0 },
      timeoutMs: 300_000,
      attempts: 1,
      robots: "pages-only",
      nofollow: "ignore",
      sitemaps: true,
      ambiguousAsFolder: true,
      auth: null,
    } satisfies SiteSettings);
  });

  test("the start URLs are the caller's, copied", (t) => {
    const { project } = loadText(t, "version: 1\nsites:\n  docs:\n    start_urls: [https://example.com/]\n");
    const result = settings(project);
    assert.notEqual(result.startUrls, from.startUrls);
    assert.deepEqual(result.startUrls, from.startUrls);
  });

  test("each way of logging in is handed on with its secret strings as written", (t) => {
    const { project } = loadText(
      t,
      `version: 1
sites:
  basic:
    start_urls: [https://example.com/]
    auth:
      basic: { username: reader, password: "\${env:SITE_PASSWORD}" }
  headers:
    start_urls: [https://example.com/]
    auth:
      headers: { X-Token: "Bearer \${env:SITE_TOKEN}" }
  cookies:
    start_urls: [https://example.com/]
    auth:
      cookies_file: secrets/cookies.txt
`,
    );
    assert.deepEqual(settings(project, "basic").auth, { basic: { username: "reader", password: "${env:SITE_PASSWORD}" } });
    assert.deepEqual(settings(project, "headers").auth, { headers: { "X-Token": "Bearer ${env:SITE_TOKEN}" } });
    assert.deepEqual(settings(project, "cookies").auth, { cookiesFile: path.resolve("/work/project/secrets/cookies.txt") });
  });
});
