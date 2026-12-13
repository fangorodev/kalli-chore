import type { Command } from "../command.js";

export const helpCommand: Command = {
  name: "help",
  summary: "Show help for the CLI or a specific command.",
  usage: "help [command]",
  run({ args, io, commands }) {
    const [name] = args;

    if (name === undefined) {
      io.out("Kallichore - quality-of-life utilities for everyday media workflows.");
      io.out();
      io.out("Usage:");
      io.out("  kallichore <command> [options]");
      io.out();
      io.out("Commands:");

      const nameWidth = Math.max(...commands.map((candidate) => candidate.name.length)) + 2;

      for (const command of commands) {
        io.out(`  ${command.name.padEnd(nameWidth)} ${command.summary}`);
      }

      io.out();
      io.out("Run 'kallichore help <command>' for details about a command.");
      return 0;
    }

    const command = commands.find(
      (candidate) => candidate.name === name || candidate.aliases?.includes(name),
    );

    if (command === undefined) {
      io.err(`Unknown command: ${name}`);
      io.err("Run 'kallichore help' to see available commands.");
      return 2;
    }

    io.out(`Usage: kallichore ${command.usage}`);
    io.out();
    io.out(command.summary);

    if (command.aliases !== undefined && command.aliases.length > 0) {
      io.out();
      io.out(`Aliases: ${command.aliases.join(", ")}`);
    }

    if (command.subcommands !== undefined && command.subcommands.length > 0) {
      io.out();
      io.out("Commands:");

      const nameWidth =
        Math.max(...command.subcommands.map((subcommand) => subcommand.name.length)) + 2;

      for (const subcommand of command.subcommands) {
        io.out(`  ${subcommand.name.padEnd(nameWidth)} ${subcommand.summary}`);
      }

      io.out();
      io.out(`Run 'kallichore ${command.name} help <command>' for details.`);
    }

    return 0;
  },
};
