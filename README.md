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

- **`packages/media-tools`** -> Media and file manipulation utilities implemented in Python or Go.
- **`packages/downloader`** -> Performance-sensitive download binaries implemented in Go or Rust.
- **`packages/transcriber-api`** -> TypeScript wrappers for transcription services and external APIs.
- **`packages/cli-client`** -> The unified command-line entry point that ties the utilities together. See [CLI next steps](./packages/cli-client/docs/next-steps.md) for planned command work.

Projects are intentionally minimal at this stage. The structure and documentation establish where each concern belongs; implementation will be added incrementally.

## Getting Started

```bash
pnpm install          # Install workspace dependencies
pnpm nx show projects # List projects known to Nx
pnpm nx graph         # Open the interactive project graph
pnpm nx run-many -t build
```

> The workspace is currently scaffolded for structure and documentation. Build targets will become meaningful as package implementations are added.

### CLI

Build the CLI and inspect its command structure:

```bash
pnpm nx build cli-client
node packages/cli-client/dist/cli.js --help
```

Commands are registered through a small command registry. The initial set includes `help` and `version`, plus `media`, `download`, and `transcribe` entry points that will delegate to the corresponding packages as they are implemented.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for development setup and the required Conventional Commits format. Agent sessions should begin with [`AGENTS.md`](./AGENTS.md).
