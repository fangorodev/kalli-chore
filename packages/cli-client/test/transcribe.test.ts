import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { TRANSCRIBER_API_BIN_ENV } from "../src/transcriber-api.js";

// Exercise the built CLI so the test covers the packaged entry point.
const cliPath = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

const FAKE_TRANSCRIBER = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_ARGV_FILE) fs.writeFileSync(process.env.FAKE_ARGV_FILE, JSON.stringify(args));
if (process.env.FAKE_STDOUT) process.stdout.write(process.env.FAKE_STDOUT);
if (process.env.FAKE_STDERR) process.stderr.write(process.env.FAKE_STDERR);
process.exit(Number(process.env.FAKE_EXIT || "0"));
`;

let workspace: string | undefined;
let fakeTranscriberBin: string | undefined;

before(async () => {
  const dir = await workspaceDir();
  fakeTranscriberBin = path.join(dir, "fake-transcriber-api");
  await writeFile(fakeTranscriberBin, FAKE_TRANSCRIBER, "utf8");
  await chmod(fakeTranscriberBin, 0o755);
});

after(async () => {
  if (workspace !== undefined) {
    await rm(workspace, { recursive: true, force: true });
  }
});

function runCli(
  args: readonly string[],
  env: NodeJS.ProcessEnv = {
    ...process.env,
    [TRANSCRIBER_API_BIN_ENV]: fakeTranscriberBin ?? "",
  },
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
  workspace ??= await mkdtemp(path.join(tmpdir(), "kallichore-cli-transcribe-"));

  return workspace;
}

describe("kallichore transcribe", () => {
  it("forwards arguments and captures stdout and stderr", async () => {
    const dir = await workspaceDir();
    const argvFile = path.join(dir, "argv.json");
    const url = "https://www.instagram.com/reel/CxYz123AbC/";

    const result = runCli(
      ["transcribe", url, "--language", "en", "--json"],
      {
        ...process.env,
        [TRANSCRIBER_API_BIN_ENV]: fakeTranscriberBin ?? "",
        FAKE_ARGV_FILE: argvFile,
        FAKE_STDOUT: "Hello world\n",
        FAKE_STDERR: "transcribe warning\n",
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "Hello world\n");
    assert.equal(result.stderr, "transcribe warning\n");
    assert.deepEqual(JSON.parse(await readFile(argvFile, "utf8")), [
      url,
      "--language",
      "en",
      "--json",
    ]);
  });

  it("forwards every allowed option verbatim after validation", async () => {
    const dir = await workspaceDir();
    const argvFile = path.join(dir, "argv-all.json");
    const options = [
      "clip.m4a",
      "-l",
      "fr",
      "-m",
      "/models/ggml-base.bin",
      "-t",
      "4",
      "-o",
      "transcript.txt",
      "--cookies",
      "/tmp/cookies.txt",
      "--timeout-ms",
      "5000",
      "--json",
      "--keep-temp",
    ];

    const result = runCli(["transcribe", ...options], {
      ...process.env,
      [TRANSCRIBER_API_BIN_ENV]: fakeTranscriberBin ?? "",
      FAKE_ARGV_FILE: argvFile,
      FAKE_STDOUT: "Wrote transcript.txt\n",
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "Wrote transcript.txt\n");
    assert.deepEqual(JSON.parse(await readFile(argvFile, "utf8")), options);
  });

  it("forwards the exit code from transcriber-api", async () => {
    const result = runCli(["transcribe", "clip.m4a"], {
      ...process.env,
      [TRANSCRIBER_API_BIN_ENV]: fakeTranscriberBin ?? "",
      FAKE_STDERR: "transcriber-api: FETCH_FAILED: boom\n",
      FAKE_EXIT: "3",
    });

    assert.equal(result.status, 3);
    assert.equal(result.stderr, "transcriber-api: FETCH_FAILED: boom\n");
  });

  it("validates transcribe arguments before spawning transcriber-api", () => {
    const missingBinaryEnv = {
      ...process.env,
      [TRANSCRIBER_API_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
    };

    const missingSource = runCli(["transcribe"], missingBinaryEnv);

    assert.equal(missingSource.status, 2);
    assert.match(missingSource.stderr, /missing source/);
    assert.doesNotMatch(missingSource.stderr, /Unable to run transcriber-api/);

    const multipleSources = runCli(
      ["transcribe", "clip.m4a", "other.mp3"],
      missingBinaryEnv,
    );

    assert.equal(multipleSources.status, 2);
    assert.match(multipleSources.stderr, /expected a single source, got 2/);

    const unknown = runCli(
      ["transcribe", "clip.m4a", "--bogus"],
      missingBinaryEnv,
    );

    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown option: --bogus/);

    const missingValue = runCli(
      ["transcribe", "clip.m4a", "--model"],
      missingBinaryEnv,
    );

    assert.equal(missingValue.status, 2);
    assert.match(missingValue.stderr, /--model requires a value/);

    const booleanValue = runCli(
      ["transcribe", "clip.m4a", "--json=true"],
      missingBinaryEnv,
    );

    assert.equal(booleanValue.status, 2);
    assert.match(booleanValue.stderr, /option --json does not take a value/);
  });

  it("explains how to locate transcriber-api when it cannot be started", () => {
    const result = runCli(["transcribe", "clip.m4a"], {
      ...process.env,
      [TRANSCRIBER_API_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unable to run transcriber-api/);
    assert.match(result.stderr, /pnpm nx build transcriber-api/);
    assert.match(result.stderr, /KALLICHORE_TRANSCRIBER_BIN/);
  });

  it("shows transcribe in help listings", () => {
    const topLevel = runCli(["help"]);

    assert.equal(topLevel.status, 0);
    assert.match(
      topLevel.stdout,
      /transcribe\s+Transcribe an Instagram reel or local audio\/video file\./,
    );

    const detail = runCli(["help", "transcribe"]);

    assert.equal(detail.status, 0);
    assert.match(
      detail.stdout,
      /Usage: kallichore transcribe <url\|file> \[options\]/,
    );
    assert.match(detail.stdout, /Transcribe an Instagram reel/);

    const inline = runCli(["transcribe", "--help"]);

    assert.equal(inline.status, 0);
    assert.equal(inline.stdout, detail.stdout);
  });
});
