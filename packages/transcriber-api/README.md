# Transcriber API

TypeScript library and CLI for transcribing Instagram reels and local audio/video files with [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

Reels reuse the Go `downloader` package's `fetch --audio-wav` pipeline; this package shells out to `ffmpeg`, `downloader`, and `whisper-cli` rather than reimplementing media downloads or inference. See [architecture](./docs/architecture.md) and [models](./docs/models.md) for the pipeline and model strategy.

## Building and testing

```bash
pnpm nx build transcriber-api
pnpm nx test transcriber-api
pnpm nx lint transcriber-api
```

`pnpm nx build transcriber-api` writes the library to `packages/transcriber-api/dist/index.js` and the CLI entry point to `packages/transcriber-api/dist/cli.js`.

Tests use fake executable scripts for `downloader`, `ffmpeg`, and `whisper-cli`, so they never touch the network or require real media tools.

## CLI contract

```text
transcriber-api <command> [options]

Commands:
  transcribe   Transcribe an Instagram reel or local audio/video file.
  help         Show this help.
  version      Print the transcriber-api version.
```

### `transcribe`

```text
transcriber-api transcribe <url|file> [options]

Options:
  -l, --language <lang>   Spoken language code, or "auto" (default: auto).
  -m, --model <path>      whisper.cpp GGML model file.
  -t, --threads <n>       Worker threads passed to whisper-cli.
  -o, --out <file>        Write the result to a file instead of stdout.
      --json              Print or write the full transcript JSON.
      --cookies <file>    Netscape cookies.txt for login-gated reels.
      --timeout-ms <ms>   Abort after this many milliseconds.
      --keep-temp         Keep temporary audio and whisper output.
  -h, --help              Show this help.
```

Behavior:

- Sources are either Instagram reel/post URLs (`instagram.com`, `www.instagram.com`, `m.instagram.com` with `/reel/`, `/reels/`, or `/p/`, canonicalized to `https://www.instagram.com/reel/<id>/`) or existing local files. Other inputs fail with `UNSUPPORTED_SOURCE`.
- Instagram audio is fetched through `downloader fetch <url> --output <tmp>/audio.wav --audio-wav [--cookies <file>]`. Local files are converted with `ffmpeg` to 16 kHz mono 16-bit PCM WAV. Cookie paths are never echoed in output or error messages.
- Audio is transcribed with `whisper-cli -m <model> -f <audio> -l <lang> -oj -of <prefix> -np [-t <threads>]`. JSON offsets are preferred; `.txt` output is used as a fallback.
- Temporary directories are removed on success and failure unless `--keep-temp` is set. With `--keep-temp`, the path is reported on stderr as `Kept temporary directory: <path>`.

Output contract:

- Success: exit code `0`. By default, transcript text is printed to stdout. `--json` prints the full transcript JSON. With `-o/--out <file>`, the selected text or JSON is written to the file and stdout prints `Wrote <path>`.
- Usage errors (missing source, multiple sources, unknown options, missing option values, invalid threads/timeout): exit code `2`; error and hint on stderr; no media tools are spawned before validation.
- Runtime errors: exit code `1`; stderr prints `transcriber-api: <CODE>: <message>` followed by an optional `Hint: <hint>` line.
- `--help`, `help`, and `version` exit `0` and write to stdout; the top-level command with no arguments prints usage to stderr and exits `2`.

### Transcript JSON

```json
{
  "text": "Hello world",
  "segments": [
    { "text": "Hello world", "startMs": 0, "endMs": 1200 }
  ],
  "language": "en",
  "engine": "whisper-cpp",
  "model": "/path/to/ggml-base.bin",
  "source": "https://www.instagram.com/reel/CxYz123AbC/",
  "durationMs": 1200
}
```

`language`, `model`, and `durationMs` are present when known.

### Error taxonomy

| Code | Meaning |
| --- | --- |
| `USAGE` | Invalid CLI or library options. Exit code `2` in the CLI. |
| `UNSUPPORTED_SOURCE` | Input is neither a supported Instagram URL nor an existing local file. |
| `FETCH_FAILED` | `downloader` failed or rejected the reel fetch request. |
| `AUDIO_FAILED` | `ffmpeg` failed to convert the local file. |
| `MISSING_TOOL` | A required executable (`downloader`, `ffmpeg`, or `whisper-cli`) could not be started. |
| `MODEL_NOT_FOUND` | The resolved whisper.cpp model file does not exist. |
| `TRANSCRIBE_FAILED` | `whisper-cli` failed, produced unreadable output, or the operation timed out/was aborted. |

Each error carries an optional `hint` with an actionable next step.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `KALLICHORE_DOWNLOADER_BIN` | Override the `downloader` executable used for reel audio. |
| `KALLICHORE_FFMPEG_BIN` | Override `ffmpeg` used for local file conversion. |
| `KALLICHORE_WHISPER_BIN` | Override `whisper-cli`. |
| `KALLICHORE_WHISPER_MODEL` | Default whisper.cpp GGML model path when `--model` is not passed. |
| `KALLICHORE_CACHE_DIR` | Cache root for the default model path. |
| `KALLICHORE_YTDLP_BIN` | Honored by `downloader`, not read directly by this package. |

## Library API

```ts
import {
  TranscribeError,
  transcribe,
  transcribeFile,
  transcribeReel,
  WhisperCppEngine,
} from "@kallichore/transcriber-api";

const transcript = await transcribe("https://www.instagram.com/reel/CxYz123AbC/", {
  language: "en",
  model: "/path/to/ggml-base.bin",
  threads: 4,
  cookies: "cookies.txt",
  timeoutMs: 120_000,
});
```

- `transcribe(source, options)` classifies a URL or local file, then runs the pipeline.
- `transcribeReel(url, options)` and `transcribeFile(file, options)` force the source kind.
- `TranscribeOptions` supports `language`, `model`, `threads`, `cookies`, `keepTemp`, `onTempDir`, `timeoutMs`, `signal`, `env`, `platform`, `executor`, and `engine`.
- `TranscriptionEngine` is the engine seam (implemented by `WhisperCppEngine`); `CommandExecutor` is injectable for tests or custom process handling.
- `TranscribeError` exposes `code` and optional `hint`.

See [docs/architecture.md](./docs/architecture.md) for pipeline details and [docs/models.md](./docs/models.md) for model resolution and engine extensibility.

## Cross-package invocation

`@kallichore/cli-client` locates this package via `KALLICHORE_TRANSCRIBER_BIN`, the sibling `packages/transcriber-api/dist/cli.js` build (run with Node), or `transcriber-api` on `PATH`. Keep the CLI surface above stable when changing the implementation.
