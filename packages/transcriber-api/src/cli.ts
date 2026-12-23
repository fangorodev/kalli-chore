#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import process from "node:process";

import { TranscribeError } from "./errors.js";
import { errorMessage } from "./executor.js";
import { transcribe } from "./transcribe.js";

interface PackageManifest {
  readonly version?: unknown;
}

function readVersion(): string {
  // Resolves to packages/transcriber-api/package.json from dist/cli.js.
  const manifestUrl = new URL("../package.json", import.meta.url);
  const manifest = JSON.parse(
    readFileSync(manifestUrl, "utf8"),
  ) as PackageManifest;

  if (typeof manifest.version !== "string" || manifest.version === "") {
    throw new Error("Unable to determine @kallichore/transcriber-api version.");
  }

  return manifest.version;
}

const VERSION = readVersion();

const rootUsage = `transcriber-api - transcribe Instagram reels and local media

Usage:
  transcriber-api <command> [options]

Commands:
  transcribe   Transcribe an Instagram reel or local audio/video file.
  help         Show this help.
  version      Print the transcriber-api version.

Run 'transcriber-api help transcribe' for command options.
`;

const transcribeUsage = `Transcribe an Instagram reel or local audio/video file with whisper.cpp.

Usage:
  transcriber-api transcribe <url|file> [options]

Options:
  -l, --language <lang>   Spoken language code, or "auto" (default: auto).
  -m, --model <path>      whisper.cpp GGML model file.
  -t, --threads <n>       Worker threads passed to whisper-cli.
  -o, --out <file>        Write the result to a file instead of stdout.
      --json              Print or write the full transcript JSON.
      --cookies <file>    Netscape cookies.txt for login-gated reels.
      --timeout-ms <ms>   Abort after this many milliseconds.
      --keep-temp         Keep temporary audio and whisper output.
  -h, --help              Show this help.

Environment:
  KALLICHORE_DOWNLOADER_BIN  Override the downloader binary.
  KALLICHORE_FFMPEG_BIN      Override ffmpeg.
  KALLICHORE_WHISPER_BIN     Override whisper-cli.
  KALLICHORE_WHISPER_MODEL   Default whisper.cpp GGML model path.
  KALLICHORE_CACHE_DIR       Cache root for the default model path.
`;

type ValueOptionName =
  | "language"
  | "model"
  | "threads"
  | "out"
  | "cookies"
  | "timeout-ms";

type FlagOptionName = "json" | "keep-temp" | "help";

interface OptionDefinition {
  readonly name: ValueOptionName | FlagOptionName;
  readonly kind: "value" | "flag";
}

const optionDefinitions = new Map<string, OptionDefinition>();

function defineOption(
  flags: readonly string[],
  definition: OptionDefinition,
): void {
  for (const flag of flags) {
    optionDefinitions.set(flag, definition);
  }
}

defineOption(["-l", "--language"], { name: "language", kind: "value" });
defineOption(["-m", "--model"], { name: "model", kind: "value" });
defineOption(["-t", "--threads"], { name: "threads", kind: "value" });
defineOption(["-o", "--out"], { name: "out", kind: "value" });
defineOption(["--cookies"], { name: "cookies", kind: "value" });
defineOption(["--timeout-ms"], { name: "timeout-ms", kind: "value" });
defineOption(["--json"], { name: "json", kind: "flag" });
defineOption(["--keep-temp"], { name: "keep-temp", kind: "flag" });
defineOption(["-h", "--help"], { name: "help", kind: "flag" });

interface TranscribeCliOptions {
  readonly source?: string;
  readonly language?: string;
  readonly model?: string;
  readonly threads?: number;
  readonly out?: string;
  readonly json: boolean;
  readonly cookies?: string;
  readonly keepTemp: boolean;
  readonly timeoutMs?: number;
  readonly help: boolean;
}

function usageError(message: string): TranscribeError {
  return new TranscribeError("USAGE", message, {
    hint: "Run 'transcriber-api help transcribe' for usage.",
  });
}

function parsePositiveInteger(flag: string, value: string): number {
  if (!/^\d+$/.test(value.trim())) {
    throw usageError(
      `invalid value for ${flag}: ${value} (expected a positive integer)`,
    );
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw usageError(
      `invalid value for ${flag}: ${value} (expected a positive integer)`,
    );
  }

  return parsed;
}

function parseTranscribeArgs(argv: readonly string[]): TranscribeCliOptions {
  const values = new Map<ValueOptionName, string>();
  const flags = new Set<FlagOptionName>();
  const positionals: string[] = [];
  let endOfFlags = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === undefined) {
      break;
    }

    if (endOfFlags || token === "-" || !token.startsWith("-")) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      endOfFlags = true;
      continue;
    }

    const equalsIndex = token.indexOf("=");
    const flag = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
    const inlineValue =
      equalsIndex === -1 ? undefined : token.slice(equalsIndex + 1);
    const definition = optionDefinitions.get(flag);

    if (definition === undefined) {
      throw usageError(`unknown option: ${flag}`);
    }

    if (definition.kind === "flag") {
      if (inlineValue !== undefined) {
        throw usageError(`option ${flag} does not take a value`);
      }

      flags.add(definition.name as FlagOptionName);
      continue;
    }

    let value = inlineValue;

    if (value === undefined) {
      const next = argv[index + 1];

      if (next === undefined) {
        throw usageError(`${flag} requires a value`);
      }

      value = next;
      index += 1;
    }

    if (value.trim() === "") {
      throw usageError(`${flag} requires a value`);
    }

    values.set(definition.name as ValueOptionName, value);
  }

  if (flags.has("help")) {
    return {
      json: false,
      keepTemp: false,
      help: true,
    };
  }

  if (positionals.length === 0) {
    throw usageError("missing source");
  }

  if (positionals.length > 1) {
    throw usageError(
      `expected a single source, got ${positionals.length}`,
    );
  }

  const source = positionals[0];

  if (source === undefined || source.trim() === "") {
    throw usageError("missing source");
  }

  const threadsValue = values.get("threads");
  const timeoutValue = values.get("timeout-ms");

  return {
    source,
    ...(values.has("language") ? { language: values.get("language") } : {}),
    ...(values.has("model") ? { model: values.get("model") } : {}),
    ...(threadsValue !== undefined
      ? { threads: parsePositiveInteger("--threads", threadsValue) }
      : {}),
    ...(values.has("out") ? { out: values.get("out") } : {}),
    ...(values.has("cookies") ? { cookies: values.get("cookies") } : {}),
    ...(timeoutValue !== undefined
      ? { timeoutMs: parsePositiveInteger("--timeout-ms", timeoutValue) }
      : {}),
    json: flags.has("json"),
    keepTemp: flags.has("keep-temp"),
    help: false,
  };
}

function reportError(stderr: NodeJS.WriteStream, error: unknown): number {
  if (error instanceof TranscribeError) {
    stderr.write(`transcriber-api: ${error.code}: ${error.message}\n`);

    if (error.hint !== undefined) {
      stderr.write(`Hint: ${error.hint}\n`);
    }

    return error.code === "USAGE" ? 2 : 1;
  }

  stderr.write(`transcriber-api: TRANSCRIBE_FAILED: ${errorMessage(error)}\n`);
  return 1;
}

async function runTranscribe(
  args: readonly string[],
  stdout: NodeJS.WriteStream,
  stderr: NodeJS.WriteStream,
): Promise<number> {
  let options: TranscribeCliOptions;

  try {
    options = parseTranscribeArgs(args);
  } catch (error) {
    return reportError(stderr, error);
  }

  if (options.help) {
    stdout.write(transcribeUsage);
    return 0;
  }

  try {
    const transcript = await transcribe(options.source ?? "", {
      ...(options.language !== undefined ? { language: options.language } : {}),
      ...(options.model !== undefined ? { model: options.model } : {}),
      ...(options.threads !== undefined ? { threads: options.threads } : {}),
      ...(options.cookies !== undefined ? { cookies: options.cookies } : {}),
      ...(options.timeoutMs !== undefined
        ? { timeoutMs: options.timeoutMs }
        : {}),
      keepTemp: options.keepTemp,
      ...(options.keepTemp
        ? {
            onTempDir: (directory: string) => {
              stderr.write(`Kept temporary directory: ${directory}\n`);
            },
          }
        : {}),
    });

    const rendered = options.json
      ? `${JSON.stringify(transcript, null, 2)}\n`
      : transcript.text === ""
        ? "\n"
        : transcript.text.endsWith("\n")
          ? transcript.text
          : `${transcript.text}\n`;

    if (options.out !== undefined) {
      try {
        await writeFile(options.out, rendered, "utf8");
      } catch (error) {
        throw new TranscribeError(
          "TRANSCRIBE_FAILED",
          `unable to write ${options.out}: ${errorMessage(error)}`,
          { hint: "Check that the output directory exists and is writable." },
        );
      }

      stdout.write(`Wrote ${options.out}\n`);
    } else {
      stdout.write(rendered);
    }

    return 0;
  } catch (error) {
    return reportError(stderr, error);
  }
}

export async function runCli(
  argv: readonly string[],
  stdout: NodeJS.WriteStream = process.stdout,
  stderr: NodeJS.WriteStream = process.stderr,
): Promise<number> {
  const [command, ...rest] = argv;

  if (command === undefined) {
    stderr.write(rootUsage);
    return 2;
  }

  switch (command) {
    case "help":
    case "-h":
    case "--help":
      if (rest[0] === "transcribe") {
        stdout.write(transcribeUsage);
      } else {
        stdout.write(rootUsage);
      }

      return 0;
    case "version":
    case "-v":
    case "--version":
      stdout.write(`transcriber-api ${VERSION}\n`);
      return 0;
    case "transcribe":
      return runTranscribe(rest, stdout, stderr);
    default:
      stderr.write(`transcriber-api: unknown command: ${command}\n\n${rootUsage}`);
      return 2;
  }
}

async function main(): Promise<void> {
  process.exitCode = await runCli(process.argv.slice(2));
}

void main();
