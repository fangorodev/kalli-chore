import type { Command, CommandIO } from "./command.js";

export const EXIT_SUCCESS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

export class CommandRegistry {
  readonly #commands = new Map<string, Command>();
  readonly #aliases = new Map<string, Command>();

  register(...commands: readonly Command[]): this {
    for (const command of commands) {
      this.#assertNameAvailable(command.name);

      this.#commands.set(command.name, command);

      for (const alias of command.aliases ?? []) {
        this.#assertNameAvailable(alias);
        this.#aliases.set(alias, command);
      }
    }

    return this;
  }

  list(): readonly Command[] {
    return [...this.#commands.values()];
  }

  resolve(name: string): Command | undefined {
    return this.#commands.get(name) ?? this.#aliases.get(name);
  }

  async run(argv: readonly string[], io: CommandIO): Promise<number> {
    const [first, ...rest] = argv;

    if (first === undefined || first === "--help" || first === "-h") {
      return this.#runByName("help", [], io);
    }

    if (first === "--version" || first === "-v") {
      return this.#runByName("version", [], io);
    }

    const command = this.resolve(first);

    if (command === undefined) {
      io.err(`Unknown command: ${first}`);
      io.err("Run 'kallichore help' to see available commands.");
      return EXIT_USAGE;
    }

    // Grouped commands handle `--help` themselves so subcommand help can be
    // forwarded to the owning binary.
    const hasSubcommands = (command.subcommands ?? []).length > 0;

    if (!hasSubcommands && (rest.includes("--help") || rest.includes("-h"))) {
      return this.#runByName("help", [command.name], io);
    }

    return this.#execute(command, rest, io);
  }

  #assertNameAvailable(name: string): void {
    if (this.#commands.has(name) || this.#aliases.has(name)) {
      throw new Error(`Command name already registered: ${name}`);
    }
  }

  async #runByName(name: string, args: readonly string[], io: CommandIO): Promise<number> {
    const command = this.resolve(name);

    if (command === undefined) {
      io.err(`Command is not registered: ${name}`);
      return EXIT_FAILURE;
    }

    return this.#execute(command, args, io);
  }

  async #execute(command: Command, args: readonly string[], io: CommandIO): Promise<number> {
    try {
      return await command.run({
        args,
        io,
        commands: this.list(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      io.err(`Command '${command.name}' failed: ${message}`);
      return EXIT_FAILURE;
    }
  }
}
