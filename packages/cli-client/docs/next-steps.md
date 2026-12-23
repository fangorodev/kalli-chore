# CLI Client Next Steps

The `cli-client` package provides the unified `kallichore` command-line entry point. The command surface is being built incrementally.

## Done

- **`media image-to-pdf` adapter.** `kallichore media image-to-pdf ...` delegates to the `media-tools` binary and forwards its stdout, stderr, and exit code.
- **`download fetch` adapter.** `kallichore download fetch ...` delegates to the `downloader` binary and forwards its stdout, stderr, and exit code, with tests against fake and sibling-built binaries.
- **Binary discovery contract.** `media-tools` and `downloader` are located through their `KALLICHORE_*_BIN` overrides, then the bundled `dist/bin` copy, then their sibling `packages/*/dist` builds, then `PATH`. Errors explain how to build the binary.
- **Self-contained CLI distribution.** `pnpm nx build cli-client` builds `media-tools` and `downloader` and copies the host-platform binaries into `packages/cli-client/dist/bin/`, so the `dist/` directory works without sibling builds (with `package.json` alongside it for version metadata).
- **CLI argument validation.** `media image-to-pdf` and `download fetch` validate required options, positional counts, allowed choices, and unknown options with exit code `2` before spawning their binaries. Domain validation stays in the owning binaries.
- **Subcommand help forwarding.** `kallichore media image-to-pdf --help` and `kallichore download fetch --help` forward to the owning binary for the full option list, while `kallichore media help <command>` keeps the concise CLI view. `<parent> --help` still shows the grouped overview.
- **Grouped command help.** Commands may advertise `subcommands`, so `kallichore help media` and `kallichore media help image-to-pdf` describe the media surface.
- **Test target.** `pnpm nx test cli-client` builds the Go binaries and the CLI, then runs unit tests for binary discovery and the command registry alongside integration tests that drive real binaries.
- **Lint and CI.** TypeScript packages lint with ESLint (type-aware rules over sources and tests), Go packages check `gofmt -l` and `go vet ./...`, and GitHub Actions runs `build`, `lint`, and `test` for every push and pull request to `main`.

## Planned work

1. Implement `transcribe` as an adapter to its owning package, following the same spawn-and-forward contract used by `media` and `download`.

See the [package source](../src) for the command registry and entry point, and the [media-tools CLI contract](../../media-tools/README.md#cli-contract) for the adapter it follows.
