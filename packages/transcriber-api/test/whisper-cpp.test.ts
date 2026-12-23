import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { TranscribeError } from "../src/errors.js";
import { runCommand } from "../src/executor.js";
import {
  WhisperCppEngine,
  buildWhisperArgs,
  parseWhisperJson,
  parseWhisperText,
} from "../src/engines/whisper-cpp.js";
import { WHISPER_BIN_ENV } from "../src/tools.js";
import {
  FAKE_WHISPER_SCRIPT,
  SAMPLE_WHISPER_JSON,
  makeTempDir,
  removeTempDir,
  writeExecutable,
  writeFixture,
} from "./helpers.js";

let workspace: string;
let modelPath: string;
let audioPath: string;
let fakeWhisper: string;

before(async () => {
  workspace = await makeTempDir("kallichore-whisper-");
  modelPath = await writeFixture(workspace, "ggml-base.bin", "fake-model");
  audioPath = await writeFixture(workspace, "audio.wav", "fake-audio");
  fakeWhisper = await writeExecutable(
    workspace,
    "fake-whisper",
    FAKE_WHISPER_SCRIPT,
  );
});

after(async () => {
  await removeTempDir(workspace);
});

function assertTranscribeError(error: unknown, code: string): TranscribeError {
  assert.ok(error instanceof TranscribeError);
  assert.equal(error.code, code);
  return error;
}

describe("buildWhisperArgs", () => {
  it("builds the whisper.cpp invocation with defaults and optional threads", () => {
    assert.deepEqual(
      buildWhisperArgs({
        modelPath: "/models/base.bin",
        audioPath: "/tmp/audio.wav",
        outputPrefix: "/tmp/transcript",
        language: " en ",
        threads: 4,
      }),
      [
        "-m",
        "/models/base.bin",
        "-f",
        "/tmp/audio.wav",
        "-l",
        "en",
        "-oj",
        "-of",
        "/tmp/transcript",
        "-np",
        "-t",
        "4",
      ],
    );

    assert.deepEqual(
      buildWhisperArgs({
        modelPath: "model.bin",
        audioPath: "audio.wav",
        outputPrefix: "out",
      }),
      [
        "-m",
        "model.bin",
        "-f",
        "audio.wav",
        "-l",
        "auto",
        "-oj",
        "-of",
        "out",
        "-np",
      ],
    );
  });
});

describe("parseWhisperJson", () => {
  it("parses millisecond offsets, language, and normalized text", () => {
    const result = parseWhisperJson(
      JSON.stringify({
        result: { language: "en" },
        transcription: [
          { offsets: { from: 0, to: 1500 }, text: " Hello   world " },
          { offsets: { from: 1500, to: 3200 }, text: " boom\ttime" },
          { offsets: { from: 3200, to: 3300 }, text: "   " },
        ],
      }),
    );

    assert.deepEqual(result, {
      text: "Hello world boom time",
      segments: [
        { text: "Hello world", startMs: 0, endMs: 1500 },
        { text: "boom time", startMs: 1500, endMs: 3200 },
      ],
      language: "en",
    });
  });

  it("falls back to timings in centiseconds when offsets are missing", () => {
    const result = parseWhisperJson(
      JSON.stringify({
        transcription: [
          { timings: { from: 10, to: 250 }, text: "no offsets here" },
        ],
      }),
    );

    assert.deepEqual(result, {
      text: "no offsets here",
      segments: [{ text: "no offsets here", startMs: 100, endMs: 2500 }],
    });
  });

  it("rejects invalid JSON and non-object documents", () => {
    assert.throws(() => parseWhisperJson("nope"), /invalid whisper JSON/);
    assert.throws(() => parseWhisperJson("[]"), /expected an object/);
  });
});

describe("parseWhisperText", () => {
  it("normalizes plain text into one fallback segment", () => {
    assert.deepEqual(parseWhisperText("  hello \n  world "), {
      text: "hello world",
      segments: [{ text: "hello world", startMs: 0, endMs: 0 }],
    });
    assert.deepEqual(parseWhisperText("  \n "), { text: "", segments: [] });
  });
});

describe("WhisperCppEngine", () => {
  it("invokes whisper-cli with expected arguments and parses JSON", async () => {
    const argsFile = path.join(workspace, "engine-args.json");
    const outputDir = await makeTempDir("kallichore-whisper-out-");
    const engine = new WhisperCppEngine();

    try {
      const result = await engine.transcribe(
        {
          audioPath,
          modelPath,
          outputDir,
          language: "en",
          threads: 2,
        },
        {
          executor: runCommand,
          env: {
            ...process.env,
            [WHISPER_BIN_ENV]: fakeWhisper,
            FAKE_WHISPER_ARGS: argsFile,
            FAKE_WHISPER_JSON: SAMPLE_WHISPER_JSON,
          },
        },
      );

      assert.equal(result.text, "Hello world from the reel");
      assert.equal(result.language, "en");
      assert.deepEqual(JSON.parse(await readFile(argsFile, "utf8")), [
        "-m",
        modelPath,
        "-f",
        audioPath,
        "-l",
        "en",
        "-oj",
        "-of",
        path.join(outputDir, "transcript"),
        "-np",
        "-t",
        "2",
      ]);
    } finally {
      await removeTempDir(outputDir);
    }
  });

  it("falls back to .txt output when JSON is not written", async () => {
    const outputDir = await makeTempDir("kallichore-whisper-txt-");
    const engine = new WhisperCppEngine({ binary: fakeWhisper });

    try {
      const result = await engine.transcribe(
        { audioPath, modelPath, outputDir },
        {
          executor: runCommand,
          env: {
            ...process.env,
            FAKE_WHISPER_TXT: "hello from text fallback\n",
          },
        },
      );

      assert.deepEqual(result, {
        text: "hello from text fallback",
        segments: [
          { text: "hello from text fallback", startMs: 0, endMs: 0 },
        ],
      });
    } finally {
      await removeTempDir(outputDir);
    }
  });

  it("reports missing models before invoking whisper-cli", async () => {
    const outputDir = await makeTempDir("kallichore-whisper-model-");
    let called = false;

    try {
      await assert.rejects(
        () =>
          new WhisperCppEngine().transcribe(
            {
              audioPath,
              modelPath: path.join(workspace, "missing-model.bin"),
              outputDir,
            },
            {
              executor: () => {
                called = true;
                return Promise.resolve({
                  exitCode: 0,
                  signal: null,
                  stdout: "",
                  stderr: "",
                });
              },
              env: {},
            },
          ),
        (error: unknown) => {
          const typed = assertTranscribeError(error, "MODEL_NOT_FOUND");
          assert.match(typed.hint ?? "", /KALLICHORE_WHISPER_MODEL/);
          return true;
        },
      );
      assert.equal(called, false);
    } finally {
      await removeTempDir(outputDir);
    }
  });

  it("maps a missing whisper-cli executable to MISSING_TOOL", async () => {
    const outputDir = await makeTempDir("kallichore-whisper-tool-");

    try {
      await assert.rejects(
        () =>
          new WhisperCppEngine().transcribe(
            { audioPath, modelPath, outputDir },
            {
              executor: runCommand,
              env: {
                ...process.env,
                [WHISPER_BIN_ENV]: path.join(workspace, "does-not-exist"),
              },
            },
          ),
        (error: unknown) => {
          const typed = assertTranscribeError(error, "MISSING_TOOL");
          assert.match(typed.hint ?? "", /KALLICHORE_WHISPER_BIN/);
          return true;
        },
      );
    } finally {
      await removeTempDir(outputDir);
    }
  });

  it("maps whisper-cli failures to TRANSCRIBE_FAILED", async () => {
    const outputDir = await makeTempDir("kallichore-whisper-fail-");
    const engine = new WhisperCppEngine({ binary: fakeWhisper });

    try {
      await assert.rejects(
        () =>
          engine.transcribe(
            { audioPath, modelPath, outputDir },
            {
              executor: runCommand,
              env: {
                ...process.env,
                FAKE_WHISPER_EXIT: "5",
                FAKE_WHISPER_STDERR: "boom: whisper exploded\n",
              },
            },
          ),
        (error: unknown) => {
          const typed = assertTranscribeError(error, "TRANSCRIBE_FAILED");
          assert.match(typed.message, /boom: whisper exploded/);
          return true;
        },
      );
    } finally {
      await removeTempDir(outputDir);
    }
  });
});
