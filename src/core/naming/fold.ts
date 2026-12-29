// The two definitions that naming shares with the state store, and the store's
// check that a path is well formed. See docs/spec/naming.md, section 2 ("Two
// shared definitions"), and docs/spec/state-store.md, section 6 (`take`).
//
// This file imports nothing. The store imports it, so it must stay that way.

/**
 * Puts a name into the form in which names are compared. Two names with the
 * same fold can be one file on some system.
 *
 * It removes differences of letter case and Unicode form, with the
 * locale-independent functions only. It goes down, up and down again because
 * one pass misses pairs: `ẞ` becomes `ß` first and `ss` only after that.
 *
 * The final sigma `ς` becomes `σ`. `toLowerCase` chooses between the two by
 * the letters around them, and that is the only thing in it that looks beyond
 * one character. Without the last replacement the start of a folded name would
 * not always be folded itself, and the choice would follow the Unicode data of
 * the running Node, in which the class of a neighbouring character can change.
 */
export function fold(s: string): string {
  return s.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().replaceAll("ς", "σ").normalize("NFC");
}

/**
 * Matches a name that has an extension: 1 to 12 ASCII letters and digits with
 * at least one letter, after a dot that is not the first character. Group 1 is
 * the stem, group 2 the extension. So `v1.2`, `.htaccess` and `end.` have none.
 */
export const EXTENSION = /^(.+)\.(?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{1,12})$/s;

/**
 * True for a path that may be claimed in a mirror: relative, with `/`, at
 * least two parts (the host folder and a file name), none of them empty, `.`
 * or `..`, no backslash, no NUL, and not under `_slurpo`, which Slurpo keeps
 * for itself. The first part is compared after `fold`, because `_SLURPO` is
 * the same folder on a system that ignores letter case.
 *
 * Names come from the web, so the store checks every path it is given with
 * this, although naming never makes another kind.
 */
export function isWellFormedPath(path: string): boolean {
  if (path.includes("\\") || path.includes("\0")) return false;
  const parts = path.split("/");
  if (parts.length < 2) return false;
  for (const part of parts) {
    if (part === "" || part === "." || part === "..") return false;
  }
  return fold(parts[0] as string) !== "_slurpo";
}
