import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DOWNLOADER_BIN_ENV = "KALLICHORE_DOWNLOADER_BIN";
export const FFMPEG_BIN_ENV = "KALLICHORE_FFMPEG_BIN";
export const WHISPER_BIN_ENV = "KALLICHORE_WHISPER_BIN";
export const WHISPER_MODEL_ENV = "KALLICHORE_WHISPER_MODEL";
export const CACHE_DIR_ENV = "KALLICHORE_CACHE_DIR";

function trimmedEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();

  return value === undefined || value === "" ? undefined : value;
}

function withExecutableSuffix(name: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? `${name}.exe` : name;
}

/** Resolves the downloader binary used to fetch reel audio. */
export function resolveDownloaderBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  moduleUrl: string = import.meta.url,
): string {
  const override = trimmedEnv(env, DOWNLOADER_BIN_ENV);

  if (override !== undefined) {
    return override;
  }

  const executable = withExecutableSuffix("downloader", platform);
  // Resolves to packages/downloader/dist from both src/ and dist/.
  const sibling = fileURLToPath(
    new URL(`../../downloader/dist/${executable}`, moduleUrl),
  );

  if (existsSync(sibling)) {
    return sibling;
  }

  return executable;
}

/** Resolves the ffmpeg binary used to convert local files to WAV. */
export function resolveFfmpegBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  return trimmedEnv(env, FFMPEG_BIN_ENV) ?? withExecutableSuffix("ffmpeg", platform);
}

/** Resolves the whisper.cpp CLI binary. */
export function resolveWhisperBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  return (
    trimmedEnv(env, WHISPER_BIN_ENV) ??
    withExecutableSuffix("whisper-cli", platform)
  );
}

export interface ModelResolutionOptions {
  /** Explicit model path from CLI or library options. */
  readonly model?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Injectable home directory for deterministic tests. */
  readonly homedir?: string;
}

/**
 * Resolves the whisper.cpp model path.
 *
 * Order: explicit `--model`, `KALLICHORE_WHISPER_MODEL`, then
 * `$KALLICHORE_CACHE_DIR` (or `~/.cache/kallichore`) `/models/ggml-base.bin`.
 */
export function resolveModelPath(options: ModelResolutionOptions = {}): string {
  const env = options.env ?? process.env;
  const explicit = options.model?.trim();

  if (explicit !== undefined && explicit !== "") {
    return explicit;
  }

  const fromEnv = trimmedEnv(env, WHISPER_MODEL_ENV);

  if (fromEnv !== undefined) {
    return fromEnv;
  }

  const cacheDir =
    trimmedEnv(env, CACHE_DIR_ENV) ??
    path.join(options.homedir ?? homedir(), ".cache", "kallichore");

  return path.join(cacheDir, "models", "ggml-base.bin");
}
