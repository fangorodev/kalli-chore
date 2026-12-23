import { statSync } from "node:fs";
import path from "node:path";

import { TranscribeError } from "./errors.js";

const SOURCE_HINT =
  "Pass an Instagram reel/post URL (instagram.com/reel/<id>/) or an existing local audio/video file.";

export interface InstagramReel {
  readonly id: string;
  readonly url: string;
}

export interface InstagramSource extends InstagramReel {
  readonly kind: "instagram";
  readonly input: string;
}

export interface FileSource {
  readonly kind: "file";
  readonly path: string;
  readonly input: string;
}

export type Source = InstagramSource | FileSource;

function unsupportedSource(input: string): TranscribeError {
  return new TranscribeError("UNSUPPORTED_SOURCE", `unsupported source: ${input}`, {
    hint: SOURCE_HINT,
  });
}

function splitPath(pathname: string): string[] {
  const trimmed = pathname.replace(/^\/+|\/+$/g, "");

  if (trimmed === "") {
    return [];
  }

  return trimmed.split("/");
}

function isValidShortcode(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value);
}

/**
 * Parses and canonicalizes an Instagram reel or post URL.
 *
 * Mirrors the downloader package rules: instagram.com, www.instagram.com, and
 * m.instagram.com hosts with /reel/, /reels/, or /p/ paths. All supported URLs
 * canonicalize to https://www.instagram.com/reel/<id>/.
 */
export function parseInstagramUrl(input: string): InstagramReel {
  const trimmed = input.trim();

  if (trimmed === "") {
    throw unsupportedSource(input);
  }

  const raw = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  let parsed: URL;

  try {
    parsed = new URL(raw);
  } catch {
    throw unsupportedSource(input);
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== ""
  ) {
    throw unsupportedSource(input);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

  if (
    host !== "instagram.com" &&
    host !== "www.instagram.com" &&
    host !== "m.instagram.com"
  ) {
    throw unsupportedSource(input);
  }

  const segments = splitPath(parsed.pathname);

  if (segments.length !== 2) {
    throw unsupportedSource(input);
  }

  const kind = segments[0]?.toLowerCase();
  const id = segments[1];

  if (kind !== "reel" && kind !== "reels" && kind !== "p") {
    throw unsupportedSource(input);
  }

  if (id === undefined || !isValidShortcode(id)) {
    throw unsupportedSource(input);
  }

  return {
    id,
    url: `https://www.instagram.com/reel/${id}/`,
  };
}

/** Classifies a CLI input as an Instagram reel URL or an existing local file. */
export function classifySource(input: string): Source {
  const trimmed = input.trim();

  if (trimmed === "") {
    throw unsupportedSource(input);
  }

  try {
    const reel = parseInstagramUrl(trimmed);

    return {
      kind: "instagram",
      id: reel.id,
      url: reel.url,
      input,
    };
  } catch (error) {
    if (!(error instanceof TranscribeError) || error.code !== "UNSUPPORTED_SOURCE") {
      throw error;
    }
  }

  return classifyFile(input);
}

/** Classifies an input as an existing local file. */
export function classifyFile(input: string): FileSource {
  const trimmed = input.trim();

  if (trimmed === "") {
    throw unsupportedSource(input);
  }

  const resolved = path.resolve(trimmed);

  try {
    if (statSync(resolved).isFile()) {
      return { kind: "file", path: resolved, input };
    }
  } catch {
    // Fall through to the unsupported-source error below.
  }

  throw unsupportedSource(input);
}
