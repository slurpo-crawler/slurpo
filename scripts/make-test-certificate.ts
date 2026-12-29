// Makes the TLS material of the test website again: `node scripts/make-test-certificate.ts`.
//
// It writes four files into testsite/tls/:
//   ca.pem, ca-key.pem       a certificate authority that signs one certificate
//   cert.pem, cert-key.pem   that certificate, for the names of testsite/tls/names.ts
//
// All four are committed. They are test material and protect nothing: the
// keys are public, and the authority is limited by a name constraint to
// `slurpo.test` and `slurpo-other.test`, which are not real domains.
//
// Without an option the authority and both keys are kept and only cert.pem is
// made again, which is what a new name in names.ts needs. `--new-keys` makes
// everything again.
//
// The choices, so that tests pass for years on every system:
// - ECDSA keys on P-256 with SHA-256, which every TLS library accepts.
// - Fixed dates, 2025-01-01 to 2125-01-01, so the certificate is neither
//   "not valid yet" on a machine whose clock is behind nor expired in CI.
// - Node checks certificates with its own OpenSSL on Windows, macOS and Linux
//   alike, so there is no system certificate store to differ.
//
// It needs the `openssl` command (3.0 or later) on the PATH. Tests do not.

import { execFileSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TLS_DOMAINS, tlsNames } from "../testsite/tls/names.ts";

const NOT_BEFORE = "20250101000000Z";
const NOT_AFTER = "21250101000000Z";

const tlsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "testsite", "tls");
const file = (name: string): string => path.join(tlsDir, name);
const newKeys = process.argv.includes("--new-keys");

const work = mkdtempSync(path.join(tmpdir(), "slurpo-tls-"));
const inWork = (name: string): string => path.join(work, name);
/** OpenSSL reads `\` in its configuration file as an escape, so paths there use `/`. */
const forConfig = (name: string): string => name.split(path.sep).join("/");

function openssl(...args: string[]): void {
  try {
    execFileSync("openssl", args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, OPENSSL_CONF: inWork("openssl.cnf") } });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString("utf8") ?? "";
    throw new Error(`openssl ${args.join(" ")} failed:\n${stderr || String(error)}`);
  }
}

/** A new serial number for each certificate: 16 random bytes, positive and not zero. */
function writeSerial(): void {
  const bytes = randomBytes(16);
  bytes[0] = ((bytes[0] as number) & 0x7f) | 0x40;
  writeFileSync(inWork("serial"), `${bytes.toString("hex").toUpperCase()}\n`);
}

try {
  mkdirSync(inWork("new"));
  writeFileSync(inWork("index.txt"), "");
  writeFileSync(
    inWork("openssl.cnf"),
    `[ ca ]
default_ca = slurpo

[ slurpo ]
database = ${forConfig(inWork("index.txt"))}
new_certs_dir = ${forConfig(inWork("new"))}
serial = ${forConfig(inWork("serial"))}
default_md = sha256
policy = any_name
unique_subject = no
copy_extensions = none

[ any_name ]
organizationName = supplied
commonName = supplied

[ req ]
distinguished_name = empty
prompt = no

[ empty ]

[ authority ]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, ${TLS_DOMAINS.map((domain) => `permitted;DNS:${domain}`).join(", ")}

[ server ]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
subjectAltName = ${tlsNames()
      .map((name) => `DNS:${name}`)
      .join(", ")}
`,
  );

  const keyArgs = ["genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256"];
  const haveAuthority = existsSync(file("ca.pem")) && existsSync(file("ca-key.pem"));
  if (newKeys || !haveAuthority) {
    openssl(...keyArgs, "-out", file("ca-key.pem"));
    openssl("req", "-new", "-key", file("ca-key.pem"), "-subj", "/O=Slurpo test website/CN=Slurpo test authority (protects nothing)", "-out", inWork("ca.csr"));
    writeSerial();
    openssl(
      ...["ca", "-batch", "-notext", "-selfsign", "-keyfile", file("ca-key.pem"), "-in", inWork("ca.csr"), "-out", file("ca.pem")],
      ...["-startdate", NOT_BEFORE, "-enddate", NOT_AFTER, "-extensions", "authority"],
    );
  }
  if (newKeys || !haveAuthority || !existsSync(file("cert-key.pem"))) openssl(...keyArgs, "-out", file("cert-key.pem"));
  openssl("req", "-new", "-key", file("cert-key.pem"), "-subj", `/O=Slurpo test website/CN=${TLS_DOMAINS[0]}`, "-out", inWork("cert.csr"));
  writeSerial();
  openssl(
    ...["ca", "-batch", "-notext", "-cert", file("ca.pem"), "-keyfile", file("ca-key.pem"), "-in", inWork("cert.csr"), "-out", file("cert.pem")],
    ...["-startdate", NOT_BEFORE, "-enddate", NOT_AFTER, "-extensions", "server"],
  );

  const authority = new X509Certificate(readFileSync(file("ca.pem")));
  const certificate = new X509Certificate(readFileSync(file("cert.pem")));
  if (!certificate.checkIssued(authority) || !certificate.verify(authority.publicKey)) {
    throw new Error("The new certificate is not signed by the authority in testsite/tls/ca.pem.");
  }
  console.log(`testsite/tls/cert.pem: ${tlsNames().length} names, valid ${certificate.validFrom} to ${certificate.validTo}.`);
  console.log(`testsite/tls/ca.pem: ${newKeys || !haveAuthority ? "made again" : "kept"}.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
