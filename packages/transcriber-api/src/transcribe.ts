import { existsSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type {
  EngineTranscript,
  TranscriptSegment,
  TranscriptionEngine,
} from "./engine.js";
import { WhisperCppEngine } from "./engines/whisper-cpp.js";
import { TranscribeError } from "./errors.js";
import {
  errorMessage,
  isMissingExecutableError,
  runCommand,
  sanitizeCookiesPath,
  summarizeProcessError,
  type CommandExecutor,
  type CommandResult,
} from "./executor.js";
import {
  classifyFile,
  classifySource,
  parseInstagramUrl,
  type InstagramSource,
  type Source,
} from "./source.js";
import {
  resolveDownloaderBinary,
  resolveFfmpegBinary,
  resolveModelPath,
} from "./tools.js";

const MODEL_HINT =
  "Provide --model <path> or set KALLICHORE_WHISPER_MODEL to a whisper.cpp GGML model file.";
const DOWNLOADER_HINT =
  "Build the downloader with 'pnpm nx build downloader' or set KALLICHORE_DOWNLOADER_BIN.";
const FFMPEG_HINT = "Install ffmpeg or set KALLICHORE_FFMPEG_BIN to its executable.";

export interface Transcript {
  readonly text: string;
  readonly segments: readonly TranscriptSegment[];
  readonly language?: string;
  readonly engine: string;
  readonly model?: string;
  readonly source: string;
  readonly durationMs?: number;
}

export interface TranscribeOptions {
  readonly language?: string;
  /** Explicit model path; otherwise resolved from environment/default cache. */
  readonly model?: string;
  readonly threads?: number;
  /** Netscape cookies.txt path for login-gated Instagram reels. */
  readonly cookies?: string;
  /** Keep the temporary audio and whisper output directory. */
  readonly keepTemp?: boolean;
  /** Called once the temporary directory has been created. */
  readonly onTempDir?: (directory: string) => void;
  /** Abort the whole transcription after this many milliseconds. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly executor?: CommandExecutor;
  readonly engine?: TranscriptionEngine;
}

function validateOptions(options: TranscribeOptions): void {
  if (
    options.threads !== undefined &&
    (!Number.isInteger(options.threads) || options.threads < 1)
  ) {
    throw new TranscribeError(
      "USAGE",
      `invalid threads: ${String(options.threads)} (expected a positive integer)`,
      { hint: "Pass --threads with a positive integer." },
    );
  }

  if (
    options.timeoutMs !== undefined &&
    (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)
  ) {
    throw new TranscribeError(
      "USAGE",
      `invalid timeout: ${String(options.timeoutMs)} (expected a positive number of milliseconds)`,
      { hint: "Pass --timeout-ms with a positive integer." },
    );
  }
}

function assertModelExists(modelPath: string): void {
  let exists: boolean;

  try {
    exists = statSync(modelPath).isFile();
  } catch {
    exists = false;
  }

  if (!exists) {
    throw new TranscribeError(
      "MODEL_NOT_FOUND",
      `whisper model not found: ${modelPath}`,
      { hint: MODEL_HINT },
    );
  }
}

function raceWithSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  createError: () => Error,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cleanup = (): void => {
      signal.removeEventListener("abort", onAbort);
    };

    const onAbort = (): void => {
      cleanup();
      promise.catch(() => undefined);
      reject(createError());
    };

    if (signal.aborted) {
      promise.catch(() => undefined);
      reject(createError());
      return;
    }

    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error instanceof Error ? error : new Error(errorMessage(error)));
      },
    );
  });
}

async function fetchReelAudio(
  source: InstagramSource,
  audioPath: string,
  cookies: string | undefined,
  runStep: (command: string, args: readonly string[]) => Promise<CommandResult>,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<void> {
  const downloader = resolveDownloaderBinary(env, platform);
  const args = ["fetch", source.url, "--output", audioPath, "--audio-wav"];

  if (cookies !== undefined) {
    args.push("--cookies", cookies);
  }

  let result: CommandResult;

  try {
    result = await runStep(downloader, args);
  } catch (error) {
    if (error instanceof TranscribeError) {
      throw error;
    }

    throw new TranscribeError(
      "FETCH_FAILED",
      `unable to run downloader: ${sanitizeCookiesPath(errorMessage(error), cookies)}`,
      { hint: DOWNLOADER_HINT },
    );
  }

  if (result.error !== undefined) {
    if (isMissingExecutableError(result.error)) {
      throw new TranscribeError(
        "MISSING_TOOL",
        `unable to run downloader: ${result.error.message}`,
        { hint: DOWNLOADER_HINT },
      );
    }

    throw new TranscribeError(
      "MISSING_TOOL",
      `unable to run downloader: ${sanitizeCookiesPath(result.error.message, cookies)}`,
      { hint: DOWNLOADER_HINT },
    );
  }

  if (result.exitCode === 2) {
    const detail = summarizeProcessError(result.stderr, cookies);

    throw new TranscribeError(
      "FETCH_FAILED",
      `downloader rejected the fetch request${detail === undefined ? "" : `: ${detail}`}`,
      {
        hint: "Ensure the downloader binary supports 'fetch --audio-wav' with 'pnpm nx build downloader'.",
      },
    );
  }

  if (result.exitCode !== 0) {
    const detail = summarizeProcessError(result.stderr, cookies);

    throw new TranscribeError(
      "FETCH_FAILED",
      `downloader failed${detail === undefined ? "" : `: ${detail}`}`,
      {
        hint: "For private or login-gated reels retry with --cookies <file>. Ensure yt-dlp is available or set KALLICHORE_YTDLP_BIN.",
      },
    );
  }

  if (!existsSync(audioPath)) {
    throw new TranscribeError(
      "FETCH_FAILED",
      "downloader completed without writing the audio file",
      {
        hint: "Ensure the downloader binary supports 'fetch --audio-wav' with 'pnpm nx build downloader'.",
      },
    );
  }
}

async function convertLocalAudio(
  inputPath: string,
  audioPath: string,
  runStep: (command: string, args: readonly string[]) => Promise<CommandResult>,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<void> {
  const ffmpeg = resolveFfmpegBinary(env, platform);
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-vn",
    "-ar",
    "16000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    audioPath,
  ];

  let result: CommandResult;

  try {
    result = await runStep(ffmpeg, args);
  } catch (error) {
    if (error instanceof TranscribeError) {
      throw error;
    }

    throw new TranscribeError(
      "AUDIO_FAILED",
      `unable to run ffmpeg: ${errorMessage(error)}`,
      { hint: FFMPEG_HINT },
    );
  }

  if (result.error !== undefined) {
    throw new TranscribeError(
      "MISSING_TOOL",
      `unable to run ffmpeg: ${result.error.message}`,
      { hint: FFMPEG_HINT },
    );
  }

  if (result.exitCode !== 0) {
    const detail = summarizeProcessError(result.stderr);

    throw new TranscribeError(
      "AUDIO_FAILED",
      `ffmpeg failed${detail === undefined ? "" : `: ${detail}`}`,
      {
        hint: "Ensure ffmpeg can read the source file and convert it to 16 kHz mono PCM WAV.",
      },
    );
  }

  if (!existsSync(audioPath)) {
    throw new TranscribeError(
      "AUDIO_FAILED",
      "ffmpeg completed without writing the audio file",
      { hint: FFMPEG_HINT },
    );
  }
}

async function runTranscription(
  source: Source,
  options: TranscribeOptions,
): Promise<Transcript> {
  validateOptions(options);

  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const executor = options.executor ?? runCommand;
  const engine = options.engine ?? new WhisperCppEngine({ platform });
  const modelPath = resolveModelPath({ model: options.model, env });
  const language = options.language?.trim();
  const cookies = options.cookies?.trim();
  const normalizedCookies =
    cookies === undefined || cookies === "" ? undefined : cookies;
  const normalizedLanguage =
    language === undefined || language === "" ? undefined : language;

  assertModelExists(modelPath);

  const controller = new AbortController();
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  const externalSignal = options.signal;
  const onExternalAbort = (): void => {
    controller.abort();
  };

  if (externalSignal !== undefined) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  if (options.timeoutMs !== undefined) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs);
  }

  const createAbortError = (): TranscribeError =>
    new TranscribeError(
      "TRANSCRIBE_FAILED",
      timedOut
        ? `transcription timed out after ${String(options.timeoutMs)} ms`
        : "transcription was aborted",
      {
        hint: timedOut
          ? "Increase --timeout-ms or try a smaller/faster model."
          : "Retry the transcription when ready.",
      },
    );

  const ensureActive = (): void => {
    if (controller.signal.aborted) {
      throw createAbortError();
    }
  };

  const runStep = async (
    command: string,
    args: readonly string[],
  ): Promise<CommandResult> => {
    ensureActive();
    const pending = Promise.resolve(
      executor(command, args, { env, signal: controller.signal }),
    );
    const result = await raceWithSignal(
      pending,
      controller.signal,
      createAbortError,
    );
    ensureActive();
    return result;
  };

  let tempDir: string | undefined;

  try {
    tempDir = await mkdtemp(path.join(tmpdir(), "kallichore-transcribe-"));
    options.onTempDir?.(tempDir);

    const audioPath = path.join(tempDir, "audio.wav");

    if (source.kind === "instagram") {
      await fetchReelAudio(
        source,
        audioPath,
        normalizedCookies,
        runStep,
        env,
        platform,
      );
    } else {
      await convertLocalAudio(
        source.path,
        audioPath,
        runStep,
        env,
        platform,
      );
    }

    ensureActive();

    let engineResult: EngineTranscript;
    const enginePromise = Promise.resolve().then(() =>
      engine.transcribe(
        {
          audioPath,
          modelPath,
          outputDir: tempDir ?? "",
          language: normalizedLanguage,
          threads: options.threads,
        },
        { executor, env, signal: controller.signal },
      ),
    );

    try {
      engineResult = await raceWithSignal(
        enginePromise,
        controller.signal,
        createAbortError,
      );
    } catch (error) {
      if (error instanceof TranscribeError) {
        throw error;
      }

      throw new TranscribeError(
        "TRANSCRIBE_FAILED",
        `transcription failed: ${errorMessage(error)}`,
        { hint: "Check the transcription engine configuration." },
      );
    }

    ensureActive();

    const segments = engineResult.segments.map((segment) => ({
      text: segment.text,
      startMs: segment.startMs,
      endMs: segment.endMs,
    }));
    const maxEndMs = segments.reduce(
      (maximum, segment) => Math.max(maximum, segment.endMs),
      0,
    );
    const transcript: Transcript = {
      text: engineResult.text,
      segments,
      engine: engine.name,
      model: modelPath,
      source: source.kind === "instagram" ? source.url : source.path,
      ...(engineResult.language !== undefined
        ? { language: engineResult.language }
        : {}),
      ...(maxEndMs > 0 ? { durationMs: maxEndMs } : {}),
    };

    return transcript;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }

    externalSignal?.removeEventListener("abort", onExternalAbort);

    if (tempDir !== undefined && options.keepTemp !== true) {
      await rm(tempDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
  }
}

/** Transcribes an Instagram reel/post URL or an existing local media file. */
export async function transcribe(
  source: string,
  options: TranscribeOptions = {},
): Promise<Transcript> {
  return runTranscription(classifySource(source), options);
}

/** Transcribes an Instagram reel/post URL; rejects other sources. */
export async function transcribeReel(
  url: string,
  options: TranscribeOptions = {},
): Promise<Transcript> {
  const reel = parseInstagramUrl(url);

  return runTranscription(
    {
      kind: "instagram",
      id: reel.id,
      url: reel.url,
      input: url,
    },
    options,
  );
}

/** Transcribes an existing local audio/video file. */
export async function transcribeFile(
  file: string,
  options: TranscribeOptions = {},
): Promise<Transcript> {
  return runTranscription(classifyFile(file), options);
}
