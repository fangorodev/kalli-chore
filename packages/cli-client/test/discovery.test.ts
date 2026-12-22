import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { DOWNLOADER_BIN_ENV, resolveDownloaderBinary } from "../src/downloader.js";
import { MEDIA_TOOLS_BIN_ENV, resolveMediaToolsBinary } from "../src/media-tools.js";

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

  it("falls back to the sibling workspace build", async () => {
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

  it("falls back to the sibling workspace build", async () => {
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
