import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DOWNLOADER_BIN_ENV,
  FFMPEG_BIN_ENV,
  WHISPER_BIN_ENV,
  WHISPER_MODEL_ENV,
} from "../src/tools.js";
import {
  FAKE_DOWNLOADER_SCRIPT,
  FAKE_FFMPEG_SCRIPT,
  FAKE_WHISPER_SCRIPT,
  SAMPLE_WHISPER_JSON,
  makeTempDir,
  removeTempDir,
  writeExecutable,
  writeFixture,
} from "./helpers.js";

const cliPath = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));

let workspace: string;
let modelPath: string;
let inputPath: string;
let fakeDownloader: string;
let fakeFfmpeg: string;
let fakeWhisper: string;
let counter = 0;

before(async () => {
  assert.ok(
    existsSync(cliPath),
    `built CLI not found at ${cliPath}; run 'pnpm nx build transcriber-api'`,
  );
  workspace = await makeTempDir("kallichore-transcriber-cli-");
  modelPath = await writeFixture(workspace, "ggml-base.bin", "fake-model");
  inputPath = await writeFixture(workspace, "clip.m4a", "fake-audio");
  fakeDownloader = await writeExecutable(
    workspace,
    "fake-downloader",
    FAKE_DOWNLOADER_SCRIPT,
  );
  fakeFfmpeg = await writeExecutable(
    workspace,
    "fake-ffmpeg",
    FAKE_FFMPEG_SCRIPT,
  );
  fakeWhisper = await writeExecutable(
    workspace,
    "fake-whisper",
    FAKE_WHISPER_SCRIPT,
  );
});

after(async () => {
  await removeTempDir(workspace);
});

function workspaceFile(name: string): string {
  counter += 1;
  return path.join(workspace, `${counter}-${name}`);
}

function baseEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    [DOWNLOADER_BIN_ENV]: fakeDownloader,
    [FFMPEG_BIN_ENV]: fakeFfmpeg,
    [WHISPER_BIN_ENV]: fakeWhisper,
    [WHISPER_MODEL_ENV]: modelPath,
    FAKE_WHISPER_JSON: SAMPLE_WHISPER_JSON,
    ...overrides,
  };
}

function runCli(
  args: readonly string[],
  env: NodeJS.ProcessEnv = baseEnv(),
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

describe("transcriber-api CLI", () => {
  it("prints help and version", () => {
    const version = runCli(["version"]);

    assert.equal(version.status, 0);
    assert.equal(version.stdout, "transcriber-api 0.1.0\n");

    const root = runCli(["help"]);

    assert.equal(root.status, 0);
    assert.match(root.stdout, /transcribe\s+Transcribe an Instagram reel/);

    const detail = runCli(["help", "transcribe"]);

    assert.equal(detail.status, 0);
    assert.match(detail.stdout, /Usage:\n\s+transcriber-api transcribe <url\|file>/);
    assert.match(detail.stdout, /KALLICHORE_WHISPER_MODEL/);

    const inline = runCli(["transcribe", "--help"]);

    assert.equal(inline.status, 0);
    assert.equal(inline.stdout, detail.stdout);
  });

  it("prints transcript text by default", () => {
    const result = runCli([
      "transcribe",
      inputPath,
      "--language",
      "en",
      "--threads",
      "2",
    ]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "Hello world from the reel\n");
    assert.equal(result.stderr, "");
  });

  it("prints the full JSON result with --json", () => {
    const result = runCli(["transcribe", inputPath, "--json"]);

    assert.equal(result.status, 0, result.stderr);

    const parsed = JSON.parse(result.stdout) as {
      text: string;
      source: string;
      engine: string;
      segments: unknown[];
    };

    assert.equal(parsed.text, "Hello world from the reel");
    assert.equal(parsed.source, path.resolve(inputPath));
    assert.equal(parsed.engine, "whisper-cpp");
    assert.equal(parsed.segments.length, 2);
  });

  it("writes text or JSON to --out and prints the path", async () => {
    const textOut = workspaceFile("transcript.txt");
    const textResult = runCli([
      "transcribe",
      inputPath,
      "-o",
      textOut,
    ]);

    assert.equal(textResult.status, 0, textResult.stderr);
    assert.equal(textResult.stdout, `Wrote ${textOut}\n`);
    assert.equal(await readFile(textOut, "utf8"), "Hello world from the reel\n");

    const jsonOut = workspaceFile("transcript.json");
    const jsonResult = runCli([
      "transcribe",
      inputPath,
      "--json",
      "--out",
      jsonOut,
    ]);

    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    assert.equal(jsonResult.stdout, `Wrote ${jsonOut}\n`);

    const parsed = JSON.parse(await readFile(jsonOut, "utf8")) as {
      text: string;
    };

    assert.equal(parsed.text, "Hello world from the reel");
  });

  it("returns exit code 2 for usage errors without running tools", () => {
    const argsFile = workspaceFile("never-args.json");
    const env = baseEnv({ FAKE_FFMPEG_ARGS: argsFile });

    const noArgs = runCli([], env);
    assert.equal(noArgs.status, 2);
    assert.match(noArgs.stderr, /transcriber-api <command>/);

    const missingSource = runCli(["transcribe"], env);
    assert.equal(missingSource.status, 2);
    assert.match(missingSource.stderr, /USAGE: missing source/);

    const multipleSources = runCli(["transcribe", inputPath, inputPath], env);
    assert.equal(multipleSources.status, 2);
    assert.match(multipleSources.stderr, /expected a single source, got 2/);

    const unknown = runCli(["transcribe", inputPath, "--bogus"], env);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown option: --bogus/);

    const missingValue = runCli(["transcribe", inputPath, "--model"], env);
    assert.equal(missingValue.status, 2);
    assert.match(missingValue.stderr, /--model requires a value/);

    const badThreads = runCli(["transcribe", inputPath, "-t", "0"], env);
    assert.equal(badThreads.status, 2);
    assert.match(badThreads.stderr, /invalid value for --threads: 0/);

    const badTimeout = runCli(
      ["transcribe", inputPath, "--timeout-ms=nope"],
      env,
    );
    assert.equal(badTimeout.status, 2);
    assert.match(badTimeout.stderr, /invalid value for --timeout-ms: nope/);

    const flagValue = runCli(["transcribe", inputPath, "--json=true"], env);
    assert.equal(flagValue.status, 2);
    assert.match(flagValue.stderr, /option --json does not take a value/);

    assert.equal(existsSync(argsFile), false);
  });

  it("prints coded runtime errors with hints and exits 1", () => {
    const result = runCli(["transcribe", inputPath], {
      ...baseEnv(),
      [WHISPER_MODEL_ENV]: path.join(workspace, "nope.bin"),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /transcriber-api: MODEL_NOT_FOUND:/);
    assert.match(result.stderr, /Hint: .*KALLICHORE_WHISPER_MODEL/);
  });

  it("keeps the temp directory with --keep-temp", async () => {
    const result = runCli(["transcribe", inputPath, "--keep-temp"]);
    const match = /Kept temporary directory: (.+)\n/.exec(result.stderr);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "Hello world from the reel\n");
    assert.ok(match !== null);
    const keptDir = match[1]?.trim();

    assert.ok(keptDir !== undefined);
    assert.equal(existsSync(keptDir), true);
    await rm(keptDir, { recursive: true, force: true });
  });
});
