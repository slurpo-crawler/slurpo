// The shape of the project file, version 1, as Zod schemas.
//
// docs/spec/project-file.md is the specification; this file enforces the part
// of it that concerns one value or one map at a time. Checks that span keys
// (a step naming a site, and so on) are in check.ts. Built-in defaults are in
// resolve.ts and are not applied here, so "written in the file" and
// "defaulted" stay distinguishable.
//
// Every schema is plain data in and the same data out: no transforms. That
// keeps the generated JSON Schema (json-schema.ts) faithful.

import { z } from "zod";
import { describeSecretString, mentionsReference, parseSecretString } from "./secrets.ts";
import {
  checkCron,
  checkHttpUrl,
  checkName,
  checkPath,
  checkPlaceholders,
  checkRegex,
  checkTimeZone,
  DIMENSIONS_PATTERN,
  DURATION_PATTERN,
  ENV_NAME_PATTERN,
  NAME_PATTERN,
  PERCENT_PATTERN,
  RUN_PLACEHOLDERS,
  SIZE_PATTERN,
  TOOL_COMMAND_PLACEHOLDERS,
  TOOL_OUTPUT_PLACEHOLDERS,
} from "./values.ts";

// --- Helpers ----------------------------------------------------------------

/** A string checked by a function that returns a complaint or null. */
function checked(check: (text: string) => string | null) {
  return z.string().superRefine((value, ctx) => {
    const problem = check(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
}

/** Adds the description (and default) that editors show for a key. */
function doc<T extends z.ZodType>(schema: T, description: string, defaultValue?: unknown): T {
  return schema.meta(defaultValue === undefined ? { description } : { description, default: defaultValue }) as T;
}

/** Requires exactly one of the given keys in a map. */
function exactlyOne<T extends z.ZodType>(schema: T, keys: readonly string[]): T {
  return schema
    .superRefine((value, ctx) => {
      if (typeof value !== "object" || value === null) return;
      const present = keys.filter((key) => (value as Record<string, unknown>)[key] !== undefined);
      if (present.length === 0) {
        ctx.addIssue({ code: "custom", message: `Needs one of: ${keys.join(", ")}.` });
      } else if (present.length > 1) {
        ctx.addIssue({
          code: "custom",
          message: `Has ${present.join(" and ")}, but only one of them is allowed.`,
          path: [present[1] as string],
        });
      }
    })
    .meta({ oneOf: keys.map((key) => ({ required: [key] })) }) as T;
}

// --- Value types (spec section 2) -------------------------------------------

const Name = checked(checkName).meta({ pattern: NAME_PATTERN.source });

const Duration = z
  .string()
  .regex(DURATION_PATTERN, "Not a duration. Write a whole number and a unit: 500ms, 30s, 5m, 4h or 7d.");

const DurationOrNever = z
  .string()
  .regex(
    new RegExp(`^(never|${DURATION_PATTERN.source.slice(1, -1)})$`),
    "Not a duration. Write a whole number and a unit (500ms, 30s, 5m, 4h, 7d), or never.",
  );

const Size = z.string().regex(SIZE_PATTERN, "Not a size. Write a whole number and a unit: 512B, 20KB, 50MB or 2GB.");

const Percent = z.string().regex(PERCENT_PATTERN, "Not a percentage. Write a number from 0 to 100 and %, for example 50%.");

const Dimensions = z
  .string()
  .regex(DIMENSIONS_PATTERN, "Not a size in pixels. Write width x height, for example 1280x800.");

const Path = checked((text) => rejectReference(text) ?? checkPath(text));
const RelativePath = checked((text) => rejectReference(text) ?? checkPath(text, { relativeOnly: true }));

const HttpUrl = checked((text) => rejectReference(text) ?? checkHttpUrl(text));

const Regex = checked((text) => {
  const problem = checkRegex(text);
  return problem ? `Not a valid regular expression: ${problem}.` : null;
});

const PositiveInt = z.int().min(1);
const NonNegativeInt = z.int().min(0);

/** Plain strings may not hold `${env:…}`: it would never be expanded there. */
function rejectReference(text: string): string | null {
  return mentionsReference(text)
    ? "Secret references (${env:…}, ${file:…}) are only read in auth, proxy and a routine's env. Here the text would be used as written."
    : null;
}

const PlainString = checked(rejectReference);

/** A string that may hold secret references. */
const SecretString = checked((text) => {
  const parsed = parseSecretString(text);
  return parsed.ok ? null : parsed.error;
});

/** A secret string that is nothing but one reference: a password. */
const SecretReference = checked((text) => {
  const parsed = parseSecretString(text);
  if (!parsed.ok) return parsed.error;
  return describeSecretString(text)?.onlyOneReference
    ? null
    : "A password is never written in the project file. Use one reference: ${env:NAME} or ${file:path}.";
});

/** A secret string that holds at least one reference: a header with a token. */
const SecretWithReference = checked((text) => {
  const parsed = parseSecretString(text);
  if (!parsed.ok) return parsed.error;
  return (describeSecretString(text)?.references ?? 0) > 0
    ? null
    : "Tokens are never written in the project file. Put the secret part in a reference: ${env:NAME} or ${file:path}.";
});

const Matcher = exactlyOne(
  z.strictObject({
    prefix: doc(PlainString.min(1), "Matches a URL that starts with this text.").optional(),
    regex: doc(Regex, "A JavaScript regular expression, searched anywhere in the URL unless anchored.").optional(),
  }),
  ["prefix", "regex"],
);

function argumentList(placeholders: readonly string[]) {
  return z
    .array(
      checked((text) => rejectReference(text) ?? checkPlaceholders(text, placeholders)),
    )
    .min(1);
}

const MediaType = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9!#$&^_.+*-]+$/, "Not a media type. Write it like image/png.");

const HostName = z
  .string()
  .regex(/^(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/, "Not a host name.");

// --- Site settings (spec section 5) -----------------------------------------

const Rule = exactlyOne(
  z.strictObject({
    include: doc(Matcher, "Allow URLs that match.").optional(),
    exclude: doc(Matcher, "Block URLs that match.").optional(),
  }),
  ["include", "exclude"],
);

const Limits = z.strictObject({
  max_files: doc(PositiveInt, "Stop adding files after this many.").optional(),
  max_file_size: doc(Size, "A larger file is skipped.").optional(),
  max_error_rate: doc(Percent, "Above this share of failed URLs the run ends with exit code 3.", "5%").optional(),
  min_file_size: doc(Size, "A smaller file is skipped.").optional(),
  min_image_size: doc(Dimensions, "A smaller image is deleted after download.").optional(),
});

const PerHost = z.strictObject({
  connections: doc(PositiveInt, "Open connections to one host.", 1).optional(),
  delay: doc(Duration, "The gap between requests to one host.", "1s").optional(),
  jitter: doc(Percent, "Random variation added to the delay, as a share of it.", "50%").optional(),
  applies_to: doc(z.array(HostName), "The hosts the delay covers. Default: every host.").optional(),
});

const Tls = z.strictObject({
  ca_file: doc(Path, "An extra certificate authority, in PEM form.").optional(),
  insecure_hosts: doc(z.array(HostName), "Hosts whose certificate may fail verification.").optional(),
});

const Revisit = z.strictObject({
  pages: doc(DurationOrNever, "How old a saved HTML page may get before it is checked again.", "7d").optional(),
  assets: doc(DurationOrNever, "The same for every other file.", "never").optional(),
});

const Naming = z.strictObject({
  content_disposition: doc(z.enum(["ignore", "use"]), "use takes file names from response headers.", "ignore").optional(),
  replace: doc(
    z.array(
      exactlyOne(
        z.strictObject({
          text: PlainString.min(1).optional(),
          regex: Regex.optional(),
          with: PlainString,
        }),
        ["text", "regex"],
      ),
    ),
    "Path rewriting. All matching rows are applied in order.",
  ).optional(),
});

const Render = z.strictObject({
  mode: doc(z.enum(["http", "browser"]), "browser loads pages in a browser and saves them after scripts ran.", "http").optional(),
  only: doc(z.array(Matcher), "With mode: browser, the pages to load in the browser. Default: every page.").optional(),
  viewport: doc(Dimensions, "The browser window size.", "1280x800").optional(),
  save_delay: doc(Duration, "Wait this long after the page loaded before saving.", "0s").optional(),
  script: doc(Path, "A JavaScript file injected into each page.").optional(),
  materialize: doc(z.array(z.enum(["canvas", "blob", "data"])), "Save drawn or in-memory images as files.").optional(),
  scripts: doc(z.enum(["keep", "remove"]), "Whether script elements stay in the saved page.", "keep").optional(),
});

const Auth = exactlyOne(
  z.strictObject({
    basic: doc(
      z.strictObject({
        username: SecretString.min(1),
        password: SecretReference,
      }),
      "For a browser password prompt. The password must be a reference such as ${env:NAME}.",
    ).optional(),
    headers: doc(
      z.record(z.string().regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, "Not a header name."), SecretWithReference),
      "Extra request headers. Each value must contain a reference such as ${env:NAME}.",
    ).optional(),
    cookies_file: doc(Path, "A cookie file in Netscape cookies.txt form.").optional(),
    session: doc(Name, "A browser login captured with `slurpo login <site>`.").optional(),
    check: doc(
      z.strictObject({
        url: HttpUrl,
        status: z.int().min(100).max(599).optional(),
        contains: PlainString.min(1).optional(),
        not_contains: PlainString.min(1).optional(),
      }),
      "How to tell a logged-in answer.",
    ).optional(),
  }),
  ["basic", "headers", "cookies_file", "session"],
);

const Attach = z.strictObject({
  from: doc(Name, "The tool whose results are linked in."),
  as: z.enum(["text-after-image", "text-replaces-image", "alt-text", "audio-player", "link"]),
  position: doc(z.enum(["top", "bottom"]), "Where an audio-player or link goes.", "top").optional(),
});

const FileTypes = z.strictObject({
  mode: doc(z.enum(["allow-all", "allow", "disallow"]), "Whether groups lists what may or may not be saved.", "allow-all").optional(),
  groups: z.array(z.enum(["archives", "audio", "images", "video", "custom"])).optional(),
  custom: doc(z.array(MediaType), "The members of the custom group.").optional(),
  html: doc(z.array(MediaType), "Extra media types read as HTML.").optional(),
  replace: doc(
    z.array(
      exactlyOne(
        z.strictObject({
          prefix: PlainString.min(1).optional(),
          regex: Regex.optional(),
          media_type: MediaType,
        }),
        ["prefix", "regex"],
      ),
    ),
    "Media-type correction by URL. The first matching row wins.",
  ).optional(),
});

const TRANSFORM_ACTIONS = [
  "substitute-early",
  "substitute-late",
  "extract-url",
  "include-url",
  "exclude-url",
  "retry-if-found",
  "retry-if-missing",
] as const;

const Transform = z
  .strictObject({
    action: z.enum(TRANSFORM_ACTIONS),
    regex: Regex,
    with: PlainString.optional(),
  })
  .superRefine((value, ctx) => {
    const substitution = value.action === "substitute-early" || value.action === "substitute-late";
    if (substitution && value.with === undefined) {
      ctx.addIssue({ code: "custom", message: `${value.action} needs "with": the replacement text.` });
    }
    if (!substitution && value.action !== "extract-url" && value.with !== undefined) {
      ctx.addIssue({ code: "custom", message: `${value.action} takes no "with".`, path: ["with"] });
    }
  });

const Hooks = z.strictObject({
  before_analysis: doc(argumentList([]), "A program run for each HTML file before links are read.").optional(),
  after_analysis: doc(argumentList([]), "A program run for each HTML file after links are read.").optional(),
  timeout: doc(Duration, "For one hook call.", "30s").optional(),
});

/** Keys valid in `defaults`, in a preset and in a site. All optional here. */
const siteSettings = {
  scope: doc(z.enum(["host", "subdomains", "directory", "any", "rules-only"]), "Which URLs belong to the site.", "host").optional(),
  assets: doc(
    z.enum(["in-scope", "anywhere"]),
    "anywhere also fetches files a page needs in order to display from outside the scope.",
    "anywhere",
  ).optional(),
  rules: doc(z.array(Rule), "Include and exclude rules, read top to bottom. The first match decides.").optional(),
  max_depth: doc(NonNegativeInt, "The longest chain of links from a start URL. Start URLs are depth 0.").optional(),
  limits: Limits.optional(),
  external_depth: doc(NonNegativeInt, "How many links to follow out of the scope.", 0).optional(),

  user_agent: doc(PlainString.min(1), "The User-Agent header.").optional(),
  connections: doc(PositiveInt, "Open connections across the whole site.", 4).optional(),
  per_host: PerHost.optional(),
  timeout: doc(Duration, "For one request.", "60s").optional(),
  attempts: doc(PositiveInt, "Tries per URL, counting the first.", 3).optional(),
  robots: doc(
    z.enum(["obey", "pages-only", "ignore"]),
    "Whether robots.txt and robots tags are followed. pages-only checks pages and followed links, but not a file fetched only because a page needs it to display.",
    "obey",
  ).optional(),
  nofollow: doc(z.enum(["obey", "ignore"]), 'Whether rel="nofollow" links are skipped.', "obey").optional(),
  proxy: doc(SecretString.min(1), "A proxy URL for this site. May hold secret references.").optional(),
  tls: Tls.optional(),

  refetch: doc(
    z.enum(["never", "always", "if-changed"]),
    "never fetches only missing files; always refetches everything; if-changed uses validators and the revisit ages.",
    "if-changed",
  ).optional(),
  revisit: Revisit.optional(),
  prune: doc(z.boolean(), "Delete local files whose URLs have gone.", false).optional(),
  sitemaps: doc(z.boolean(), "Seed the crawl from the site's sitemaps.", false).optional(),
  ambiguous_as_folder: doc(z.boolean(), "Save a page URL with no extension as name/index.html.", false).optional(),
  modify: doc(z.enum(["localize", "none", "delete-after-analysis"]), "What happens to saved HTML and CSS.", "localize").optional(),
  save_error_pages: doc(z.boolean(), "Keep the body of error answers.", false).optional(),
  log: doc(z.array(z.enum(["errors", "warnings", "summary", "media-types", "history"])), "What goes into the run log.", [
    "errors",
    "warnings",
    "summary",
  ]).optional(),
  naming: Naming.optional(),
  encoding: doc(PlainString.min(1), "A character-set label that overrides detection.").optional(),
  tidy: doc(z.boolean(), "Tidy HTML before localizing.", false).optional(),

  render: Render.optional(),
  auth: Auth.optional(),

  attach: doc(z.array(Attach), "Links tool results into pages when localizing.").optional(),
  file_types: FileTypes.optional(),
  transforms: z.array(Transform).optional(),
  hooks: Hooks.optional(),
  scan: doc(z.array(z.enum(["comments", "pdf"])), "Extra places to look for links.").optional(),
  scan_attributes: doc(
    z.array(z.string().regex(/^[A-Za-z_:][A-Za-z0-9_:.-]*$/, "Not an attribute name.")),
    "Extra HTML attributes that hold URLs.",
  ).optional(),
};

const StartUrl = checked((text) => {
  const reference = rejectReference(text);
  if (reference) return reference;
  if (text.startsWith("file:")) {
    const rest = text.slice("file:".length);
    if (rest.startsWith("//")) return "Write file: followed by a path, for example file:links.html.";
    return checkPath(rest);
  }
  return checkHttpUrl(text);
});

export const SiteDefaultsSchema = z.strictObject(siteSettings);

export const SiteSchema = z.strictObject({
  use: doc(z.array(Name), "Presets to apply, in this order.").optional(),
  start_urls: doc(z.array(StartUrl).min(1), "Where the crawl starts."),
  output: doc(Path, "The folder of the browsable copy. Default: mirrors/<site name>.").optional(),
  ...siteSettings,
});

/**
 * The order keys are printed in by `config show --resolved`: the order they
 * are declared in above. "" is the site itself; the others are its maps.
 */
export const SITE_KEY_ORDER: Readonly<Record<string, readonly string[]>> = {
  "": Object.keys(SiteSchema.shape),
  limits: Object.keys(Limits.shape),
  per_host: Object.keys(PerHost.shape),
  tls: Object.keys(Tls.shape),
  revisit: Object.keys(Revisit.shape),
  naming: Object.keys(Naming.shape),
  render: Object.keys(Render.shape),
  file_types: Object.keys(FileTypes.shape),
  hooks: Object.keys(Hooks.shape),
};

// --- Tools (spec section 7) -------------------------------------------------

const Select = z.strictObject({
  media_type: z.array(MediaType).min(1).optional(),
  path: doc(
    z.union([PlainString.min(1), z.array(PlainString.min(1)).min(1)], "Expected a glob or a list of globs."),
    "A glob, or a list of globs, matched against the file's path relative to the input folder.",
  ).optional(),
  url: doc(Regex, "Matched against the file's source URL.").optional(),
  min_size: Size.optional(),
  max_size: Size.optional(),
});

export const ToolSchema = z
  .strictObject({
    command: doc(argumentList(TOOL_COMMAND_PLACEHOLDERS), "The program and its arguments. Never passed to a shell.").optional(),
    builtin: doc(z.enum(["text", "screenshot", "pdf"]), "A tool that ships with Slurpo.").optional(),
    options: doc(
      z.record(z.string().regex(/^[a-z][a-z0-9_]*$/, "Not an option name."), z.union([PlainString, z.number(), z.boolean()])),
      "Settings of a built-in tool.",
    ).optional(),
    version_command: doc(argumentList([]), "Prints the tool's version.").optional(),
    select: doc(Select, "Which files to process. Default: every file of the input.").optional(),
    output: doc(
      checked((text) => rejectReference(text) ?? checkPath(text) ?? checkPlaceholders(text, TOOL_OUTPUT_PLACEHOLDERS)),
      "Where a result goes, relative to derived/<site>/<tool>/. {path} is the input file's path.",
    ),
    mode: doc(z.enum(["each", "batch"]), "One call per file, or one call with a list of files.", "each").optional(),
    concurrency: doc(PositiveInt, "Calls running at once.", 1).optional(),
    timeout: doc(Duration, "For one call.", "5m").optional(),
    max_items: doc(PositiveInt, "Files processed per run.").optional(),
    on_error: doc(z.enum(["fail", "skip"]), "fail ends the step at the first failed file; skip carries on.", "fail").optional(),
  })
  .superRefine((value, ctx) => {
    const hasCommand = value.command !== undefined;
    const hasBuiltin = value.builtin !== undefined;
    if (!hasCommand && !hasBuiltin) {
      ctx.addIssue({ code: "custom", message: "Needs one of: command, builtin." });
    } else if (hasCommand && hasBuiltin) {
      ctx.addIssue({ code: "custom", message: "Has command and builtin, but only one of them is allowed.", path: ["builtin"] });
    }
    if (value.options !== undefined && !hasBuiltin) {
      ctx.addIssue({ code: "custom", message: "options belongs to a built-in tool. This tool has no builtin.", path: ["options"] });
    }
    if (value.version_command !== undefined && !hasCommand) {
      ctx.addIssue({
        code: "custom",
        message: "version_command belongs to a tool with a command. This tool has none.",
        path: ["version_command"],
      });
    }
  })
  .meta({ oneOf: [{ required: ["command"] }, { required: ["builtin"] }] });

// --- Routines (spec section 8) ----------------------------------------------

export const STEP_ACTIONS = ["mirror", "process", "localize", "run", "wait"] as const;

const StepSchema = z
  .strictObject({
    id: doc(Name, "Unique within the routine. Default: step-<n>.").optional(),
    mirror: doc(Name, "Crawl and localize this site.").optional(),
    process: doc(Name, "Run this tool. Needs input.").optional(),
    localize: doc(Name, "Regenerate this site's browsable pages.").optional(),
    run: doc(
      z.union([PlainString.min(1), argumentList(RUN_PLACEHOLDERS)], "Expected a command as a list of arguments, or as one string."),
      "A command: a list of arguments (no shell) or a string (run by sh, or PowerShell on Windows).",
    ).optional(),
    wait: doc(Duration, "Pause for this long.").optional(),
    input: doc(Name, "What a process step works on: an earlier step id, or a site name.").optional(),
    if: doc(
      z
        .string()
        .regex(
          /^(success|failure|always|changed\([a-z0-9][a-z0-9_-]{0,62}\))$/,
          "Expected success, failure, always or changed(<step id>).",
        ),
      "When the step runs.",
    ).optional(),
    timeout: doc(Duration, "For this step.").optional(),
    retry: z
      .strictObject({
        attempts: doc(PositiveInt, "Tries, counting the first.", 1).optional(),
        delay: doc(Duration, "The wait between tries.", "30s").optional(),
      })
      .optional(),
    continue_on_error: doc(z.boolean(), "A failure of this step does not stop the routine.", false).optional(),
    platforms: doc(z.array(z.enum(["linux", "macos", "windows"])).min(1), "The step is skipped on other systems.").optional(),
  })
  .superRefine((value, ctx) => {
    const present = STEP_ACTIONS.filter((key) => value[key] !== undefined);
    if (present.length === 0) {
      ctx.addIssue({ code: "custom", message: `A step needs one of: ${STEP_ACTIONS.join(", ")}.` });
    } else if (present.length > 1) {
      ctx.addIssue({
        code: "custom",
        message: `Has ${present.join(" and ")}, but a step does one thing. Split it into separate steps.`,
        path: [present[1] as string],
      });
    }
    if (value.process !== undefined && value.input === undefined) {
      ctx.addIssue({ code: "custom", message: "A process step needs input: an earlier step id, or a site name." });
    }
    if (value.process === undefined && value.input !== undefined) {
      ctx.addIssue({ code: "custom", message: "input belongs to a process step.", path: ["input"] });
    }
  })
  .meta({ oneOf: STEP_ACTIONS.map((key) => ({ required: [key] })) });

export const RoutineSchema = z.strictObject({
  steps: doc(z.array(StepSchema).min(1), "Run in order. The routine stops at the first failure."),
  finally: doc(z.array(StepSchema), "Always run afterwards, even after a failure.").optional(),
  lock: doc(Name, "Routines that share a lock name never overlap.").optional(),
  lock_wait: doc(Duration, "How long to wait for a held lock before ending with exit code 4.", "0s").optional(),
  timeout: doc(Duration, "For the whole routine.").optional(),
  env: doc(
    z.record(z.string().regex(ENV_NAME_PATTERN, "Not an environment variable name."), SecretString),
    "Extra environment variables for run steps and tools. Values may hold secret references.",
  ).optional(),
});

// --- Schedules (spec section 9) ---------------------------------------------

export const ScheduleSchema = z
  .strictObject({
    routine: doc(Name, "The routine to run."),
    cron: doc(checked(checkCron), "Five fields: minute, hour, day of month, month, day of week.").optional(),
    trigger: doc(z.enum(["login", "startup"]), "Run when the user logs in or the machine starts.").optional(),
    timezone: doc(checked(checkTimeZone), "An IANA zone name. Default: the system's zone.").optional(),
    missed: doc(z.enum(["skip", "run_once"]), "What to do about runs missed while the machine was off.", "skip").optional(),
    delay: doc(Duration, "Wait this long after the moment arrives.", "0s").optional(),
    run_as: doc(z.enum(["user", "user_background", "system"]), "Which account and session runs it.", "user").optional(),
    env_file: doc(Path, "A file of NAME=value lines for the scheduled run.").optional(),
  })
  .superRefine((value, ctx) => {
    const hasCron = value.cron !== undefined;
    const hasTrigger = value.trigger !== undefined;
    if (!hasCron && !hasTrigger) {
      ctx.addIssue({ code: "custom", message: "Needs one of: cron, trigger." });
    } else if (hasCron && hasTrigger) {
      ctx.addIssue({ code: "custom", message: "Has cron and trigger, but only one of them is allowed.", path: ["trigger"] });
    }
    if (!hasCron && value.timezone !== undefined) {
      ctx.addIssue({ code: "custom", message: "timezone only applies to a cron schedule.", path: ["timezone"] });
    }
    if (!hasCron && value.missed !== undefined) {
      ctx.addIssue({ code: "custom", message: "missed only applies to a cron schedule.", path: ["missed"] });
    }
  })
  .meta({ oneOf: [{ required: ["cron"] }, { required: ["trigger"] }] });

// --- The file (spec section 3) ----------------------------------------------

export const ProjectFileSchema = z.strictObject({
  version: doc(z.literal(1), "The format version. Required."),
  include: doc(z.array(RelativePath), "More files to merge into the project.").optional(),
  state_dir: doc(Path, "Where state lives. Default: .slurpo").optional(),
  defaults: doc(SiteDefaultsSchema, "Values every site starts from.").optional(),
  presets: doc(z.record(Name, SiteDefaultsSchema), "Named groups of settings a site pulls in with use.").optional(),
  sites: doc(z.record(Name, SiteSchema), "The sites to mirror.").optional(),
  tools: doc(z.record(Name, ToolSchema), "Programs run on mirrored files.").optional(),
  routines: doc(z.record(Name, RoutineSchema), "Ordered lists of steps.").optional(),
  schedules: doc(z.record(Name, ScheduleSchema), "When routines run by themselves.").optional(),
});

/** The format version this program reads and writes. */
export const FORMAT_VERSION = 1;

export type ProjectFile = z.infer<typeof ProjectFileSchema>;
export type SiteDefaults = z.infer<typeof SiteDefaultsSchema>;
export type SiteInput = z.infer<typeof SiteSchema>;
export type ToolInput = z.infer<typeof ToolSchema>;
export type RoutineInput = z.infer<typeof RoutineSchema>;
export type StepInput = z.infer<typeof StepSchema>;
export type ScheduleInput = z.infer<typeof ScheduleSchema>;
export type Matcher = z.infer<typeof Matcher>;
export type Rule = z.infer<typeof Rule>;
