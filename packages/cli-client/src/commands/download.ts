import { hasHelpFlag, parseArgs, UsageError, type OptionDefinition } from "../args.js";
import type {
  Command,
  CommandContext,
  CommandIO,
  CommandSummary,
} from "../command.js";
import { runDownloader } from "../downloader.js";

const fetchCommand: CommandSummary = {
  name: "fetch",
  summary: "Fetch a single Instagram reel to a local file.",
  usage: "fetch <url> --output <path> [options]",
};

const subcommands: readonly CommandSummary[] = [fetchCommand];

const fetchOptions: readonly OptionDefinition[] = [
  { name: "output", flags: ["-o", "--output"], kind: "value" },
  { name: "cookies", flags: ["--cookies"], kind: "value" },
  { name: "audio-wav", flags: ["--audio-wav"], kind: "flag" },
  { name: "help", flags: ["-h", "--help"], kind: "flag" },
];

function validateFetchArgs(args: readonly string[]): void {
  const parsed = parseArgs(args, { options: fetchOptions });

  if (parsed.flags.has("help")) {
    return;
  }

  if (!parsed.values.has("output")) {
    throw new UsageError("missing required option: --output");
  }

  if (parsed.positionals.length === 0) {
    throw new UsageError("missing URL");
  }

  if (parsed.positionals.length > 1) {
    throw new UsageError(`expected a single URL, got ${parsed.positionals.length}`);
  }
}

function writeOverview(write: (message?: string) => void): void {
  write("Usage: kallichore download <command> [options]");
  write();
  write("Download media from external platforms, provided by the downloader package.");
  write();
  write("Commands:");

  const nameWidth = Math.max(...subcommands.map((subcommand) => subcommand.name.length)) + 2;

  for (const subcommand of subcommands) {
    write(`  ${subcommand.name.padEnd(nameWidth)} ${subcommand.summary}`);
  }

  write();
  write("Run 'kallichore download help <command>' for details about a command.");
}

function writeSubcommandHelp(io: CommandIO, subcommand: CommandSummary): void {
  io.out(`Usage: kallichore download ${subcommand.usage}`);
  io.out();
  io.out(subcommand.summary);
  io.out();
  io.out(`Run 'downloader help ${subcommand.name}' for the full option list.`);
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
    const result = runDownloader(args);

    writeCaptured(context.io.out, result.stdout);
    writeCaptured(context.io.err, result.stderr);

    return result.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    context.io.err(`Unable to run downloader: ${message}`);
    context.io.err(
      "Build it with 'pnpm nx build downloader' or set KALLICHORE_DOWNLOADER_BIN.",
    );
    return 1;
  }
}

export const downloadCommand: Command = {
  name: "download",
  summary: "Download media from external platforms.",
  usage: "download <command> [options]",
  subcommands,
  run(context) {
    const [name, ...rest] = context.args;

    if (name === undefined) {
      writeOverview(context.io.err);
      return 2;
    }

    if (name === "--help" || name === "-h") {
      writeOverview(context.io.out);
      return 0;
    }

    if (name === "help") {
      const [requested] = rest;

      if (requested === undefined) {
        writeOverview(context.io.out);
        return 0;
      }

      const subcommand = subcommands.find((candidate) => candidate.name === requested);

      if (subcommand === undefined) {
        context.io.err(`Unknown download command: ${requested}`);
        writeOverview(context.io.err);
        return 2;
      }

      writeSubcommandHelp(context.io, subcommand);
      return 0;
    }

    const subcommand = subcommands.find((candidate) => candidate.name === name);

    if (subcommand === undefined) {
      context.io.err(`Unknown download command: ${name}`);
      writeOverview(context.io.err);
      return 2;
    }

    if (hasHelpFlag(rest)) {
      return forward(context, [subcommand.name, ...rest]);
    }

    try {
      validateFetchArgs(rest);
    } catch (error) {
      if (error instanceof UsageError) {
        context.io.err(`kallichore: ${error.message}`);
        context.io.err(`Run 'kallichore download help ${subcommand.name}' for usage.`);
        return 2;
      }

      throw error;
    }

    return forward(context, [subcommand.name, ...rest]);
  },
};
