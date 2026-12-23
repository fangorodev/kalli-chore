export type TranscribeErrorCode =
  | "USAGE"
  | "UNSUPPORTED_SOURCE"
  | "FETCH_FAILED"
  | "AUDIO_FAILED"
  | "MISSING_TOOL"
  | "MODEL_NOT_FOUND"
  | "TRANSCRIBE_FAILED";

export interface TranscribeErrorOptions {
  /** Actionable next step shown to CLI users. */
  readonly hint?: string;
}

/** Error raised by transcription operations with a stable code and optional hint. */
export class TranscribeError extends Error {
  readonly code: TranscribeErrorCode;
  readonly hint?: string;

  constructor(
    code: TranscribeErrorCode,
    message: string,
    options: TranscribeErrorOptions = {},
  ) {
    super(message);
    this.name = "TranscribeError";
    this.code = code;
    this.hint = options.hint;
  }
}
