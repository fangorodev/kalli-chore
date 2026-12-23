import type { CommandExecutor } from "./executor.js";

export interface TranscriptSegment {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface EngineTranscriptionRequest {
  readonly audioPath: string;
  readonly modelPath: string;
  readonly outputDir: string;
  readonly language?: string;
  readonly threads?: number;
}

export interface EngineContext {
  readonly executor: CommandExecutor;
  readonly env: NodeJS.ProcessEnv;
  readonly signal?: AbortSignal;
}

export interface EngineTranscript {
  readonly text: string;
  readonly segments: readonly TranscriptSegment[];
  readonly language?: string;
}

/** Seam for swapping whisper.cpp for another transcription backend later. */
export interface TranscriptionEngine {
  readonly name: string;
  transcribe(
    request: EngineTranscriptionRequest,
    context: EngineContext,
  ): Promise<EngineTranscript>;
}
