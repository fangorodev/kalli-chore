import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { DOWNLOADER_BIN_ENV } from "../src/downloader.js";
import { MEDIA_TOOLS_BIN_ENV } from "../src/media-tools.js";

const packageDir = fileURLToPath(new URL("../..", import.meta.url));
const distDir = path.join(packageDir, "dist");
const executableSuffix = process.platform === "win32" ? ".exe" : "";

let workspace: string | undefined;
let copiedCli: string | undefined;
let emptyPathDir: string | undefined;

before(async () => {
  assert.ok(
    existsSync(path.join(distDir, "cli.js")),
    `cli-client build not found at ${distDir}; run 'pnpm nx build cli-client'`,
  );
  assert.ok(
    existsSync(path.join(distDir, "bin", `media-tools${executableSuffix}`)),
    "bundled media-tools binary missing; run 'pnpm nx build cli-client'",
  );
  assert.ok(
    existsSync(path.join(distDir, "bin", `downloader${executableSuffix}`)),
    "bundled downloader binary missing; run 'pnpm nx build cli-client'",
  );

  workspace = await mkdtemp(path.join(tmpdir(), "kallichore-bundled-"));
  const copiedPackage = path.join(workspace, "cli-client");
  const copiedDist = path.join(copiedPackage, "dist");
  await cp(distDir, copiedDist, { recursive: true });
  await copyFile(
    path.join(packageDir, "package.json"),
    path.join(copiedPackage, "package.json"),
  );

  copiedCli = path.join(copiedDist, "cli.js");
  emptyPathDir = path.join(workspace, "empty-path");
  await mkdir(emptyPathDir, { recursive: true });
});

after(async () => {
  if (workspace !== undefined) {
    await rm(workspace, { recursive: true, force: true });
  }
});

function runCopiedCli(
  args: readonly string[],
): { status: number | null; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: emptyPathDir,
  };
  delete env[MEDIA_TOOLS_BIN_ENV];
  delete env[DOWNLOADER_BIN_ENV];

  const result = spawnSync(process.execPath, [copiedCli ?? "", ...args], {
    encoding: "utf8",
    env,
  });

  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

describe("bundled CLI distribution", () => {
  it("runs the bundled media-tools binary without sibling builds or overrides", () => {
    const result = runCopiedCli(["media", "image-to-pdf", "--help"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /Usage:\n\s+media-tools image-to-pdf/);
  });

  it("runs the bundled downloader binary without sibling builds or overrides", () => {
    const result = runCopiedCli(["download", "fetch", "--help"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /Usage:\n\s+downloader fetch <url>/);
  });
});
