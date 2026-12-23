# Models and Engines

## Current strategy: whisper.cpp GGML

The only transcription engine implemented today is `WhisperCppEngine` (`src/engines/whisper-cpp.ts`), which shells out to `whisper-cli` from [whisper.cpp](https://github.com/ggml-org/whisper.cpp). It expects a whisper.cpp GGML model file (for example `ggml-base.bin`) that already exists on disk.

There is intentionally **no `download-model` command yet**. Provide a model file manually and point to it with `--model` or `KALLICHORE_WHISPER_MODEL`, or place it at the default cache path.

### Model resolution order

1. `--model <path>` / `options.model`
2. `KALLICHORE_WHISPER_MODEL`
3. `$KALLICHORE_CACHE_DIR/models/ggml-base.bin`
4. `~/.cache/kallichore/models/ggml-base.bin`

The default model name is `base` (`ggml-base.bin`), a reasonable speed/accuracy starting point for speech transcription. If the resolved file does not exist or is not a regular file, transcription fails early with `MODEL_NOT_FOUND` and a hint naming `--model` and `KALLICHORE_WHISPER_MODEL`.

### Invocation

```text
whisper-cli -m <model> -f <audio> -l <language|auto> -oj -of <temp>/transcript -np [-t <threads>]
```

- `-oj` requests JSON output, parsed for segment text, `offsets` (milliseconds), `result.language`, and normalized whitespace. Older `timings` values are treated as centiseconds.
- If JSON is absent or unreadable, `<temp>/transcript.txt` is used as a single-segment fallback.
- `-np` suppresses progress printing; `-t` is only passed when `--threads` is set.
- Missing `whisper-cli` maps to `MISSING_TOOL`; a non-zero exit or unreadable output maps to `TRANSCRIBE_FAILED`.

## Future models and engines

- **More whisper.cpp models:** users can already select any compatible GGML file with `--model` or `KALLICHORE_WHISPER_MODEL`. A future model management command could populate `$KALLICHORE_CACHE_DIR/models/` and keep this resolution order intact.
- **Additional engines:** implement the `TranscriptionEngine` interface (`src/engine.ts`) and pass an instance via `TranscribeOptions.engine`, or register it as a new default in `transcribe()`. Source classification, audio preparation, temp cleanup, timeout/abort handling, and transcript assembly stay shared.
- **Non-GGML or remote models:** these belong in a separate engine implementation so `WhisperCppEngine` remains a small, stateless wrapper around `whisper-cli`.
