import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasHelpFlag, parseArgs, UsageError, type OptionDefinition } from "../src/args.js";

const options: readonly OptionDefinition[] = [
  { name: "output", flags: ["-o", "--output"], kind: "value" },
  {
    name: "page-size",
    flags: ["--page-size"],
    kind: "value",
    choices: ["a4", "letter", "image"],
    caseInsensitive: true,
  },
  { name: "audio-wav", flags: ["--audio-wav"], kind: "flag" },
];

describe("hasHelpFlag", () => {
  it("detects -h and --help before the -- terminator", () => {
    assert.equal(hasHelpFlag(["--help"]), true);
    assert.equal(hasHelpFlag(["-o", "out.pdf", "-h"]), true);
    assert.equal(hasHelpFlag(["--", "--help"]), false);
    assert.equal(hasHelpFlag(["-o", "out.pdf", "input.png"]), false);
  });
});

describe("parseArgs", () => {
  it("parses value options, flags, and positionals", () => {
    const parsed = parseArgs(
      [
        "--output",
        "out.pdf",
        "--page-size=image",
        "--audio-wav",
        "first.png",
        "second.png",
      ],
      { options },
    );

    assert.equal(parsed.values.get("output"), "out.pdf");
    assert.equal(parsed.values.get("page-size"), "image");
    assert.equal(parsed.flags.has("audio-wav"), true);
    assert.deepEqual(parsed.positionals, ["first.png", "second.png"]);
  });

  it("supports short aliases and inline short values", () => {
    assert.equal(parseArgs(["-o", "out.pdf"], { options }).values.get("output"), "out.pdf");
    assert.equal(parseArgs(["-o=out.pdf"], { options }).values.get("output"), "out.pdf");
  });

  it("uses the last value when an option is repeated", () => {
    const parsed = parseArgs(["-o", "first.pdf", "--output", "second.pdf"], { options });

    assert.equal(parsed.values.get("output"), "second.pdf");
  });

  it("treats - and tokens after -- as positionals", () => {
    const parsed = parseArgs(["-o", "out.pdf", "--", "-o", "--audio-wav"], { options });

    assert.equal(parsed.values.get("output"), "out.pdf");
    assert.equal(parsed.flags.has("audio-wav"), false);
    assert.deepEqual(parsed.positionals, ["-o", "--audio-wav"]);

    assert.deepEqual(parseArgs(["-"], { options }).positionals, ["-"]);
  });

  it("validates choices case-insensitively when requested", () => {
    const parsed = parseArgs(["--page-size", "IMAGE"], { options });

    assert.equal(parsed.values.get("page-size"), "IMAGE");
  });

  it("rejects unknown options", () => {
    assert.throws(
      () => parseArgs(["--bogus"], { options }),
      (error) => error instanceof UsageError && error.message === "unknown option: --bogus",
    );
  });

  it("rejects values outside the declared choices", () => {
    assert.throws(
      () => parseArgs(["--page-size", "tabloid"], { options }),
      (error) =>
        error instanceof UsageError &&
        error.message ===
          "invalid value for --page-size: tabloid (expected a4, letter, image)",
    );
  });

  it("rejects options missing a value", () => {
    for (const argv of [
      ["--output"],
      ["--page-size="],
      ["-o", ""],
      ["-o", "   "],
    ]) {
      assert.throws(
        () => parseArgs(argv, { options }),
        (error) => error instanceof UsageError && /requires a value$/.test(error.message),
      );
    }
  });

  it("rejects values passed to boolean flags", () => {
    assert.throws(
      () => parseArgs(["--audio-wav=true"], { options }),
      (error) =>
        error instanceof UsageError &&
        error.message === "option --audio-wav does not take a value",
    );
  });

  it("rejects duplicate flag registration", () => {
    assert.throws(
      () =>
        parseArgs([], {
          options: [{ name: "x", flags: ["-x", "-x"], kind: "flag" }],
        }),
      /Option flag already defined: -x/,
    );
  });
});
