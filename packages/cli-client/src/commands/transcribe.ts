import { parseArgs, UsageError, type OptionDefinition } from "../args.js";
import type { Command, CommandContext } from "../command.js";
import { runTranscriberApi } from "../transcriber-api.js";

const transcribeOptions: readonly OptionDefinition[] = [
  { name: "language", flags: ["-l", "--language"], kind: "value" },
  { name: "model", flags: ["-m", "--model"], kind: "value" },
  { name: "threads", flags: ["-t", "--threads"], kind: "value" },
  { name: "out", flags: ["-o", "--out"], kind: "value" },
  { name: "cookies", flags: ["--cookies"], kind: "value" },
  { name: "timeout-ms", flags: ["--timeout-ms"], kind: "value" },
  { name: "json", flags: ["--json"], kind: "flag" },
  { name: "keep-temp", flags: ["--keep-temp"], kind: "flag" },
  { name: "help", flags: ["-h", "--help"], kind: "flag" },
];

function validateTranscribeArgs(args: readonly string[]): void {
  const parsed = parseArgs(args, { options: transcribeOptions });

  if (parsed.flags.has("help")) {
    return;
  }

  if (parsed.positionals.length === 0) {
    throw new UsageError("missing source");
  }

  if (parsed.positionals.length > 1) {
    throw new UsageError(
      `expected a single source, got ${parsed.positionals.length}`,
    );
  }
}

function writeCaptured(write: (message?: string) => void, text: string): void {
  const trimmed = text.replace(/\n+$/, "");

  if (trimmed === "") {
    return;
  }

  for (const line of trimmed.split("\n")) {
    write(line);
  }
}

function forward(context: CommandContext, args: readonly string[]): number {
  try {
    const result = runTranscriberApi(args);

    writeCaptured(context.io.out, result.stdout);
    writeCaptured(context.io.err, result.stderr);

    return result.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    context.io.err(`Unable to run transcriber-api: ${message}`);
    context.io.err(
      "Build it with 'pnpm nx build transcriber-api' or set KALLICHORE_TRANSCRIBER_BIN.",
    );
    return 1;
  }
}

export const transcribeCommand: Command = {
  name: "transcribe",
  summary: "Transcribe an Instagram reel or local audio/video file.",
  usage: "transcribe <url|file> [options]",
  run(context) {
    try {
      validateTranscribeArgs(context.args);
    } catch (error) {
      if (error instanceof UsageError) {
        context.io.err(`kallichore: ${error.message}`);
        context.io.err("Run 'kallichore help transcribe' for usage.");
        return 2;
      }

      throw error;
    }

    return forward(context, context.args);
  },
};
