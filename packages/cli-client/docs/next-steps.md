# CLI Client Next Steps

The `cli-client` package provides the unified `kallichore` command-line entry point. The command surface is being built incrementally.

## Planned work

1. Implement the `media`, `download`, and `transcribe` commands as adapters to their owning packages.
2. Add command-specific argument and option parsing.
3. Define how the TypeScript CLI invokes the Go, Rust, and Python utilities.
4. Add CLI tests and an Nx `test` target.

See the [package source](../src) for the command registry and entry point.
