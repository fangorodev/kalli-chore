import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import type { TranscriptionEngine } from "../src/engine.js";
import { TranscribeError } from "../src/errors.js";
import {
  transcribe,
  transcribeFile,
  transcribeReel,
} from "../src/transcribe.js";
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

const CANONICAL_URL = "https://www.instagram.com/reel/CxYz123AbC/";

let workspace: string;
let modelPath: string;
let inputPath: string;
let fakeDownloader: string;
let fakeFfmpeg: string;
let fakeWhisper: string;
let counter = 0;

before(async () => {
  workspace = await makeTempDir("kallichore-transcribe-");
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

function assertTranscribeError(error: unknown, code: string): TranscribeError {
  assert.ok(error instanceof TranscribeError);
  assert.equal(error.code, code);
  return error;
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8")) as unknown;
}

describe("transcribe reel integration", () => {
  it("fetches canonical URL audio from downloader and transcribes it", async () => {
    const downloaderArgsFile = workspaceFile("downloader-args.json");
    const whisperArgsFile = workspaceFile("whisper-args.json");
    const cookies = await writeFixture(workspace, "cookies.txt", "# cookies");
    let capturedTempDir: string | undefined;

    const transcript = await transcribeReel(
      "https://m.instagram.com/reels/CxYz123AbC/?utm_source=ig",
      {
        model: modelPath,
        cookies,
        language: "en",
        threads: 2,
        env: baseEnv({
          FAKE_DOWNLOADER_ARGS: downloaderArgsFile,
          FAKE_WHISPER_ARGS: whisperArgsFile,
        }),
        onTempDir: (directory) => {
          capturedTempDir = directory;
        },
      },
    );

    assert.ok(capturedTempDir !== undefined);
    const tempDir = capturedTempDir;

    assert.deepEqual(await readJson(downloaderArgsFile), [
      "fetch",
      CANONICAL_URL,
      "--output",
      path.join(tempDir, "audio.wav"),
      "--audio-wav",
      "--cookies",
      cookies,
    ]);
    assert.deepEqual(await readJson(whisperArgsFile), [
      "-m",
      modelPath,
      "-f",
      path.join(tempDir, "audio.wav"),
      "-l",
      "en",
      "-oj",
      "-of",
      path.join(tempDir, "transcript"),
      "-np",
      "-t",
      "2",
    ]);

    assert.deepEqual(transcript, {
      text: "Hello world from the reel",
      segments: [
        { text: "Hello world", startMs: 0, endMs: 1200 },
        { text: "from the reel", startMs: 1200, endMs: 2400 },
      ],
      language: "en",
      engine: "whisper-cpp",
      model: modelPath,
      source: CANONICAL_URL,
      durationMs: 2400,
    });
    assert.equal(existsSync(tempDir), false);
  });

  it("converts local files to 16 kHz mono PCM WAV with ffmpeg", async () => {
    const ffmpegArgsFile = workspaceFile("ffmpeg-args.json");
    const whisperArgsFile = workspaceFile("whisper-args-local.json");
    let capturedTempDir: string | undefined;

    const transcript = await transcribeFile(inputPath, {
      model: modelPath,
      env: baseEnv({
        FAKE_FFMPEG_ARGS: ffmpegArgsFile,
        FAKE_WHISPER_ARGS: whisperArgsFile,
      }),
      onTempDir: (directory) => {
        capturedTempDir = directory;
      },
    });

    assert.ok(capturedTempDir !== undefined);
    const tempDir = capturedTempDir;

    assert.deepEqual(await readJson(ffmpegArgsFile), [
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
      path.join(tempDir, "audio.wav"),
    ]);
    assert.deepEqual(await readJson(whisperArgsFile), [
      "-m",
      modelPath,
      "-f",
      path.join(tempDir, "audio.wav"),
      "-l",
      "auto",
      "-oj",
      "-of",
      path.join(tempDir, "transcript"),
      "-np",
    ]);
    assert.equal(transcript.source, path.resolve(inputPath));
    assert.equal(transcript.text, "Hello world from the reel");
    assert.equal(existsSync(tempDir), false);
  });
});

describe("transcribe failures", () => {
  it("maps downloader runtime failures to FETCH_FAILED without leaking cookies paths", async () => {
    const cookies = await writeFixture(workspace, "secret-cookies.txt", "secret");
    let capturedTempDir: string | undefined;

    await assert.rejects(
      () =>
        transcribeReel(CANONICAL_URL, {
          model: modelPath,
          cookies,
          env: baseEnv({
            FAKE_DOWNLOADER_EXIT: "1",
            FAKE_DOWNLOADER_STDERR: `login required for ${cookies}\n`,
          }),
          onTempDir: (directory) => {
            capturedTempDir = directory;
          },
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "FETCH_FAILED");
        assert.match(typed.message, /login required for <cookies>/);
        assert.doesNotMatch(typed.message, new RegExp(cookies));
        assert.match(typed.hint ?? "", /--cookies/);
        assert.doesNotMatch(typed.hint ?? "", new RegExp(cookies));
        return true;
      },
    );

    assert.ok(capturedTempDir !== undefined);
    assert.equal(existsSync(capturedTempDir), false);
  });

  it("maps downloader usage exit code 2 to FETCH_FAILED", async () => {
    await assert.rejects(
      () =>
        transcribeReel(CANONICAL_URL, {
          model: modelPath,
          env: baseEnv({
            FAKE_DOWNLOADER_EXIT: "2",
            FAKE_DOWNLOADER_STDERR: "downloader: unknown option\n",
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "FETCH_FAILED");
        assert.match(typed.message, /rejected the fetch request/);
        assert.match(typed.hint ?? "", /pnpm nx build downloader/);
        return true;
      },
    );
  });

  it("reports a missing downloader binary as MISSING_TOOL", async () => {
    await assert.rejects(
      () =>
        transcribeReel(CANONICAL_URL, {
          model: modelPath,
          env: baseEnv({
            [DOWNLOADER_BIN_ENV]: path.join(workspace, "no-downloader"),
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "MISSING_TOOL");
        assert.match(typed.hint ?? "", /KALLICHORE_DOWNLOADER_BIN/);
        return true;
      },
    );
  });

  it("maps ffmpeg failures to AUDIO_FAILED", async () => {
    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          model: modelPath,
          env: baseEnv({
            FAKE_FFMPEG_EXIT: "1",
            FAKE_FFMPEG_STDERR: "boom: ffmpeg rejected the file\n",
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "AUDIO_FAILED");
        assert.match(typed.message, /boom: ffmpeg rejected the file/);
        return true;
      },
    );
  });

  it("reports missing ffmpeg and whisper tools as MISSING_TOOL", async () => {
    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          model: modelPath,
          env: baseEnv({
            [FFMPEG_BIN_ENV]: path.join(workspace, "no-ffmpeg"),
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "MISSING_TOOL");
        assert.match(typed.hint ?? "", /KALLICHORE_FFMPEG_BIN/);
        return true;
      },
    );

    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          model: modelPath,
          env: baseEnv({
            [WHISPER_BIN_ENV]: path.join(workspace, "no-whisper"),
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "MISSING_TOOL");
        assert.match(typed.hint ?? "", /KALLICHORE_WHISPER_BIN/);
        return true;
      },
    );
  });

  it("reports a missing model before running audio tools", async () => {
    const ffmpegArgsFile = workspaceFile("never-ffmpeg.json");

    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          env: baseEnv({
            [WHISPER_MODEL_ENV]: path.join(workspace, "missing-model.bin"),
            FAKE_FFMPEG_ARGS: ffmpegArgsFile,
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "MODEL_NOT_FOUND");
        assert.match(typed.hint ?? "", /KALLICHORE_WHISPER_MODEL/);
        return true;
      },
    );

    assert.equal(existsSync(ffmpegArgsFile), false);
  });

  it("maps whisper-cli failures to TRANSCRIBE_FAILED", async () => {
    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          model: modelPath,
          env: baseEnv({
            FAKE_WHISPER_EXIT: "1",
            FAKE_WHISPER_STDERR: "nope: whisper could not decode\n",
          }),
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "TRANSCRIBE_FAILED");
        assert.match(typed.message, /nope: whisper could not decode/);
        return true;
      },
    );
  });

  it("rejects non-instagram sources in transcribeReel", async () => {
    await assert.rejects(
      () =>
        transcribeReel("https://example.com/reel/AbC/", {
          model: modelPath,
          env: baseEnv(),
        }),
      (error: unknown) => {
        assertTranscribeError(error, "UNSUPPORTED_SOURCE");
        return true;
      },
    );
  });
});

describe("temp lifecycle, timeout, and engine seam", () => {
  it("keeps temporary files when keepTemp is enabled", async () => {
    let capturedTempDir: string | undefined;

    try {
      await transcribeFile(inputPath, {
        model: modelPath,
        keepTemp: true,
        env: baseEnv(),
        onTempDir: (directory) => {
          capturedTempDir = directory;
        },
      });

      assert.ok(capturedTempDir !== undefined);
      assert.equal(existsSync(capturedTempDir), true);
      assert.equal(existsSync(path.join(capturedTempDir, "audio.wav")), true);
      assert.equal(
        existsSync(path.join(capturedTempDir, "transcript.json")),
        true,
      );
    } finally {
      if (capturedTempDir !== undefined) {
        await removeTempDir(capturedTempDir);
      }
    }
  });

  it("times out long-running tools and cleans up the temp directory", async () => {
    let capturedTempDir: string | undefined;

    await assert.rejects(
      () =>
        transcribeReel(CANONICAL_URL, {
          model: modelPath,
          timeoutMs: 100,
          env: baseEnv({ FAKE_DOWNLOADER_SLEEP_MS: "1000" }),
          onTempDir: (directory) => {
            capturedTempDir = directory;
          },
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "TRANSCRIBE_FAILED");
        assert.match(typed.message, /timed out after 100 ms/);
        return true;
      },
    );

    assert.ok(capturedTempDir !== undefined);
    assert.equal(existsSync(capturedTempDir), false);
  });

  it("honors an aborted signal and cleans up the temp directory", async () => {
    const controller = new AbortController();
    controller.abort();
    let capturedTempDir: string | undefined;

    await assert.rejects(
      () =>
        transcribeFile(inputPath, {
          model: modelPath,
          signal: controller.signal,
          env: baseEnv(),
          onTempDir: (directory) => {
            capturedTempDir = directory;
          },
        }),
      (error: unknown) => {
        const typed = assertTranscribeError(error, "TRANSCRIBE_FAILED");
        assert.match(typed.message, /aborted/);
        return true;
      },
    );

    assert.ok(capturedTempDir !== undefined);
    assert.equal(existsSync(capturedTempDir), false);
  });

  it("accepts an injected transcription engine", async () => {
    const fakeEngine: TranscriptionEngine = {
      name: "fake-engine",
      transcribe() {
        return Promise.resolve({
          text: "custom transcript",
          segments: [{ text: "custom transcript", startMs: 0, endMs: 500 }],
          language: "fr",
        });
      },
    };

    const transcript = await transcribe(inputPath, {
      model: modelPath,
      engine: fakeEngine,
      env: baseEnv(),
    });

    assert.deepEqual(transcript, {
      text: "custom transcript",
      segments: [{ text: "custom transcript", startMs: 0, endMs: 500 }],
      language: "fr",
      engine: "fake-engine",
      model: modelPath,
      source: path.resolve(inputPath),
      durationMs: 500,
    });
  });
});
