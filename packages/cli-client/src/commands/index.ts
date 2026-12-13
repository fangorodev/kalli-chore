import type { Command } from "../command.js";
import { helpCommand } from "./help.js";
import { downloadCommand, mediaCommand, transcribeCommand } from "./stubs.js";
import { versionCommand } from "./version.js";

export { helpCommand } from "./help.js";
export { downloadCommand, mediaCommand, transcribeCommand } from "./stubs.js";
export { versionCommand } from "./version.js";

export function createDefaultCommands(): Command[] {
  return [
    helpCommand,
    versionCommand,
    mediaCommand,
    downloadCommand,
    transcribeCommand,
  ];
}
