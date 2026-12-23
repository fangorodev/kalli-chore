import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

export async function makeTempDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(tmpdir(), prefix));
}

export async function removeTempDir(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true });
}

export async function writeExecutable(
  directory: string,
  name: string,
  source: string,
): Promise<string> {
  const file = path.join(directory, name);
  await writeFile(file, source, "utf8");
  await chmod(file, 0o755);
  return file;
}

export async function writeFixture(
  directory: string,
  name: string,
  content = "fixture",
): Promise<string> {
  const file = path.join(directory, name);
  await writeFile(file, content, "utf8");
  return file;
}

function script(body: string): string {
  return `#!${process.execPath}\n${body}`;
}

export const FAKE_DOWNLOADER_SCRIPT = script(`
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_DOWNLOADER_ARGS) {
  fs.writeFileSync(process.env.FAKE_DOWNLOADER_ARGS, JSON.stringify(args));
}
if (process.env.FAKE_DOWNLOADER_STDERR) process.stderr.write(process.env.FAKE_DOWNLOADER_STDERR);
if (process.env.FAKE_DOWNLOADER_STDOUT) process.stdout.write(process.env.FAKE_DOWNLOADER_STDOUT);
const exitCode = Number(process.env.FAKE_DOWNLOADER_EXIT || "0");
function finish() {
  if (exitCode === 0) {
    const index = args.indexOf("--output");
    const output = index === -1 ? undefined : args[index + 1];
    if (output) {
      fs.writeFileSync(output, "fake-wav");
      process.stdout.write("Wrote " + output + "\\n");
    }
  }
  process.exit(exitCode);
}
const sleepMs = Number(process.env.FAKE_DOWNLOADER_SLEEP_MS || "0");
if (sleepMs > 0) setTimeout(finish, sleepMs); else finish();
`);

export const FAKE_FFMPEG_SCRIPT = script(`
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_FFMPEG_ARGS) {
  fs.writeFileSync(process.env.FAKE_FFMPEG_ARGS, JSON.stringify(args));
}
if (process.env.FAKE_FFMPEG_STDERR) process.stderr.write(process.env.FAKE_FFMPEG_STDERR);
const exitCode = Number(process.env.FAKE_FFMPEG_EXIT || "0");
if (exitCode === 0) {
  const output = args[args.length - 1];
  if (output) fs.writeFileSync(output, "fake-wav");
}
process.exit(exitCode);
`);

export const FAKE_WHISPER_SCRIPT = script(`
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_WHISPER_ARGS) {
  fs.writeFileSync(process.env.FAKE_WHISPER_ARGS, JSON.stringify(args));
}
if (process.env.FAKE_WHISPER_STDOUT) process.stdout.write(process.env.FAKE_WHISPER_STDOUT);
if (process.env.FAKE_WHISPER_STDERR) process.stderr.write(process.env.FAKE_WHISPER_STDERR);
const exitCode = Number(process.env.FAKE_WHISPER_EXIT || "0");
if (exitCode !== 0) process.exit(exitCode);
const index = args.indexOf("-of");
const prefix = index === -1 ? undefined : args[index + 1];
if (prefix) {
  if (process.env.FAKE_WHISPER_JSON) {
    fs.writeFileSync(prefix + ".json", process.env.FAKE_WHISPER_JSON);
  }
  if (process.env.FAKE_WHISPER_TXT) {
    fs.writeFileSync(prefix + ".txt", process.env.FAKE_WHISPER_TXT);
  }
}
process.exit(0);
`);

export const SAMPLE_WHISPER_JSON = JSON.stringify({
  result: { language: "en" },
  transcription: [
    { offsets: { from: 0, to: 1200 }, text: " Hello   world " },
    { offsets: { from: 1200, to: 2400 }, text: " from   the reel " },
  ],
});
