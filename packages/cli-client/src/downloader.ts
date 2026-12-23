import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Overrides binary discovery for the downloader CLI. */
export const DOWNLOADER_BIN_ENV = "KALLICHORE_DOWNLOADER_BIN";

export interface DownloaderResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunDownloaderOptions {
  /** Explicit binary path; bypasses discovery. */
  readonly binary?: string;
  /** Environment used for discovery and the child process. */
  readonly env?: NodeJS.ProcessEnv;
}

/**
 * Resolves the downloader executable.
 *
 * Order: `KALLICHORE_DOWNLOADER_BIN`, the bundled `dist/bin` copy, the
 * sibling workspace build at `packages/downloader/dist`, then `downloader` on
 * `PATH`.
 */
export function resolveDownloaderBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  moduleUrl: string = import.meta.url,
): string {
  const executable = platform === "win32" ? "downloader.exe" : "downloader";
  const override = env[DOWNLOADER_BIN_ENV];

  if (override !== undefined && override.trim() !== "") {
    return override.trim();
  }

  // Resolves to packages/cli-client/dist/bin from both src/ and dist/.
  const bundled = fileURLToPath(
    new URL(`../dist/bin/${executable}`, moduleUrl),
  );

  if (existsSync(bundled)) {
    return bundled;
  }

  // Resolves to packages/downloader/dist from both src/ and dist/.
  const sibling = fileURLToPath(
    new URL(`../../downloader/dist/${executable}`, moduleUrl),
  );

  if (existsSync(sibling)) {
    return sibling;
  }

  return executable;
}

/**
 * Runs the downloader CLI with the given arguments and captures its output.
 *
 * @throws Error when the executable cannot be started.
 */
export function runDownloader(
  args: readonly string[],
  options: RunDownloaderOptions = {},
): DownloaderResult {
  const env = options.env ?? process.env;
  const binary = options.binary ?? resolveDownloaderBinary(env);

  const result = spawnSync(binary, [...args], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error !== undefined) {
    throw new Error(result.error.message);
  }

  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}
