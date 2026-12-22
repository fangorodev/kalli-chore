/** True when `-h` or `--help` appears before the `--` terminator. */
export function hasHelpFlag(argv: readonly string[]): boolean {
  for (const token of argv) {
    if (token === "--") {
      return false;
    }

    if (token === "-h" || token === "--help") {
      return true;
    }
  }

  return false;
}

/** Raised when CLI arguments violate a command's usage contract. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface OptionDefinition {
  /** Key used in `ParsedArgs.values` / `flags`. */
  readonly name: string;
  /** Accepted spellings including leading dashes, for example `["-o", "--output"]`. */
  readonly flags: readonly string[];
  readonly kind: "value" | "flag";
  /** Allowed values for `value` options. */
  readonly choices?: readonly string[];
  /** Compare `choices` without regard to case. */
  readonly caseInsensitive?: boolean;
}

export interface ParseArgsSpec {
  readonly options: readonly OptionDefinition[];
}

export interface ParsedArgs {
  readonly values: ReadonlyMap<string, string>;
  readonly flags: ReadonlySet<string>;
  readonly positionals: readonly string[];
}

/**
 * Parses command arguments into value options, boolean flags, and positionals.
 *
 * Supports `--opt value`, `--opt=value`, short aliases, and the `--`
 * terminator. Rejects unknown options, options missing a value, and values
 * outside the declared choices. Required options and positional counts are
 * left to callers so `--help` can bypass them.
 */
export function parseArgs(
  argv: readonly string[],
  spec: ParseArgsSpec,
): ParsedArgs {
  const definitions = new Map<string, OptionDefinition>();

  for (const option of spec.options) {
    for (const flag of option.flags) {
      if (definitions.has(flag)) {
        throw new Error(`Option flag already defined: ${flag}`);
      }

      definitions.set(flag, option);
    }
  }

  const values = new Map<string, string>();
  const flags = new Set<string>();
  const positionals: string[] = [];
  let endOfFlags = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === undefined) {
      break;
    }

    if (endOfFlags || token === "-" || !token.startsWith("-")) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      endOfFlags = true;
      continue;
    }

    const equalsIndex = token.indexOf("=");
    const flag = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
    const inlineValue = equalsIndex === -1 ? undefined : token.slice(equalsIndex + 1);
    const definition = definitions.get(flag);

    if (definition === undefined) {
      throw new UsageError(`unknown option: ${flag}`);
    }

    if (definition.kind === "flag") {
      if (inlineValue !== undefined) {
        throw new UsageError(`option ${flag} does not take a value`);
      }

      flags.add(definition.name);
      continue;
    }

    let value = inlineValue;

    if (value === undefined) {
      const next = argv[index + 1];

      if (next === undefined) {
        throw new UsageError(`${flag} requires a value`);
      }

      value = next;
      index += 1;
    }

    if (value.trim() === "") {
      throw new UsageError(`${flag} requires a value`);
    }

    if (definition.choices !== undefined) {
      const matches = definition.choices.filter((choice) =>
        definition.caseInsensitive === true
          ? choice.toLowerCase() === value.toLowerCase()
          : choice === value,
      );

      if (matches.length === 0) {
        throw new UsageError(
          `invalid value for ${flag}: ${value} (expected ${definition.choices.join(", ")})`,
        );
      }
    }

    values.set(definition.name, value);
  }

  return { values, flags, positionals };
}
