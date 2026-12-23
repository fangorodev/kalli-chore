# Kallichore

Kallichore is a polyglot monorepo for quality-of-life utilities that make everyday media and file workflows less tedious. It centralizes tools that often interact with external platforms; for example, converting images to PDFs, downloading media, and transcribing audio; behind a consistent, well-organized workspace.

## Project Goals & Tech Stack

### Purpose

Many useful utilities are scattered across scripts, standalone binaries, and one-off projects. Kallichore brings them together so that:

- Shared tooling, configuration, and caching live in one place.
- Each utility can use the language best suited to its job.
- A common CLI can expose the collection through a single interface.
- External platform integrations are isolated behind clear API boundaries.

### Polyglot Monorepo Philosophy

Different workloads have different strengths, so Kallichore is intentionally multi-language. Nx provides one workspace, one dependency graph, and one task runner across all of them.

| Layer | Technology | Role |
| --- | --- | --- |
| **Management** | [Nx](https://nx.dev/) | Dependency graphing, task orchestration, and build/test caching across projects. |
| **Core / Fast Utilities** | Go, Rust | Performance-critical binaries such as downloading, hashing, and media processing. |
| **API / Web Wrappers** | Node.js, TypeScript | I/O-heavy services and wrappers around external APIs. |
| **File / Data Processing** | Python | Media manipulation, file transformation, and data processing scripts. |

The goal is not to force every project into the same runtime, but to keep the developer experience consistent: install once at the root, run tasks through Nx, and let Nx understand how projects depend on one another.

## Repository Structure

```text
kallichore/
├── packages/
│   ├── media-tools/       # Python/Go media and file processing (e.g., image-to-PDF)
│   ├── downloader/        # High-performance Go/Rust download utilities
│   ├── transcriber-api/   # Node.js/TypeScript API wrappers for transcription
│   └── cli-client/        # Unified TypeScript command-line interface
├── AGENTS.md              # Instructions for agentic development sessions
├── CONTRIBUTING.md        # Development workflow and Conventional Commits
├── nx.json                # Nx workspace configuration and cache defaults
├── pnpm-workspace.yaml    # pnpm workspace package globs
├── tsconfig.base.json     # Shared TypeScript compiler options
├── package.json           # Root workspace manifest and Nx scripts
└── README.md
```

### Package Overview

- **`packages/media-tools`** -> Media and file manipulation utilities implemented in Python or Go. Ships the Go `image-to-pdf` converter.
- **`packages/downloader`** -> Performance-sensitive download binaries implemented in Go or Rust.
- **`packages/transcriber-api`** -> TypeScript library and CLI that transcribes Instagram reels and local media with the Go downloader, `ffmpeg`, and `whisper.cpp`. See the [transcriber-api README](./packages/transcriber-api/README.md).
- **`packages/cli-client`** -> The unified command-line entry point that ties the utilities together. See [CLI next steps](./packages/cli-client/docs/next-steps.md) for planned command work.

All four packages now have working implementations and tests; the CLI adapter for `transcribe` is the remaining planned CLI work.

## Getting Started

```bash
pnpm install          # Install workspace dependencies
pnpm nx show projects # List projects known to Nx
pnpm nx graph         # Open the interactive project graph
pnpm nx run-many -t build
pnpm nx run-many -t lint
pnpm nx run-many -t test
```

> Builds are wired for the implemented packages. Targets become meaningful for each package as its implementation is added.

### CLI

Build the CLI, which also builds and bundles the Go binaries it delegates to, then inspect the command structure:

```bash
pnpm nx build cli-client
node packages/cli-client/dist/cli.js --help
node packages/cli-client/dist/cli.js media image-to-pdf -o photos.pdf page-1.png page-2.jpg
```

The `packages/cli-client/dist` directory is self-contained for its native tools: `dist/bin/` contains the host-platform `media-tools` and `downloader` binaries copied during the build, so it works without sibling package builds. Keep `package.json` next to `dist/` as in the package layout, since the CLI reads its version from it.

Commands are registered through a small command registry. `help` and `version` are built in, `media` delegates to `media-tools`, `download` delegates to `downloader`, and `transcribe` remains an entry point that will delegate to its package once available.

The CLI locates `media-tools` through `KALLICHORE_MEDIA_TOOLS_BIN`, the bundled `dist/bin` copy, the sibling `packages/media-tools/dist` build, or `PATH`. It locates `downloader` the same way through `KALLICHORE_DOWNLOADER_BIN`, the bundled `dist/bin` copy, the sibling `packages/downloader/dist` build, or `PATH`. See the [media-tools CLI contract](./packages/media-tools/README.md#cli-contract) and the [downloader CLI contract](./packages/downloader/README.md#cli-contract) for options, exit codes, and output.

The underlying transcription CLI and library live in [`packages/transcriber-api`](./packages/transcriber-api/README.md); it can be built and tested with `pnpm nx build transcriber-api` and `pnpm nx test transcriber-api`.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for development setup and the required Conventional Commits format. Agent sessions should begin with [`AGENTS.md`](./AGENTS.md).
