// The command line as a child process, for tests that must kill it
// (`kill -9`) or see it end by a signal. Everything else runs the command
// line inside the test process with `runCli`, which is faster.
// See docs/spec/engine.md, section 4.7.

import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LAUNCHER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "slurpo.js");

export interface CliEnd {
  /** The exit code, or null when a signal ended the process. */
  code: number | null;
  /** The signal that ended the process, or null. */
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export interface SpawnedCli {
  child: ChildProcess;
  pid: number;
  /** What the process has written so far. */
  stdout(): string;
  stderr(): string;
  /** Resolves when the process has ended and its output is complete. It never rejects. */
  ended: Promise<CliEnd>;
  /** Ends the process. The default, SIGKILL, cannot be caught: it is `kill -9`, and on Windows the end of the process. */
  kill(signal?: NodeJS.Signals): void;
  /**
   * Resolves as soon as standard output holds a match, with the match. Rejects
   * when the process ends without one, or after `timeoutMs` (default 30,000).
   */
  waitForOutput(pattern: RegExp, timeoutMs?: number): Promise<RegExpExecArray>;
}

const running = new Set<ChildProcess>();
process.on("exit", () => {
  // A test that failed half-way must not leave a crawler running.
  for (const child of running) child.kill("SIGKILL");
});

/** The environment of a child: that of the test process, `env` on top, and the offline guard on whatever `env` says. */
export function childEnv(env: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...process.env, ...env, SLURPO_TEST_OFFLINE: "1" };
}

/**
 * Starts `slurpo` with the given arguments as a child process.
 *
 * The child gets the environment of the test process with `env` on top, and
 * always `SLURPO_TEST_OFFLINE=1`: a child can no more reach a real site than
 * the tests can. Pass the `env` of a test website (`Testsite.env`) to let it
 * reach that website by its stable host names.
 */
export function spawnCli(args: string[], env: Record<string, string> = {}, options: { cwd?: string } = {}): SpawnedCli {
  return spawnNode([LAUNCHER, ...args], env, options);
}

/**
 * Starts Node with the given arguments as a child process, with the same
 * environment and the same handle as `spawnCli`. For a test that must kill a
 * script of its own, such as a writer of the state store.
 */
export function spawnNode(args: string[], env: Record<string, string> = {}, options: { cwd?: string } = {}): SpawnedCli {
  const child = spawn(process.execPath, args, {
    cwd: options.cwd ?? process.cwd(),
    env: childEnv(env),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  running.add(child);
  let stdout = "";
  let stderr = "";
  const watchers = new Set<() => void>();
  child.stdout?.setEncoding("utf8").on("data", (text: string) => {
    stdout += text;
    for (const watcher of watchers) watcher();
  });
  child.stderr?.setEncoding("utf8").on("data", (text: string) => {
    stderr += text;
  });

  let over = false;
  const ended = new Promise<CliEnd>((resolve) => {
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (over) return;
      over = true;
      running.delete(child);
      resolve({ code, signal, stdout, stderr });
      for (const watcher of watchers) watcher();
    };
    // "close" comes after the output streams have ended, so nothing is cut off.
    child.on("close", finish);
    child.on("error", (error) => {
      stderr += `The child process could not be started: ${String(error)}\n`;
      finish(null, null);
    });
  });

  return {
    child,
    pid: child.pid ?? -1,
    stdout: () => stdout,
    stderr: () => stderr,
    ended,
    kill: (signal = "SIGKILL") => {
      child.kill(signal);
    },
    waitForOutput: (pattern, timeoutMs = 30_000) =>
      new Promise<RegExpExecArray>((resolve, reject) => {
        const check = (): void => {
          const match = new RegExp(pattern.source, pattern.flags.replace("g", "")).exec(stdout);
          if (match === null && !over) return;
          watchers.delete(check);
          clearTimeout(timer);
          if (match !== null) resolve(match);
          else reject(new Error(`The child process ended before its output matched ${pattern}.\nstdout: ${stdout}\nstderr: ${stderr}`));
        };
        const timer = setTimeout(() => {
          watchers.delete(check);
          reject(new Error(`The child process did not print ${pattern} within ${timeoutMs} ms.\nstdout: ${stdout}\nstderr: ${stderr}`));
        }, timeoutMs);
        watchers.add(check);
        check();
      }),
  };
}
