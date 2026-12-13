export interface CommandIO {
  readonly out: (message?: string) => void;
  readonly err: (message?: string) => void;
}

export interface CommandContext {
  /** Arguments passed after the command name. */
  readonly args: readonly string[];
  /** Output helpers so commands do not write to process streams directly. */
  readonly io: CommandIO;
  /** Every registered command, useful for help and command discovery. */
  readonly commands: readonly Command[];
}

export interface Command {
  /** Primary name used to invoke the command. */
  readonly name: string;
  /** One-line description shown in command listings. */
  readonly summary: string;
  /** Usage line without the leading CLI name, for example `media <command>`. */
  readonly usage: string;
  /** Alternate names that resolve to the same command. */
  readonly aliases?: readonly string[];
  /** Subcommands shown in help output for grouping commands such as `media`. */
  readonly subcommands?: readonly CommandSummary[];
  run(context: CommandContext): number | Promise<number>;
}

/** A command that runs inside another command, such as `media image-to-pdf`. */
export interface CommandSummary {
  readonly name: string;
  readonly summary: string;
  /** Usage line without the parent command name. */
  readonly usage: string;
}
