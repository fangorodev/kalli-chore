import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import type {
  EngineContext,
  EngineTranscript,
  EngineTranscriptionRequest,
  TranscriptSegment,
  TranscriptionEngine,
} from "../engine.js";
import { TranscribeError } from "../errors.js";
import {
  errorMessage,
  isMissingExecutableError,
  summarizeProcessError,
} from "../executor.js";
import { resolveWhisperBinary } from "../tools.js";

const MODEL_HINT =
  "Provide --model <path> or set KALLICHORE_WHISPER_MODEL to a whisper.cpp GGML model file.";
const WHISPER_HINT =
  "Install whisper.cpp (whisper-cli) or set KALLICHORE_WHISPER_BIN to its executable.";

export interface WhisperArgsOptions {
  readonly modelPath: string;
  readonly audioPath: string;
  readonly outputPrefix: string;
  readonly language?: string;
  readonly threads?: number;
}

/** Builds the whisper-cli argument list used by the engine. */
export function buildWhisperArgs(options: WhisperArgsOptions): string[] {
  const language = options.language?.trim();
  const args = [
    "-m",
    options.modelPath,
    "-f",
    options.audioPath,
    "-l",
    language === undefined || language === "" ? "auto" : language,
    "-oj",
    "-of",
    options.outputPrefix,
    "-np",
  ];

  if (options.threads !== undefined) {
    args.push("-t", String(options.threads));
  }

  return args;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}

function readRange(record: unknown): { from: number; to: number } | undefined {
  if (!isRecord(record)) {
    return undefined;
  }

  const from = toNumber(record.from);
  const to = toNumber(record.to);

  if (from === undefined && to === undefined) {
    return undefined;
  }

  return { from: from ?? 0, to: to ?? 0 };
}

function segmentTiming(entry: Record<string, unknown>): {
  startMs: number;
  endMs: number;
} {
  const offsets = readRange(entry.offsets);

  if (offsets !== undefined) {
    return { startMs: offsets.from, endMs: offsets.to };
  }

  const timings = readRange(entry.timings);

  if (timings !== undefined) {
    // Older whisper.cpp output reports timing values in centiseconds.
    return { startMs: timings.from * 10, endMs: timings.to * 10 };
  }

  return { startMs: 0, endMs: 0 };
}

/** Parses whisper.cpp `-oj` JSON output into a normalized transcript. */
export function parseWhisperJson(raw: string): EngineTranscript {
  let data: unknown;

  try {
    data = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(`invalid whisper JSON: ${errorMessage(error)}`, { cause: error });
  }

  if (!isRecord(data)) {
    throw new Error("invalid whisper JSON: expected an object");
  }

  const transcription = Array.isArray(data.transcription)
    ? data.transcription
    : [];
  const segments: TranscriptSegment[] = [];

  for (const entry of transcription) {
    if (!isRecord(entry)) {
      continue;
    }

    const text = normalizeWhitespace(
      typeof entry.text === "string" ? entry.text : "",
    );

    if (text === "") {
      continue;
    }

    const timing = segmentTiming(entry);
    segments.push({ text, ...timing });
  }

  const text = segments.map((segment) => segment.text).join(" ");
  const language =
    isRecord(data.result) && typeof data.result.language === "string"
      ? normalizeWhitespace(data.result.language)
      : "";

  return language === ""
    ? { text, segments }
    : { text, segments, language };
}

/** Builds a transcript from whisper.cpp's plain `.txt` fallback output. */
export function parseWhisperText(raw: string): EngineTranscript {
  const text = normalizeWhitespace(raw);

  if (text === "") {
    return { text, segments: [] };
  }

  return {
    text,
    segments: [{ text, startMs: 0, endMs: 0 }],
  };
}

async function readIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return undefined;
  }
}

async function modelExists(modelPath: string): Promise<boolean> {
  try {
    return (await stat(modelPath)).isFile();
  } catch {
    return false;
  }
}

async function readEngineOutput(outputPrefix: string): Promise<EngineTranscript> {
  const jsonText = await readIfExists(`${outputPrefix}.json`);
  let jsonError: unknown;

  if (jsonText !== undefined) {
    try {
      return parseWhisperJson(jsonText);
    } catch (error) {
      jsonError = error;
    }
  }

  const text = await readIfExists(`${outputPrefix}.txt`);

  if (text !== undefined) {
    return parseWhisperText(text);
  }

  if (jsonError !== undefined) {
    throw new TranscribeError(
      "TRANSCRIBE_FAILED",
      `unable to parse whisper output: ${errorMessage(jsonError)}`,
      {
        hint: "Check that whisper-cli supports -oj JSON output or inspect its .txt output.",
      },
    );
  }

  throw new TranscribeError(
    "TRANSCRIBE_FAILED",
    "whisper-cli did not produce JSON or text output",
    {
      hint: "Check the whisper-cli version and that it supports -oj output.",
    },
  );
}

export interface WhisperCppEngineOptions {
  /** Explicit whisper-cli executable; otherwise resolved from the environment. */
  readonly binary?: string;
  readonly platform?: NodeJS.Platform;
}

/** Stateless whisper.cpp engine that shells out to `whisper-cli`. */
export class WhisperCppEngine implements TranscriptionEngine {
  readonly name = "whisper-cpp";
  readonly #binary: string | undefined;
  readonly #platform: NodeJS.Platform;

  constructor(options: WhisperCppEngineOptions = {}) {
    this.#binary = options.binary;
    this.#platform = options.platform ?? process.platform;
  }

  async transcribe(
    request: EngineTranscriptionRequest,
    context: EngineContext,
  ): Promise<EngineTranscript> {
    if (!(await modelExists(request.modelPath))) {
      throw new TranscribeError(
        "MODEL_NOT_FOUND",
        `whisper model not found: ${request.modelPath}`,
        { hint: MODEL_HINT },
      );
    }

    const binary =
      this.#binary ?? resolveWhisperBinary(context.env, this.#platform);
    const outputPrefix = path.join(request.outputDir, "transcript");
    const args = buildWhisperArgs({
      modelPath: request.modelPath,
      audioPath: request.audioPath,
      outputPrefix,
      language: request.language,
      threads: request.threads,
    });

    const result = await context.executor(binary, args, {
      env: context.env,
      signal: context.signal,
    });

    if (result.error !== undefined) {
      if (isMissingExecutableError(result.error)) {
        throw new TranscribeError(
          "MISSING_TOOL",
          `unable to run whisper-cli: ${result.error.message}`,
          { hint: WHISPER_HINT },
        );
      }

      throw new TranscribeError(
        "TRANSCRIBE_FAILED",
        `unable to run whisper-cli: ${result.error.message}`,
        { hint: WHISPER_HINT },
      );
    }

    if (result.exitCode !== 0) {
      const detail = summarizeProcessError(result.stderr);

      throw new TranscribeError(
        "TRANSCRIBE_FAILED",
        `whisper-cli failed${detail === undefined ? "" : `: ${detail}`}`,
        {
          hint: "Check that the model and audio are valid whisper.cpp inputs, or try a different model.",
        },
      );
    }

    return readEngineOutput(outputPrefix);
  }
}
