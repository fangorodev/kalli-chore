import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Overrides binary discovery for the media-tools CLI. */
export const MEDIA_TOOLS_BIN_ENV = "KALLICHORE_MEDIA_TOOLS_BIN";

export interface MediaToolsResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunMediaToolsOptions {
  /** Explicit binary path; bypasses discovery. */
  readonly binary?: string;
  /** Environment used for discovery and the child process. */
  readonly env?: NodeJS.ProcessEnv;
}

/**
 * Resolves the media-tools executable.
 *
 * Order: `KALLICHORE_MEDIA_TOOLS_BIN`, the bundled `dist/bin` copy, the
 * sibling workspace build at `packages/media-tools/dist`, then `media-tools`
 * on `PATH`.
 */
export function resolveMediaToolsBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  moduleUrl: string = import.meta.url,
): string {
  const executable = platform === "win32" ? "media-tools.exe" : "media-tools";
  const override = env[MEDIA_TOOLS_BIN_ENV];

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

  // Resolves to packages/media-tools/dist from both src/ and dist/.
  const sibling = fileURLToPath(
    new URL(`../../media-tools/dist/${executable}`, moduleUrl),
  );

  if (existsSync(sibling)) {
    return sibling;
  }

  return executable;
}

/**
 * Runs the media-tools CLI with the given arguments and captures its output.
 *
 * @throws Error when the executable cannot be started.
 */
export function runMediaTools(
  args: readonly string[],
  options: RunMediaToolsOptions = {},
): MediaToolsResult {
  const env = options.env ?? process.env;
  const binary = options.binary ?? resolveMediaToolsBinary(env);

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
