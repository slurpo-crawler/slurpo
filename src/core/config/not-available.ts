// THE table of keys that are valid in the project file but whose feature is
// not built yet. It is the only such list in the code base.
//
// - `slurpo validate` prints one notice per row that a project uses, and
//   exits 0. `slurpo validate --strict` exits 2 if there is any notice.
// - A command that would have to act on such a key exits 2.
// - A phase that builds a feature DELETES its rows here, and updates the list
//   of built keys in test/config/not-available.test.ts, which checks that
//   every key of the schema is either built or still in this table.
//
// See docs/spec/project-file.md, section 12.

import type { NoticeEvent, Place } from "../events.ts";
import { isRecord, type KeyPath, type PathSegment } from "./load.ts";

export interface NotAvailableRow {
  /**
   * The key as the specification writes it: `sites.<name>.render`,
   * `routines.<name>.steps[].process`. Keys under `defaults` and
   * `presets.<name>` count as `sites.<name>`, and `finally` as `steps`.
   * A row covers its key and everything below it.
   */
  key: string;
  /** If set, the row applies only when the value (or a list item) is one of these. */
  values?: readonly string[];
  /** If set, the row applies only when the value (or a list item) matches this regular expression. */
  pattern?: string;
  /** The phase of docs/plan.md that builds it. */
  phase: number;
  /** What the key belongs to, in a few words. */
  feature: string;
}

const site = (key: string, phase: number, feature: string, only: Pick<NotAvailableRow, "values" | "pattern"> = {}): NotAvailableRow => ({
  key: `sites.<name>.${key}`,
  phase,
  feature,
  ...only,
});

export const NOT_AVAILABLE_YET: readonly NotAvailableRow[] = [
  // Phase 2: static mirror.
  site("start_urls", 2, "mirroring", { pattern: "^(?!file:)" }),
  site("output", 2, "mirroring"),
  site("scope", 2, "mirroring"),
  site("assets", 2, "mirroring"),
  site("rules", 2, "mirroring"),
  site("max_depth", 2, "mirroring"),
  site("limits.max_files", 2, "mirroring"),
  site("limits.max_file_size", 2, "mirroring"),
  site("user_agent", 2, "mirroring"),
  site("connections", 2, "mirroring"),
  site("per_host.connections", 2, "mirroring"),
  site("per_host.delay", 2, "mirroring"),
  site("per_host.jitter", 2, "mirroring"),
  site("timeout", 2, "mirroring"),
  site("attempts", 2, "mirroring"),
  site("robots", 2, "mirroring"),
  site("nofollow", 2, "mirroring"),
  site("refetch", 2, "mirroring", { values: ["never"] }),
  site("sitemaps", 2, "mirroring"),
  site("ambiguous_as_folder", 2, "mirroring"),
  site("modify", 2, "mirroring", { values: ["localize"] }),
  site("auth.basic", 2, "logins"),
  site("auth.headers", 2, "logins"),
  site("auth.cookies_file", 2, "logins"),

  // Phase 3: update, resume and control.
  site("refetch", 3, "updating a mirror", { values: ["always", "if-changed"] }),
  site("revisit", 3, "updating a mirror"),
  site("prune", 3, "updating a mirror"),
  site("log", 3, "run logs"),
  site("limits.max_error_rate", 3, "error thresholds"),

  // Phase 4: browser rendering and logins.
  site("render", 4, "browser rendering"),
  site("auth.session", 4, "saved browser logins"),
  site("auth.check", 4, "saved browser logins"),

  // Phase 5: routines.
  { key: "routines.<name>", phase: 5, feature: "routines" },

  // Phase 6: processing with external tools.
  { key: "tools.<name>", phase: 6, feature: "tools" },
  { key: "routines.<name>.steps[].process", phase: 6, feature: "process steps" },
  { key: "routines.<name>.steps[].input", phase: 6, feature: "process steps" },

  // Phase 7: linking results into pages.
  site("attach", 7, "linking tool results into pages"),

  // Phase 8: triggers.
  { key: "schedules.<name>", phase: 8, feature: "schedules" },

  // Phase 9: SiteSucker parity extras.
  site("start_urls", 9, "a local file of links as a start URL", { pattern: "^file:" }),
  site("limits.min_file_size", 9, "minimum file size"),
  site("limits.min_image_size", 9, "minimum image size"),
  site("external_depth", 9, "following links out of the scope"),
  site("per_host.applies_to", 9, "choosing the hosts a delay covers"),
  site("proxy", 9, "proxy settings"),
  site("tls", 9, "TLS settings"),
  site("modify", 9, "other ways to treat saved pages", { values: ["none", "delete-after-analysis"] }),
  site("save_error_pages", 9, "saving error pages"),
  site("naming", 9, "path replacement and header file names"),
  site("encoding", 9, "choosing the text encoding"),
  site("tidy", 9, "tidying HTML"),
  site("file_types", 9, "file-type filters"),
  site("transforms", 9, "page patterns"),
  site("hooks", 9, "per-page hooks"),
  site("scan", 9, "extra link scanning"),
  site("scan_attributes", 9, "extra link attributes"),
];

/** `["routines", "nightly", "finally", 0, "run"]` to `routines.<name>.steps[].run`. */
export function canonicalKey(keyPath: KeyPath): string {
  const [section, ...rest] = keyPath;
  let segments: PathSegment[];
  let text: string;
  if (section === "defaults") {
    text = "sites.<name>";
    segments = rest;
  } else if (section === "presets" || section === "sites" || section === "tools" || section === "routines" || section === "schedules") {
    if (rest.length === 0) return String(section);
    text = `${section === "presets" ? "sites" : section}.<name>`;
    segments = rest.slice(1);
  } else {
    text = "";
    segments = [...keyPath];
  }
  segments.forEach((segment, index) => {
    if (typeof segment === "number") {
      text += "[]";
      return;
    }
    const renamed = section === "routines" && index === 0 && segment === "finally" ? "steps" : segment;
    text += text === "" ? renamed : `.${renamed}`;
  });
  return text;
}

/** True when the row's key is the given key or an ancestor of it. */
export function rowCovers(row: NotAvailableRow, key: string): boolean {
  return key === row.key || key.startsWith(`${row.key}.`) || key.startsWith(`${row.key}[]`);
}

function rowMatchesValue(row: NotAvailableRow, value: unknown): string | true | false {
  if (row.values === undefined && row.pattern === undefined) return true;
  const items = Array.isArray(value) ? value : [value];
  const pattern = row.pattern === undefined ? undefined : new RegExp(row.pattern, "u");
  for (const item of items) {
    if (typeof item !== "string") continue;
    if (row.values?.includes(item) || pattern?.test(item)) return item;
  }
  return false;
}

/**
 * Finds every use of a not-yet-available key in a project's data (the files
 * as written, merged, before defaults). Returns one notice per table row
 * used, in table order.
 */
export function findNotAvailable(
  data: unknown,
  placeOf: (keyPath: KeyPath) => Place,
  table: readonly NotAvailableRow[] = NOT_AVAILABLE_YET,
): NoticeEvent[] {
  const byKey = new Map<string, NotAvailableRow[]>();
  for (const row of table) byKey.set(row.key, [...(byKey.get(row.key) ?? []), row]);

  const found = new Map<NotAvailableRow, { places: Place[]; value?: string }>();

  const visit = (value: unknown, keyPath: PathSegment[]): void => {
    for (const row of byKey.get(canonicalKey(keyPath)) ?? []) {
      const match = rowMatchesValue(row, value);
      if (match === false) continue;
      const entry = found.get(row) ?? { places: [] };
      entry.places.push(placeOf(keyPath));
      // A value-specific row names the value in its notice only when it has one way to match.
      if (typeof match === "string" && row.values !== undefined) entry.value ??= match;
      found.set(row, entry);
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (isRecord(item) || Array.isArray(item)) visit(item, [...keyPath, index]);
      });
    } else if (isRecord(value)) {
      for (const [key, child] of Object.entries(value)) visit(child, [...keyPath, key]);
    }
  };

  if (isRecord(data)) {
    for (const [key, child] of Object.entries(data)) visit(child, [key]);
  }

  const notices: NoticeEvent[] = [];
  for (const row of table) {
    const entry = found.get(row);
    if (!entry) continue;
    notices.push({
      type: "notice",
      code: "not-available-yet",
      key: row.key,
      ...(entry.value === undefined ? {} : { value: entry.value }),
      phase: row.phase,
      feature: row.feature,
      places: entry.places,
    });
  }
  return notices;
}
