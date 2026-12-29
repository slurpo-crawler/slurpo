// `npm run testsite`: serve the test website for looking at by hand.
// Usage: node testsite/main.ts [--port N] [--https-port N]

import { DEFAULT_HTTPS_PORT, DEFAULT_PORT, startTestsite } from "./server.ts";

function portOption(flag: string, fallback: number): number {
  const at = process.argv.indexOf(flag);
  return at === -1 ? fallback : Number(process.argv[at + 1]);
}

const port = portOption("--port", DEFAULT_PORT);
const httpsPort = portOption("--https-port", DEFAULT_HTTPS_PORT);
for (const value of [port, httpsPort]) {
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    console.error("Usage: node testsite/main.ts [--port N] [--https-port N]");
    process.exit(2);
  }
}

try {
  const site = await startTestsite({ port, httpsPort });
  console.log(`Slurpo test website: ${site.url}/_scenarios`);
  console.log(`With TLS, for clients that use the test port map: port ${site.httpsPort} (certificate authority: ${site.env.SLURPO_TEST_CA})`);
  console.log(`Scenarios: ${site.scenarios.join(", ")}`);
  console.log("Press Ctrl-C to stop.");
  const stop = (): void => {
    site.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} catch (error) {
  const failure = error as NodeJS.ErrnoException & { port?: number };
  console.error(
    failure.code === "EADDRINUSE"
      ? `Port ${failure.port ?? "?"} is already in use. Try --port or --https-port with another number.`
      : String(error),
  );
  process.exit(1);
}
