import { readFileSync } from "node:fs";

interface PackageManifest {
  readonly version?: unknown;
}

function readVersion(): string {
  // Resolves to packages/cli-client/package.json from both src/ and dist/.
  const manifestUrl = new URL("../package.json", import.meta.url);
  const manifest = JSON.parse(readFileSync(manifestUrl, "utf8")) as PackageManifest;

  if (typeof manifest.version !== "string" || manifest.version.length === 0) {
    throw new Error("Unable to determine @kallichore/cli-client version.");
  }

  return manifest.version;
}

export const VERSION = readVersion();
