import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { DOWNLOADER_BIN_ENV } from "../src/downloader.js";

// Exercise the built CLI so the test covers the packaged entry point.
const cliPath = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const downloaderBin = path.join(
  repoRoot,
  "packages/downloader/dist",
  process.platform === "win32" ? "downloader.exe" : "downloader",
);

const FAKE_DOWNLOADER = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_ARGV_FILE) fs.writeFileSync(process.env.FAKE_ARGV_FILE, JSON.stringify(args));
if (process.env.FAKE_STDOUT) process.stdout.write(process.env.FAKE_STDOUT);
if (process.env.FAKE_STDERR) process.stderr.write(process.env.FAKE_STDERR);
process.exit(Number(process.env.FAKE_EXIT || "0"));
`;

const FAKE_YTDLP = `#!/bin/sh
set -eu
out=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "-o" ] || [ "$prev" = "--output" ]; then out="$arg"; fi
  prev="$arg"
done
if [ -z "$out" ]; then
  echo "fake yt-dlp: missing output" >&2
  exit 1
fi
printf 'fake-media-bytes' > "$out"
`;

let workspace: string | undefined;
let fakeDownloaderBin: string | undefined;

before(async () => {
  assert.ok(
    existsSync(downloaderBin),
    `downloader binary not found at ${downloaderBin}; run 'pnpm nx build downloader'`,
  );

  const dir = await workspaceDir();
  fakeDownloaderBin = path.join(dir, "fake-downloader");
  await writeFile(fakeDownloaderBin, FAKE_DOWNLOADER, "utf8");
  await chmod(fakeDownloaderBin, 0o755);
});

after(async () => {
  if (workspace !== undefined) {
    await rm(workspace, { recursive: true, force: true });
  }
});

function runCli(
  args: readonly string[],
  env: NodeJS.ProcessEnv = { ...process.env, [DOWNLOADER_BIN_ENV]: fakeDownloaderBin },
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
    env,
  });

  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

async function workspaceDir(): Promise<string> {
  workspace ??= await mkdtemp(path.join(tmpdir(), "kallichore-cli-download-"));

  return workspace;
}

describe("kallichore download", () => {
  it("forwards fetch arguments and captures stdout and stderr", async () => {
    const dir = await workspaceDir();
    const argvFile = path.join(dir, "argv.json");
    const url = "https://www.instagram.com/reel/CxYz123AbC/";

    const result = runCli(
      ["download", "fetch", url, "--output", path.join(dir, "reel.mp4")],
      {
        ...process.env,
        [DOWNLOADER_BIN_ENV]: fakeDownloaderBin ?? "",
        FAKE_ARGV_FILE: argvFile,
        FAKE_STDOUT: "Wrote /tmp/reel.mp4\n",
        FAKE_STDERR: "download warning\n",
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "Wrote /tmp/reel.mp4\n");
    assert.equal(result.stderr, "download warning\n");
    assert.deepEqual(JSON.parse(await readFile(argvFile, "utf8")), [
      "fetch",
      url,
      "--output",
      path.join(dir, "reel.mp4"),
    ]);
  });

  it("forwards the exit code from downloader", async () => {
    const dir = await workspaceDir();

    const result = runCli(
      [
        "download",
        "fetch",
        "https://www.instagram.com/reel/AbC/",
        "--output",
        path.join(dir, "reel.mp4"),
      ],
      {
        ...process.env,
        [DOWNLOADER_BIN_ENV]: fakeDownloaderBin ?? "",
        FAKE_STDERR: "downloader: boom\n",
        FAKE_EXIT: "3",
      },
    );

    assert.equal(result.status, 3);
    assert.equal(result.stderr, "downloader: boom\n");
  });

  it("forwards options verbatim after validation", async () => {
    const dir = await workspaceDir();
    const argvFile = path.join(dir, "argv-verbatim.json");
    const output = path.join(dir, "verbatim.wav");
    const url = "https://www.instagram.com/reel/CxYz123AbC/";

    const result = runCli(
      [
        "download",
        "fetch",
        "--audio-wav",
        "--cookies",
        "/tmp/cookies.txt",
        "-o",
        output,
        url,
      ],
      {
        ...process.env,
        [DOWNLOADER_BIN_ENV]: fakeDownloaderBin ?? "",
        FAKE_ARGV_FILE: argvFile,
        FAKE_STDOUT: `Wrote ${output}\n`,
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `Wrote ${output}\n`);
    assert.deepEqual(JSON.parse(await readFile(argvFile, "utf8")), [
      "fetch",
      "--audio-wav",
      "--cookies",
      "/tmp/cookies.txt",
      "-o",
      output,
      url,
    ]);
  });

  it("validates fetch arguments before spawning downloader", () => {
    const missingBinaryEnv = {
      ...process.env,
      [DOWNLOADER_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
    };
    const url = "https://www.instagram.com/reel/AbC/";
    const missingOutput = runCli(["download", "fetch", url], missingBinaryEnv);

    assert.equal(missingOutput.status, 2);
    assert.match(missingOutput.stderr, /missing required option: --output/);
    assert.doesNotMatch(missingOutput.stderr, /Unable to run downloader/);

    const missingUrl = runCli(["download", "fetch", "-o", "out.mp4"], missingBinaryEnv);

    assert.equal(missingUrl.status, 2);
    assert.match(missingUrl.stderr, /missing URL/);
    assert.doesNotMatch(missingUrl.stderr, /Unable to run downloader/);

    const multipleUrls = runCli(
      ["download", "fetch", "-o", "out.mp4", url, url],
      missingBinaryEnv,
    );

    assert.equal(multipleUrls.status, 2);
    assert.match(multipleUrls.stderr, /expected a single URL, got 2/);

    const unknown = runCli(
      ["download", "fetch", "--bogus", "-o", "out.mp4", url],
      missingBinaryEnv,
    );

    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown option: --bogus/);

    const missingValue = runCli(
      ["download", "fetch", "-o", "out.mp4", url, "--cookies"],
      missingBinaryEnv,
    );

    assert.equal(missingValue.status, 2);
    assert.match(missingValue.stderr, /--cookies requires a value/);

    const booleanValue = runCli(
      ["download", "fetch", "--audio-wav=true", "-o", "out.mp4", url],
      missingBinaryEnv,
    );

    assert.equal(booleanValue.status, 2);
    assert.match(booleanValue.stderr, /option --audio-wav does not take a value/);
  });

  it("explains how to locate the binary when it cannot be started", async () => {
    const dir = await workspaceDir();

    const result = runCli(
      ["download", "fetch", "https://www.instagram.com/reel/AbC/", "--output", path.join(dir, "x.mp4")],
      {
        ...process.env,
        [DOWNLOADER_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
      },
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unable to run downloader/);
    assert.match(result.stderr, /pnpm nx build downloader/);
    assert.match(result.stderr, /KALLICHORE_DOWNLOADER_BIN/);
  });

  it("downloads a reel through the sibling build", async () => {
    const dir = await workspaceDir();
    const fakeYtDlp = path.join(dir, "fake-yt-dlp");
    await writeFile(fakeYtDlp, FAKE_YTDLP, "utf8");
    await chmod(fakeYtDlp, 0o755);

    const result = runCli(
      ["download", "fetch", "https://www.instagram.com/reel/CxYz123AbC/?utm_source=ig", "-o", dir],
      {
        ...process.env,
        [DOWNLOADER_BIN_ENV]: downloaderBin,
        KALLICHORE_YTDLP_BIN: fakeYtDlp,
      },
    );

    const output = path.join(dir, "CxYz123AbC.mp4");

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `Wrote ${output}\n`);
    assert.equal(result.stderr, "");
    assert.equal(await readFile(output, "utf8"), "fake-media-bytes");
  });

  it("shows the download subcommands in help", () => {
    const topLevel = runCli(["help"]);

    assert.equal(topLevel.status, 0);
    assert.match(topLevel.stdout, /download\s+Download media from external platforms\./);

    const group = runCli(["help", "download"]);

    assert.equal(group.status, 0);
    assert.match(group.stdout, /fetch\s+Fetch a single Instagram reel/);
    assert.match(group.stdout, /kallichore download help <command>/);

    const detail = runCli(["download", "help", "fetch"]);

    assert.equal(detail.status, 0);
    assert.match(detail.stdout, /Usage: kallichore download fetch <url>/);

    const shortDetail = runCli(["download", "help"]);

    assert.equal(shortDetail.status, 0);
    assert.match(shortDetail.stdout, /Usage: kallichore download <command>/);

    const overview = runCli(["download", "--help"]);

    assert.equal(overview.status, 0);
    assert.match(overview.stdout, /Usage: kallichore download <command>/);
    assert.match(overview.stdout, /fetch/);
  });

  it("forwards subcommand help to downloader", () => {
    const env = { ...process.env, [DOWNLOADER_BIN_ENV]: downloaderBin };
    const longHelp = runCli(["download", "fetch", "--help"], env);

    assert.equal(longHelp.status, 0, longHelp.stderr);
    assert.equal(longHelp.stderr, "");
    assert.match(longHelp.stdout, /Usage:\n\s+downloader fetch <url>/);
    assert.match(longHelp.stdout, /Accepted URLs: instagram.com/);

    const shortHelp = runCli(["download", "fetch", "-h"], env);

    assert.equal(shortHelp.status, 0, shortHelp.stderr);
    assert.equal(shortHelp.stdout, longHelp.stdout);
  });

  it("prints usage for missing or unknown subcommands", () => {
    const bare = runCli(["download"]);

    assert.equal(bare.status, 2);
    assert.match(bare.stderr, /Usage: kallichore download <command>/);

    const unknown = runCli(["download", "nope"]);

    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Unknown download command: nope/);
    assert.match(unknown.stderr, /Usage: kallichore download <command>/);
  });
});
