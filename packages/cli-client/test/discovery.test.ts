import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { DOWNLOADER_BIN_ENV, resolveDownloaderBinary } from "../src/downloader.js";
import { MEDIA_TOOLS_BIN_ENV, resolveMediaToolsBinary } from "../src/media-tools.js";
import {
  TRANSCRIBER_API_BIN_ENV,
  resolveTranscriberApiBinary,
} from "../src/transcriber-api.js";

const roots: string[] = [];

after(async () => {
  for (const root of roots) {
    await rm(root, { recursive: true, force: true });
  }
});

/** Creates a fake workspace layout and returns the module URL to resolve from. */
async function createLayout(
  files: readonly string[],
): Promise<{ root: string; moduleUrl: string }> {
  const root = await mkdtemp(path.join(tmpdir(), "kallichore-discovery-"));
  roots.push(root);

  for (const relative of files) {
    const full = path.join(root, relative);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, "", "utf8");
  }

  const moduleUrl = pathToFileURL(
    path.join(root, "packages", "cli-client", "src", "cli.js"),
  ).href;

  return { root, moduleUrl };
}

describe("resolveMediaToolsBinary", () => {
  it("prefers the environment override and trims it", async () => {
    const { moduleUrl } = await createLayout(["packages/media-tools/dist/media-tools"]);

    assert.equal(
      resolveMediaToolsBinary(
        { [MEDIA_TOOLS_BIN_ENV]: "  /opt/media-tools  " },
        "linux",
        moduleUrl,
      ),
      "/opt/media-tools",
    );
  });

  it("prefers the bundled binary over the sibling build and PATH", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/cli-client/dist/bin/media-tools",
      "packages/media-tools/dist/media-tools",
    ]);

    assert.equal(
      resolveMediaToolsBinary({}, "linux", moduleUrl),
      path.join(root, "packages/cli-client/dist/bin/media-tools"),
    );
  });

  it("uses the .exe bundled binary on win32", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/cli-client/dist/bin/media-tools.exe",
    ]);

    assert.equal(
      resolveMediaToolsBinary({}, "win32", moduleUrl),
      path.join(root, "packages/cli-client/dist/bin/media-tools.exe"),
    );
  });

  it("falls back to the sibling workspace build when not bundled", async () => {
    const { root, moduleUrl } = await createLayout(["packages/media-tools/dist/media-tools"]);

    assert.equal(resolveMediaToolsBinary({}, "linux", moduleUrl), path.join(root, "packages/media-tools/dist/media-tools"));
    assert.equal(
      resolveMediaToolsBinary({ [MEDIA_TOOLS_BIN_ENV]: "   " }, "darwin", moduleUrl),
      path.join(root, "packages/media-tools/dist/media-tools"),
    );
  });

  it("uses the .exe sibling on win32", async () => {
    const { root, moduleUrl } = await createLayout(["packages/media-tools/dist/media-tools.exe"]);

    assert.equal(
      resolveMediaToolsBinary({}, "win32", moduleUrl),
      path.join(root, "packages/media-tools/dist/media-tools.exe"),
    );
  });

  it("falls back to PATH when no sibling build exists", async () => {
    const { moduleUrl } = await createLayout([]);

    assert.equal(resolveMediaToolsBinary({}, "linux", moduleUrl), "media-tools");
    assert.equal(resolveMediaToolsBinary({}, "win32", moduleUrl), "media-tools.exe");
  });
});

describe("resolveDownloaderBinary", () => {
  it("prefers the environment override and trims it", async () => {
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

  it("prefers the bundled binary over the sibling build and PATH", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/cli-client/dist/bin/downloader",
      "packages/downloader/dist/downloader",
    ]);

    assert.equal(
      resolveDownloaderBinary({}, "linux", moduleUrl),
      path.join(root, "packages/cli-client/dist/bin/downloader"),
    );
  });

  it("uses the .exe bundled binary on win32", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/cli-client/dist/bin/downloader.exe",
    ]);

    assert.equal(
      resolveDownloaderBinary({}, "win32", moduleUrl),
      path.join(root, "packages/cli-client/dist/bin/downloader.exe"),
    );
  });

  it("falls back to the sibling workspace build when not bundled", async () => {
    const { root, moduleUrl } = await createLayout(["packages/downloader/dist/downloader"]);

    assert.equal(resolveDownloaderBinary({}, "linux", moduleUrl), path.join(root, "packages/downloader/dist/downloader"));
    assert.equal(
      resolveDownloaderBinary({ [DOWNLOADER_BIN_ENV]: "   " }, "darwin", moduleUrl),
      path.join(root, "packages/downloader/dist/downloader"),
    );
  });

  it("uses the .exe sibling on win32", async () => {
    const { root, moduleUrl } = await createLayout(["packages/downloader/dist/downloader.exe"]);

    assert.equal(
      resolveDownloaderBinary({}, "win32", moduleUrl),
      path.join(root, "packages/downloader/dist/downloader.exe"),
    );
  });

  it("falls back to PATH when no sibling build exists", async () => {
    const { moduleUrl } = await createLayout([]);

    assert.equal(resolveDownloaderBinary({}, "linux", moduleUrl), "downloader");
    assert.equal(resolveDownloaderBinary({}, "win32", moduleUrl), "downloader.exe");
  });
});

describe("resolveTranscriberApiBinary", () => {
  it("prefers the trimmed environment override", async () => {
    const { moduleUrl } = await createLayout([
      "packages/transcriber-api/dist/cli.js",
    ]);

    assert.deepEqual(
      resolveTranscriberApiBinary(
        { [TRANSCRIBER_API_BIN_ENV]: "  /opt/transcriber-api  " },
        "linux",
        moduleUrl,
      ),
      { command: "/opt/transcriber-api", args: [] },
    );
  });

  it("runs the sibling build with Node", async () => {
    const { root, moduleUrl } = await createLayout([
      "packages/transcriber-api/dist/cli.js",
    ]);
    const cli = path.join(root, "packages/transcriber-api/dist/cli.js");

    assert.deepEqual(resolveTranscriberApiBinary({}, "linux", moduleUrl), {
      command: process.execPath,
      args: [cli],
    });
  });

  it("falls back to PATH with the platform suffix", async () => {
    const { moduleUrl } = await createLayout([]);

    assert.deepEqual(resolveTranscriberApiBinary({}, "linux", moduleUrl), {
      command: "transcriber-api",
      args: [],
    });
    assert.deepEqual(resolveTranscriberApiBinary({}, "win32", moduleUrl), {
      command: "transcriber-api.cmd",
      args: [],
    });
  });
});
