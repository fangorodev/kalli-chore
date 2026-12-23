import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import {
  CACHE_DIR_ENV,
  DOWNLOADER_BIN_ENV,
  FFMPEG_BIN_ENV,
  WHISPER_BIN_ENV,
  WHISPER_MODEL_ENV,
  resolveDownloaderBinary,
  resolveFfmpegBinary,
  resolveModelPath,
  resolveWhisperBinary,
} from "../src/tools.js";
import { makeTempDir, removeTempDir } from "./helpers.js";

const roots: string[] = [];

after(async () => {
  for (const root of roots) {
    await removeTempDir(root);
  }
});

async function createLayout(
  files: readonly string[],
): Promise<{ root: string; moduleUrl: string }> {
  const root = await makeTempDir("kallichore-transcriber-tools-");
  roots.push(root);

  for (const relative of files) {
    const full = path.join(root, relative);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, "", "utf8");
  }

  const moduleUrl = pathToFileURL(
    path.join(root, "packages", "transcriber-api", "src", "tools.js"),
  ).href;

  return { root, moduleUrl };
}

describe("resolveDownloaderBinary", () => {
  it("prefers the trimmed environment override", async () => {
    const { moduleUrl } = await createLayout(["packages/downloader/dist/downloader"]);

    assert.equal(
      resolveDownloaderBinary(
        { [DOWNLOADER_BIN_ENV]: "  /opt/downloader  " },
        "linux",
        moduleUrl,
      ),
      "/opt/downloader",
    );
  });

  it("falls back to the sibling workspace build then PATH", async () => {
    const { root, moduleUrl } = await createLayout(["packages/downloader/dist/downloader"]);

    assert.equal(
      resolveDownloaderBinary({}, "linux", moduleUrl),
      path.join(root, "packages/downloader/dist/downloader"),
    );

    const empty = await createLayout([]);

    assert.equal(resolveDownloaderBinary({}, "linux", empty.moduleUrl), "downloader");
    assert.equal(resolveDownloaderBinary({}, "win32", empty.moduleUrl), "downloader.exe");
  });

  it("uses downloader.exe in the sibling build on win32", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/downloader/dist/downloader.exe",
    ]);

    assert.equal(
      resolveDownloaderBinary({}, "win32", moduleUrl),
      path.join(root, "packages/downloader/dist/downloader.exe"),
    );
  });
});

describe("external tool resolution", () => {
  it("resolves ffmpeg from the env override or PATH with win32 suffix", () => {
    assert.equal(
      resolveFfmpegBinary({ [FFMPEG_BIN_ENV]: "  /opt/ffmpeg  " }, "linux"),
      "/opt/ffmpeg",
    );
    assert.equal(resolveFfmpegBinary({}, "linux"), "ffmpeg");
    assert.equal(resolveFfmpegBinary({}, "win32"), "ffmpeg.exe");
  });

  it("resolves whisper-cli from the env override or PATH with win32 suffix", () => {
    assert.equal(
      resolveWhisperBinary({ [WHISPER_BIN_ENV]: "  /opt/whisper  " }, "linux"),
      "/opt/whisper",
    );
    assert.equal(resolveWhisperBinary({}, "linux"), "whisper-cli");
    assert.equal(resolveWhisperBinary({}, "win32"), "whisper-cli.exe");
  });
});

describe("resolveModelPath", () => {
  it("prefers --model, then KALLICHORE_WHISPER_MODEL, then the cache dir", () => {
    const env = {
      [WHISPER_MODEL_ENV]: "/models/env.bin",
      [CACHE_DIR_ENV]: "/cache/kallichore",
    };

    assert.equal(
      resolveModelPath({ model: "  /models/explicit.bin  ", env }),
      "/models/explicit.bin",
    );
    assert.equal(
      resolveModelPath({ env, homedir: "/home/tester" }),
      "/models/env.bin",
    );
    assert.equal(
      resolveModelPath({
        env: { [CACHE_DIR_ENV]: "/tmp/cache" },
        homedir: "/home/tester",
      }),
      path.join("/tmp/cache", "models", "ggml-base.bin"),
    );
  });

  it("defaults to ~/.cache/kallichore/models/ggml-base.bin", () => {
    assert.equal(
      resolveModelPath({ env: {}, homedir: "/home/tester" }),
      path.join("/home/tester", ".cache", "kallichore", "models", "ggml-base.bin"),
    );
  });
});
