import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

import { MEDIA_TOOLS_BIN_ENV } from "../src/media-tools.js";

// Exercise the built CLI so the test covers the packaged entry point.
const cliPath = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const mediaToolsBin = path.join(
  repoRoot,
  "packages/media-tools/dist",
  process.platform === "win32" ? "media-tools.exe" : "media-tools",
);

let workspace: string | undefined;

before(() => {
  assert.ok(
    existsSync(mediaToolsBin),
    `media-tools binary not found at ${mediaToolsBin}; run 'pnpm nx build media-tools'`,
  );
});

after(async () => {
  if (workspace !== undefined) {
    await rm(workspace, { recursive: true, force: true });
  }
});

function runCli(
  args: readonly string[],
  env: NodeJS.ProcessEnv = { ...process.env, [MEDIA_TOOLS_BIN_ENV]: mediaToolsBin },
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
  workspace ??= await mkdtemp(path.join(tmpdir(), "kallichore-cli-"));

  return workspace;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;

  for (const byte of data) {
    crc ^= byte;

    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, checksum]);
}

/** Minimal 8-bit RGB PNG, so fixtures need no binary files or dependencies. */
function png(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour

  const raw = Buffer.alloc((width * 3 + 1) * height);
  let offset = 0;

  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0; // filter type: none
    offset += 1;

    for (let x = 0; x < width; x += 1) {
      raw[offset] = rgb[0];
      raw[offset + 1] = rgb[1];
      raw[offset + 2] = rgb[2];
      offset += 3;
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function writeFixture(name: string, data: Buffer): Promise<string> {
  const file = path.join(await workspaceDir(), name);
  await writeFile(file, data);

  return file;
}

describe("kallichore media image-to-pdf", () => {
  it("converts multiple images into a single PDF", async () => {
    const dir = await workspaceDir();
    const first = await writeFixture("first.png", png(8, 6, [220, 40, 40]));
    const second = await writeFixture("second.png", png(5, 9, [40, 80, 220]));
    const output = path.join(dir, "out.pdf");

    const result = runCli([
      "media",
      "image-to-pdf",
      "--output",
      output,
      first,
      second,
    ]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `Wrote ${output}\n`);
    assert.equal(result.stderr, "");

    const pdf = await readFile(output, "utf8");

    assert.ok(pdf.startsWith("%PDF-1.7"));
    assert.ok(pdf.trimEnd().endsWith("%%EOF"));
    assert.match(pdf, /\/Count 2/);
    assert.match(pdf, /\/MediaBox \[0 0 595\.276 841\.89\]/);
    assert.equal(pdf.match(/\/Type \/Page /g)?.length, 2);
  });

  it("discovers the sibling media-tools build without an environment override", async () => {
    const dir = await workspaceDir();
    const input = await writeFixture("discovery.png", png(3, 3, [10, 200, 10]));
    const output = path.join(dir, "discovery.pdf");

    const env = { ...process.env };
    delete env[MEDIA_TOOLS_BIN_ENV];

    const result = runCli(["media", "image-to-pdf", "-o", output, input], env);

    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(output));
  });

  it("sizes pages to the images when requested", async () => {
    const dir = await workspaceDir();
    const input = await writeFixture("sized.png", png(7, 4, [0, 0, 0]));
    const output = path.join(dir, "sized.pdf");

    const result = runCli([
      "media",
      "image-to-pdf",
      "--page-size=image",
      "-o",
      output,
      input,
    ]);

    assert.equal(result.status, 0, result.stderr);

    const pdf = await readFile(output, "utf8");

    assert.match(pdf, /\/MediaBox \[0 0 7 4\]/);
  });

  it("fails with a usage error when --output is missing", async () => {
    const input = await writeFixture("usage.png", png(2, 2, [0, 0, 0]));

    const result = runCli(["media", "image-to-pdf", input]);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /missing required option: --output/);
  });

  it("requires at least one input image", async () => {
    const dir = await workspaceDir();

    const result = runCli(["media", "image-to-pdf", "-o", path.join(dir, "empty.pdf")]);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /missing input images/);
  });

  it("validates arguments before spawning media-tools", async () => {
    const dir = await workspaceDir();
    const input = await writeFixture("precheck.png", png(2, 2, [0, 0, 0]));
    const missingBinaryEnv = {
      ...process.env,
      [MEDIA_TOOLS_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
    };

    const unknown = runCli(["media", "image-to-pdf", "--bogus", input], missingBinaryEnv);

    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown option: --bogus/);
    assert.doesNotMatch(unknown.stderr, /Unable to run media-tools/);

    const invalidPageSize = runCli(
      ["media", "image-to-pdf", "--page-size", "tabloid", "-o", path.join(dir, "x.pdf"), input],
      missingBinaryEnv,
    );

    assert.equal(invalidPageSize.status, 2);
    assert.match(invalidPageSize.stderr, /invalid value for --page-size: tabloid/);
    assert.doesNotMatch(invalidPageSize.stderr, /Unable to run media-tools/);

    const missingOutput = runCli(["media", "image-to-pdf", input], missingBinaryEnv);

    assert.equal(missingOutput.status, 2);
    assert.match(missingOutput.stderr, /missing required option: --output/);
    assert.doesNotMatch(missingOutput.stderr, /Unable to run media-tools/);
  });

  it("fails and removes partial output for unreadable images", async () => {
    const dir = await workspaceDir();
    const input = await writeFixture("broken.png", Buffer.from("not an image"));
    const output = path.join(dir, "broken.pdf");

    const result = runCli(["media", "image-to-pdf", "-o", output, input]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /broken\.png/);
    assert.equal(existsSync(output), false);
  });

  it("explains how to locate the binary when it cannot be started", async () => {
    const dir = await workspaceDir();
    const input = await writeFixture("missing-binary.png", png(2, 2, [0, 0, 0]));

    const result = runCli(["media", "image-to-pdf", "-o", path.join(dir, "x.pdf"), input], {
      ...process.env,
      [MEDIA_TOOLS_BIN_ENV]: path.join(repoRoot, "does-not-exist"),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unable to run media-tools/);
    assert.match(result.stderr, /pnpm nx build media-tools/);
  });

  it("shows the media subcommands in help", () => {
    const result = runCli(["help", "media"]);

    assert.equal(result.status, 0);
    assert.match(result.stdout, /image-to-pdf/);
    assert.match(result.stdout, /kallichore media help <command>/);

    const detail = runCli(["media", "help", "image-to-pdf"]);

    assert.equal(detail.status, 0);
    assert.match(detail.stdout, /Usage: kallichore media image-to-pdf/);

    const overview = runCli(["media", "--help"]);

    assert.equal(overview.status, 0);
    assert.match(overview.stdout, /Usage: kallichore media <command>/);
    assert.match(overview.stdout, /image-to-pdf/);
  });

  it("forwards subcommand help to media-tools", () => {
    const longHelp = runCli(["media", "image-to-pdf", "--help"]);

    assert.equal(longHelp.status, 0, longHelp.stderr);
    assert.equal(longHelp.stderr, "");
    assert.match(longHelp.stdout, /Usage:\n\s+media-tools image-to-pdf/);
    assert.match(longHelp.stdout, /Supported inputs: PNG, JPEG, and GIF/);

    const shortHelp = runCli(["media", "image-to-pdf", "-h"]);

    assert.equal(shortHelp.status, 0, shortHelp.stderr);
    assert.equal(shortHelp.stdout, longHelp.stdout);
  });
});
