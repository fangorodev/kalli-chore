import { hasHelpFlag, parseArgs, UsageError, type OptionDefinition } from "../args.js";
import type {
  Command,
  CommandContext,
  CommandIO,
  CommandSummary,
} from "../command.js";
import { runMediaTools } from "../media-tools.js";

const imageToPdfCommand: CommandSummary = {
  name: "image-to-pdf",
  summary: "Convert one or more images into a single PDF.",
  usage: "image-to-pdf --output <file.pdf> [options] <image...>",
};

const subcommands: readonly CommandSummary[] = [imageToPdfCommand];

const imageToPdfOptions: readonly OptionDefinition[] = [
  { name: "output", flags: ["-o", "--output"], kind: "value" },
  {
    name: "page-size",
    flags: ["--page-size"],
    kind: "value",
    choices: ["a4", "letter", "image"],
    caseInsensitive: true,
  },
  { name: "help", flags: ["-h", "--help"], kind: "flag" },
];

function validateImageToPdfArgs(args: readonly string[]): void {
  const parsed = parseArgs(args, { options: imageToPdfOptions });

  if (parsed.flags.has("help")) {
    return;
  }

  if (!parsed.values.has("output")) {
    throw new UsageError("missing required option: --output");
  }

  if (parsed.positionals.length === 0) {
    throw new UsageError("missing input images");
  }
}

function writeOverview(write: (message?: string) => void): void {
  write("Usage: kallichore media <command> [options]");
  write();
  write("Media and file processing utilities, provided by the media-tools package.");
  write();
  write("Commands:");

  const nameWidth = Math.max(...subcommands.map((subcommand) => subcommand.name.length)) + 2;

  for (const subcommand of subcommands) {
    write(`  ${subcommand.name.padEnd(nameWidth)} ${subcommand.summary}`);
  }

  write();
  write("Run 'kallichore media help <command>' for details about a command.");
}

function writeSubcommandHelp(io: CommandIO, subcommand: CommandSummary): void {
  io.out(`Usage: kallichore media ${subcommand.usage}`);
  io.out();
  io.out(subcommand.summary);
  io.out();
  io.out(`Run 'media-tools help ${subcommand.name}' for the full option list.`);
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
    const result = runMediaTools(args);

    writeCaptured(context.io.out, result.stdout);
    writeCaptured(context.io.err, result.stderr);

    return result.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    context.io.err(`Unable to run media-tools: ${message}`);
    context.io.err(
      "Build it with 'pnpm nx build media-tools' or set KALLICHORE_MEDIA_TOOLS_BIN.",
    );
    return 1;
  }
}

export const mediaCommand: Command = {
  name: "media",
  summary: "Media and file processing utilities.",
  usage: "media <command> [options]",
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
        context.io.err(`Unknown media command: ${requested}`);
        writeOverview(context.io.err);
        return 2;
      }

      writeSubcommandHelp(context.io, subcommand);
      return 0;
    }

    const subcommand = subcommands.find((candidate) => candidate.name === name);

    if (subcommand === undefined) {
      context.io.err(`Unknown media command: ${name}`);
      writeOverview(context.io.err);
      return 2;
    }

    if (hasHelpFlag(rest)) {
      return forward(context, [subcommand.name, ...rest]);
    }

    try {
      validateImageToPdfArgs(rest);
    } catch (error) {
      if (error instanceof UsageError) {
        context.io.err(`kallichore: ${error.message}`);
        context.io.err(`Run 'kallichore media help ${subcommand.name}' for usage.`);
        return 2;
      }

      throw error;
    }

    return forward(context, [subcommand.name, ...rest]);
  },
};
