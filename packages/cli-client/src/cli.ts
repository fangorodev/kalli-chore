#!/usr/bin/env node
import type { CommandIO } from "./command.js";
import { createDefaultCommands } from "./commands/index.js";
import { CommandRegistry } from "./registry.js";

const io: CommandIO = {
  out: (message = "") => {
    process.stdout.write(`${message}\n`);
  },
  err: (message = "") => {
    process.stderr.write(`${message}\n`);
  },
};

async function main(argv: readonly string[]): Promise<void> {
  const registry = new CommandRegistry().register(...createDefaultCommands());
  process.exitCode = await registry.run(argv, io);
}

void main(process.argv.slice(2));
