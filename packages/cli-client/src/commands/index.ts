import type { Command } from "../command.js";
import { downloadCommand } from "./download.js";
import { helpCommand } from "./help.js";
import { mediaCommand } from "./media.js";
import { transcribeCommand } from "./transcribe.js";
import { versionCommand } from "./version.js";

export { downloadCommand } from "./download.js";
export { helpCommand } from "./help.js";
export { mediaCommand } from "./media.js";
export { transcribeCommand } from "./transcribe.js";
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
