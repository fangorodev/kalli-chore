# CLI Client Next Steps

The `cli-client` package provides the unified `kallichore` command-line entry point. The command surface is being built incrementally.

## Done

- **`media image-to-pdf` adapter.** `kallichore media image-to-pdf ...` delegates to the `media-tools` binary and forwards its stdout, stderr, and exit code.
- **`download fetch` adapter.** `kallichore download fetch ...` delegates to the `downloader` binary and forwards its stdout, stderr, and exit code, with tests against fake and sibling-built binaries.
- **Binary discovery contract.** `media-tools` is located through `KALLICHORE_MEDIA_TOOLS_BIN`, then the sibling `packages/media-tools/dist/media-tools` build, then `PATH`. Errors explain how to build the binary.
- **Grouped command help.** Commands may advertise `subcommands`, so `kallichore help media` and `kallichore media help image-to-pdf` describe the media surface.
- **Test target.** `pnpm nx test cli-client` builds `media-tools` and the CLI, then runs an integration test that converts real images through the binary.

## Planned work

1. Implement `transcribe` as an adapter to its owning package, following the same spawn-and-forward contract used by `media` and `download`.
2. Add command-specific argument and option parsing in the CLI so adapters can validate inputs before spawning a binary. Today, flags for `media image-to-pdf` are passed through to `media-tools`.
3. Forward subcommand `--help` to the owning binary. The registry currently intercepts `--help` anywhere in the argument list and shows parent-command help instead.
4. Add unit tests for binary discovery and the command registry; the current test suite is integration-focused.
5. Add a `lint` target for TypeScript and wire all targets into CI.
6. Package the CLI and `media-tools` together so a single install provides a working `kallichore` binary without a sibling build.

See the [package source](../src) for the command registry and entry point, and the [media-tools CLI contract](../../media-tools/README.md#cli-contract) for the adapter it follows.
