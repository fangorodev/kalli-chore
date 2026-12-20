# Downloader

High-performance download utilities implemented in Go.

The first utility is `fetch`, a dependency-free Go binary that downloads a single Instagram reel (or post) to a local file. Downloads use `yt-dlp` internally; `--audio-wav` additionally uses `ffmpeg` to extract 16 kHz mono PCM WAV.

## Building and testing

```bash
pnpm nx build downloader
pnpm nx test downloader
```

`pnpm nx build downloader` writes the binary to `packages/downloader/dist/downloader`.

Tests use fake `yt-dlp` and `ffmpeg` binaries and local fixtures, so they never access the network.

## CLI contract

```text
downloader <command> [options]

Commands:
  fetch     Fetch a single Instagram reel to a local file.
  help      Show this help.
  version   Print the downloader version.
```

### `fetch`

```text
downloader fetch <url> [options]

Options:
  -o, --output <path>   Destination file or existing directory. Required.
      --cookies <file>  Netscape cookies.txt for login-gated content.
      --audio-wav       Extract 16 kHz mono PCM WAV instead of raw media.
  -h, --help            Show this help.
```

Behavior:

- Exactly one URL is accepted per invocation; playlists are disabled, so one URL always produces one file.
- Input URLs may use `instagram.com`, `www.instagram.com`, or `m.instagram.com` hosts with `/reel/`, `/reels/`, or `/p/` paths. They are canonicalized to `https://www.instagram.com/reel/<id>/` and query parameters, fragments, and tracking data are stripped. Unsupported hosts and paths fail as runtime errors.
- Default output is the best single MP4-compatible media stream. With `--audio-wav`, the best audio stream is downloaded and converted to 16 kHz mono 16-bit PCM WAV.
- If `--output` is an existing directory (or ends with a path separator and exists), the file is named `<reel-id>.mp4` or `<reel-id>.wav`. Otherwise the path is used as the exact destination file; its parent directory must exist.
- `--cookies` forwards a Netscape `cookies.txt` file to `yt-dlp`. The cookies path is never written to stdout, stderr, or error messages.
- Downloads are staged in a temporary directory next to the destination and moved into place only after the download (and optional WAV extraction) succeeds. A failed fetch leaves no partial destination file.

Output contract, which callers rely on:

- Success: exit code `0`; a single line `Wrote <path>` on stdout.
- Usage errors (missing `--output`, missing or multiple URLs, unknown option, option missing its value): exit code `2`; message on stderr; nothing is written.
- Runtime errors (private or login-required content, expired or removed content, rate limiting, unsupported URL, missing tool, download or post-processing failure): exit code `1`; message on stderr. Error messages identify missing tools and the relevant environment override.
- `--help` and `version` exit `0` and write to stdout; the top-level command with no arguments prints usage to stderr and exits `2`.

## External tools and environment

- `yt-dlp` is required for all downloads. Set `KALLICHORE_YTDLP_BIN` to use a specific executable instead of `yt-dlp` on `PATH`.
- `ffmpeg` is required only for `--audio-wav`. Set `KALLICHORE_FFMPEG_BIN` to use a specific executable instead of `ffmpeg` on `PATH`.
- If either tool cannot be found, the error names the tool and its environment override so callers can show an actionable hint.

## Cross-package invocation

Consumers such as `@kallichore/cli-client` locate the binary through `KALLICHORE_DOWNLOADER_BIN`, matching the `KALLICHORE_MEDIA_TOOLS_BIN` and `KALLICHORE_TRANSCRIBER_BIN` conventions. When it is unset, consumers should fall back to the sibling workspace build at `packages/downloader/dist/downloader` and then `downloader` on `PATH`. Keep the CLI surface above stable when changing the implementation.
