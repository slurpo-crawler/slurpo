// Exit codes of the `slurpo` command. See section 6 of docs/plan.md.

export const EXIT = {
  /** Success. */
  ok: 0,
  /** The run failed: a step failed or an unexpected error occurred. */
  failed: 1,
  /** Wrong usage or an invalid project file. */
  usage: 2,
  /** Finished, but page errors or failed tool items exceeded the threshold. */
  tooManyErrors: 3,
  /** Another run holds the lock and `lock_wait` ran out. */
  locked: 4,
  /** Needs a person: a login failed or expired, a secret is missing, or the site sent a bot challenge. */
  needsPerson: 5,
  /** Something required is not installed: a tool, a browser or a new enough Node.js. */
  missingRequirement: 6,
  /** A timeout stopped the run. */
  timeout: 124,
  /** Interrupted (Ctrl-C or `slurpo ctl stop`). */
  interrupted: 130,
  /** Terminated by SIGTERM. */
  terminated: 143,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];
