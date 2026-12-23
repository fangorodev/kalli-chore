import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(scriptDir, "..");
const packagesRoot = path.resolve(cliRoot, "..");
const executableSuffix = process.platform === "win32" ? ".exe" : "";
const destinationDir = path.join(cliRoot, "dist", "bin");

const binaries = ["media-tools", "downloader"];

mkdirSync(destinationDir, { recursive: true });

for (const name of binaries) {
  const executable = `${name}${executableSuffix}`;
  const source = path.join(packagesRoot, name, "dist", executable);
  const destination = path.join(destinationDir, executable);

  if (!existsSync(source)) {
    throw new Error(
      `Missing ${source}; build the ${name} package before bundling cli-client.`,
    );
  }

  copyFileSync(source, destination);

  if (process.platform !== "win32") {
    chmodSync(destination, 0o755);
  }
}
