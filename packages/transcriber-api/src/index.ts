export {
  TranscribeError,
  type TranscribeErrorCode,
  type TranscribeErrorOptions,
} from "./errors.js";
export {
  classifyFile,
  classifySource,
  parseInstagramUrl,
  type FileSource,
  type InstagramReel,
  type InstagramSource,
  type Source,
} from "./source.js";
export {
  CACHE_DIR_ENV,
  DOWNLOADER_BIN_ENV,
  FFMPEG_BIN_ENV,
  WHISPER_BIN_ENV,
  WHISPER_MODEL_ENV,
  resolveDownloaderBinary,
  resolveFfmpegBinary,
  resolveModelPath,
  resolveWhisperBinary,
  type ModelResolutionOptions,
} from "./tools.js";
export {
  errorMessage,
  isMissingExecutableError,
  runCommand,
  sanitizeCookiesPath,
  summarizeProcessError,
  type CommandExecutor,
  type CommandOptions,
  type CommandResult,
} from "./executor.js";
export type {
  EngineContext,
  EngineTranscript,
  EngineTranscriptionRequest,
  TranscriptSegment,
  TranscriptionEngine,
} from "./engine.js";
export {
  WhisperCppEngine,
  buildWhisperArgs,
  parseWhisperJson,
  parseWhisperText,
  type WhisperArgsOptions,
  type WhisperCppEngineOptions,
} from "./engines/whisper-cpp.js";
export {
  transcribe,
  transcribeFile,
  transcribeReel,
  type Transcript,
  type TranscribeOptions,
} from "./transcribe.js";
