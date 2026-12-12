import type { Command } from "../command.js";
import { VERSION } from "../version.js";

export const versionCommand: Command = {
  name: "version",
  summary: "Print the CLI version.",
  usage: "version",
  run({ io }) {
    io.out(VERSION);
    return 0;
  },
};
