# TLS material of the test website

**Everything in this folder is test material and protects nothing.** The private keys are committed on purpose, so anyone can read them. Never trust `ca.pem` outside Slurpo's tests, and never use these files for a real server.

| File | What it is |
|---|---|
| `ca.pem`, `ca-key.pem` | A certificate authority made for the tests. A name constraint limits it to `slurpo.test` and `slurpo-other.test`, which are not real domains. |
| `cert.pem`, `cert-key.pem` | The certificate the test website answers with on its TLS port, and its key. |
| `names.ts` | The host names in the certificate. |

Tests reach the test website over `https` as `https://<scenario>.slurpo.test/`. The offline guard (`src/core/http/guard.ts`) sends such a name to the loopback address and trusts `ca.pem` when the environment variable `SLURPO_TEST_CA` names it, and only while `SLURPO_TEST_OFFLINE=1`. See `docs/spec/engine.md`, sections 4.1 and 4.7.

A wildcard in a certificate covers one label. `*.slurpo.test` covers `basic.slurpo.test`, and `www.scope.slurpo.test` needs `*.scope.slurpo.test`. So `names.ts` lists every scenario, and a test fails when a scenario folder is not in it.

To add a name, edit `names.ts` and run `node scripts/make-test-certificate.ts`. That keeps the authority and the keys and writes `cert.pem` again. It needs the `openssl` command, version 3.0 or later; running the tests does not. The keys are ECDSA on P-256 and the certificates are valid from 2025 to 2125, so nothing here expires while the tests are in use.
