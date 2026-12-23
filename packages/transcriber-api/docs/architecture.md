# Transcription Architecture

`transcriber-api` is a small pipeline that turns an Instagram reel URL or local media file into a normalized transcript. It intentionally shells out to focused tools instead of embedding download, codec, or inference logic in TypeScript.

## Pipeline

1. **Source classification** (`src/source.ts`)
   - Instagram URLs mirror the Go `downloader` rules: `instagram.com`, `www.instagram.com`, and `m.instagram.com` hosts; `/reel/`, `/reels/`, and `/p/` paths; valid shortcodes; query parameters and fragments stripped; canonicalized to `https://www.instagram.com/reel/<id>/`.
   - Existing local files are resolved to absolute paths.
   - Everything else fails with `UNSUPPORTED_SOURCE`.
2. **Model resolution** (`src/tools.ts`)
   - `--model` / `options.model` wins, then `KALLICHORE_WHISPER_MODEL`, then `$KALLICHORE_CACHE_DIR` or `~/.cache/kallichore` under `models/ggml-base.bin`.
   - Missing model files fail early with `MODEL_NOT_FOUND`, before any fetch or audio conversion runs.
3. **Temporary workspace**
   - A `mkdtemp` directory under the OS temp directory holds `audio.wav` and whisper output.
   - `onTempDir` is called once the directory exists. `keepTemp` preserves it for debugging; otherwise it is removed in a `finally` block on both success and failure.
   - The whole operation accepts a timeout (`timeoutMs`) and an external `AbortSignal`; the combined abort signal is passed to child processes, which are killed if aborted.
4. **Audio acquisition**
   - **Reels:** reuse the Go downloader binary rather than running `yt-dlp`/`ffmpeg` again in this package:
     ```text
     downloader fetch <canonical-url> --output <tmp>/audio.wav --audio-wav [--cookies <file>]
     ```
     The binary is resolved through `KALLICHORE_DOWNLOADER_BIN`, the sibling `packages/downloader/dist/downloader` build, then `PATH` (`.exe` on win32). Downloader exit code `2` and non-zero failures map to `FETCH_FAILED` with actionable hints. Stderr and messages are sanitized to replace cookie paths with `<cookies>`.
   - **Local files:** run `ffmpeg -y -hide_banner -loglevel error -i <input> -vn -ar 16000 -ac 1 -c:a pcm_s16le <tmp>/audio.wav`, resolved through `KALLICHORE_FFMPEG_BIN` or `ffmpeg` on `PATH`. Failures map to `AUDIO_FAILED`; a missing executable maps to `MISSING_TOOL`.
5. **Transcription engine** (`src/engines/whisper-cpp.ts`)
   - `WhisperCppEngine` invokes:
     ```text
     whisper-cli -m <model> -f <audio> -l <language|auto> -oj -of <tmp>/transcript -np [-t <threads>]
     ```
   - `whisper-cli` is resolved through `KALLICHORE_WHISPER_BIN` or `PATH` (`.exe` on win32). Missing binaries map to `MISSING_TOOL`; non-zero exits map to `TRANSCRIBE_FAILED`.
   - Output is read from `<prefix>.json` first (`transcription[].offsets` in milliseconds; `timings` fallback in centiseconds; `result.language`), falling back to `<prefix>.txt`. Whitespace is normalized and segments are joined with single spaces.
6. **Transcript assembly** (`src/transcribe.ts`)
   - Builds `{ text, segments, language?, engine, model?, source, durationMs? }`.
   - `durationMs` is derived from the maximum segment end when available.

## Extensibility seams

- **`TranscriptionEngine`** (`src/engine.ts`): `WhisperCppEngine` is the only backend today, but `transcribe()` accepts an injected `engine`, so a cloud API or alternate local engine can implement `name` + `transcribe(request, context)` without changing source handling, temp cleanup, or error mapping.
- **`CommandExecutor`** (`src/executor.ts`): all child process calls go through one function type. The default `runCommand` spawns and captures stdio with timeout/abort support; tests inject fakes or run fake executable scripts.
- **Tool resolution** (`src/tools.ts`): binary and model lookups are pure functions over `env`/`platform`/`moduleUrl`, keeping environment precedence testable without executing real tools.
- **Errors** (`src/errors.ts`): every failure carries a stable `TranscribeErrorCode` and optional `hint`; the CLI formats these uniformly.
