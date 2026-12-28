import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Overrides executable discovery for the transcriber-api CLI. */
export const TRANSCRIBER_API_BIN_ENV = "KALLICHORE_TRANSCRIBER_BIN";

export interface TranscriberApiResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunTranscriberApiOptions {
  /** Explicit executable path; bypasses discovery. */
  readonly binary?: string;
  /** Environment used for discovery and the child process. */
  readonly env?: NodeJS.ProcessEnv;
}

export interface TranscriberApiInvocation {
  readonly command: string;
  readonly args: readonly string[];
}

/**
 * Resolves how to invoke the transcriber-api CLI.
 *
 * Order: `KALLICHORE_TRANSCRIBER_BIN`, the sibling workspace build at
 * `packages/transcriber-api/dist/cli.js` (run with Node), then
 * `transcriber-api` on `PATH` (`.cmd` on win32).
 */
export function resolveTranscriberApiBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  moduleUrl: string = import.meta.url,
): TranscriberApiInvocation {
  const override = env[TRANSCRIBER_API_BIN_ENV];

  if (override !== undefined && override.trim() !== "") {
    return { command: override.trim(), args: [] };
  }

  // Resolves to packages/transcriber-api/dist/cli.js from both src/ and dist/.
  const sibling = fileURLToPath(
    new URL("../../transcriber-api/dist/cli.js", moduleUrl),
  );

  if (existsSync(sibling)) {
    return { command: process.execPath, args: [sibling] };
  }

  return {
    command: platform === "win32" ? "transcriber-api.cmd" : "transcriber-api",
    args: [],
  };
}

/**
 * Runs the transcriber-api CLI with the given arguments and captures its output.
 *
 * @throws Error when the executable cannot be started.
 */
export function runTranscriberApi(
  args: readonly string[],
  options: RunTranscriberApiOptions = {},
): TranscriberApiResult {
  const env = options.env ?? process.env;
  const invocation =
    options.binary !== undefined
      ? { command: options.binary, args: [] }
      : resolveTranscriberApiBinary(env);

  const result = spawnSync(
    invocation.command,
    [...invocation.args, ...args],
    {
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  if (result.error !== undefined) {
    throw new Error(result.error.message);
  }

  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}
