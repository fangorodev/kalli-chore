import type { Command } from "../command.js";
import { helpCommand } from "./help.js";
import { mediaCommand } from "./media.js";
import { downloadCommand, transcribeCommand } from "./stubs.js";
import { versionCommand } from "./version.js";

export { helpCommand } from "./help.js";
export { mediaCommand } from "./media.js";
export { downloadCommand, transcribeCommand } from "./stubs.js";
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
