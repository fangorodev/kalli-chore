import type { Command } from "../command.js";

interface StubCommandOptions {
  readonly name: string;
  readonly summary: string;
  readonly usage: string;
  readonly packageName: string;
}

function createStubCommand({
  name,
  summary,
  usage,
  packageName,
}: StubCommandOptions): Command {
  return {
    name,
    summary,
    usage,
    run({ io }) {
      io.err(`The '${name}' command is not implemented yet.`);
      io.err(`It will delegate to the ${packageName} package once that package is available.`);
      return 1;
    },
  };
}

export const mediaCommand = createStubCommand({
  name: "media",
  summary: "Media and file processing utilities.",
  usage: "media <command> [options]",
  packageName: "media-tools",
});

export const downloadCommand = createStubCommand({
  name: "download",
  summary: "Download media from external platforms.",
  usage: "download <url> [options]",
  packageName: "downloader",
});

export const transcribeCommand = createStubCommand({
  name: "transcribe",
  summary: "Transcribe audio and video files.",
  usage: "transcribe <file> [options]",
  packageName: "transcriber-api",
});
