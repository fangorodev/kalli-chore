import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { TranscribeError } from "../src/errors.js";
import {
  classifyFile,
  classifySource,
  parseInstagramUrl,
} from "../src/source.js";
import {
  makeTempDir,
  removeTempDir,
  writeFixture,
} from "./helpers.js";

let workspace: string;

before(async () => {
  workspace = await makeTempDir("kallichore-source-");
});

after(async () => {
  await removeTempDir(workspace);
});

function assertTranscribeError(fn: () => unknown, code: string): TranscribeError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof TranscribeError);
    assert.equal(error.code, code);
    return error;
  }

  assert.fail("expected a TranscribeError");
}

describe("parseInstagramUrl", () => {
  it("canonicalizes supported hosts, paths, and strips tracking data", () => {
    for (const input of [
      "https://www.instagram.com/reel/CxYz123AbC/?utm_source=ig#frag",
      "http://instagram.com/reels/CxYz123AbC/",
      "https://m.instagram.com/p/CxYz123AbC?igsh=abc",
      "instagram.com/reel/CxYz123AbC/",
    ]) {
      assert.deepEqual(parseInstagramUrl(input), {
        id: "CxYz123AbC",
        url: "https://www.instagram.com/reel/CxYz123AbC/",
      });
    }
  });

  it("accepts shortcodes with letters, digits, hyphens, and underscores", () => {
    assert.equal(parseInstagramUrl("https://instagram.com/p/Ab_c-12/").id, "Ab_c-12");
  });

  it("rejects unsupported hosts, paths, schemes, and shortcodes", () => {
    for (const input of [
      "",
      "https://example.com/reel/AbC/",
      "https://instagram.com/stories/AbC/",
      "https://instagram.com/reel/",
      "https://instagram.com/reel/AbC/extra",
      "https://user@instagram.com/reel/AbC/",
      "https://instagram.com:8443/reel/AbC/",
      "ftp://instagram.com/reel/AbC/",
      "https://instagram.com/reel/bad!id/",
    ]) {
      assertTranscribeError(() => parseInstagramUrl(input), "UNSUPPORTED_SOURCE");
    }
  });
});

describe("classifySource", () => {
  it("returns canonical Instagram sources for reel URLs", () => {
    const source = classifySource(
      "https://www.instagram.com/reel/CxYz123AbC/?utm_source=ig",
    );

    assert.deepEqual(source, {
      kind: "instagram",
      id: "CxYz123AbC",
      url: "https://www.instagram.com/reel/CxYz123AbC/",
      input: "https://www.instagram.com/reel/CxYz123AbC/?utm_source=ig",
    });
  });

  it("classifies existing local files with resolved paths", async () => {
    const file = await writeFixture(workspace, "clip.m4a", "audio");
    const source = classifySource(file);

    assert.deepEqual(source, {
      kind: "file",
      path: path.resolve(file),
      input: file,
    });
    assert.equal(classifyFile(file).path, path.resolve(file));
  });

  it("rejects missing files, directories, and unsupported URLs", async () => {
    const directory = path.join(workspace, "folder");
    await mkdir(directory, { recursive: true });

    for (const input of [
      path.join(workspace, "nope.m4a"),
      directory,
      "https://example.com/watch?v=123",
      "not-a-real-file",
    ]) {
      assertTranscribeError(() => classifySource(input), "UNSUPPORTED_SOURCE");
    }
  });
});
