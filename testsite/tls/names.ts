// The host names the test certificate is made for. `scripts/make-test-certificate.ts`
// reads this list, and a test compares it with the committed certificate.
//
// A wildcard in a certificate covers exactly one label, so `*.slurpo.test`
// covers `basic.slurpo.test` and not `www.scope.slurpo.test`. A scenario that
// is asked over https on more hosts than its own (`www.<scenario>.slurpo.test`)
// therefore needs its own entry. After adding a name here, make the
// certificate again: `node scripts/make-test-certificate.ts`.

/** The two domains of the test website (docs/spec/engine.md, section 4.7). */
export const TLS_DOMAINS: readonly string[] = ["slurpo.test", "slurpo-other.test"];

/** Every scenario of docs/plan.md, section 9, and the HTTP client's own (`http`). */
export const TLS_SCENARIOS: readonly string[] = [
  "assets",
  "auth-basic",
  "auth-form",
  "basic",
  "big",
  "encoding",
  "errors",
  "http",
  "js",
  "names",
  "parity",
  "redirects",
  "robots",
  "scope",
  "sitemap",
  "traps",
  "update",
];

/** The names in the certificate, in the order they are written into it. */
export function tlsNames(): string[] {
  const names: string[] = [];
  for (const domain of TLS_DOMAINS) {
    names.push(domain, `*.${domain}`);
    for (const scenario of TLS_SCENARIOS) names.push(`*.${scenario}.${domain}`);
  }
  return names;
}
