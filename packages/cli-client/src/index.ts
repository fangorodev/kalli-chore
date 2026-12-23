export type {
  Command,
  CommandContext,
  CommandIO,
  CommandSummary,
} from "./command.js";
export {
  createDefaultCommands,
  downloadCommand,
  helpCommand,
  mediaCommand,
  transcribeCommand,
  versionCommand,
} from "./commands/index.js";
export {
  MEDIA_TOOLS_BIN_ENV,
  resolveMediaToolsBinary,
  runMediaTools,
} from "./media-tools.js";
export type { MediaToolsResult, RunMediaToolsOptions } from "./media-tools.js";
export {
  TRANSCRIBER_API_BIN_ENV,
  resolveTranscriberApiBinary,
  runTranscriberApi,
} from "./transcriber-api.js";
export type {
  RunTranscriberApiOptions,
  TranscriberApiInvocation,
  TranscriberApiResult,
} from "./transcriber-api.js";
export {
  CommandRegistry,
  EXIT_FAILURE,
  EXIT_SUCCESS,
  EXIT_USAGE,
} from "./registry.js";
export { VERSION } from "./version.js";
