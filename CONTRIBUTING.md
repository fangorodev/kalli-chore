# Contributing to Kallichore

Kallichore is a pnpm-managed Nx monorepo. This guide covers the development workflow and the commit conventions used by both human and agentic contributors.

## Development Setup

Prerequisites:

- Node.js 20.19 or newer
- pnpm 12 (the exact version is pinned in `package.json` via `packageManager`)
- Go, Rust, or Python only when working in a package that needs them

Install dependencies and inspect the workspace from the repository root:

```bash
pnpm install
pnpm nx show projects
pnpm nx graph
```

Use `pnpm` for all dependency and script operations. Do not use `npm` or `yarn`, and do not commit a `package-lock.json` or `yarn.lock`. When dependencies change, commit the updated `pnpm-lock.yaml`.

Add dependencies at the appropriate workspace level:

```bash
pnpm add <package> --filter @kallichore/<project>
pnpm add -D <package> --filter @kallichore/<project>
pnpm add -D <package> --workspace-root
```

## Workspace Conventions

- Every directory under `packages/` is an Nx project.
- Run tasks through Nx from the repository root, for example `pnpm nx run-many -t build`.
- Keep changes scoped to the package or configuration being changed.
- Update documentation when structure, tooling, or commands change.
- Do not commit generated output such as `dist/`, `.nx/`, or `node_modules/`.
- Before opening a pull request, run the relevant Nx targets. For the current TypeScript packages that means:

  ```bash
  pnpm nx run-many -t build
  ```

## Commit Messages: Conventional Commits

All commits must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```text
<type>(<scope>): <description>

[optional body]

[optional footer(s)]
```

Guidelines:

- `type` is required and must be one of the types below.
- `scope` is optional but strongly recommended; use a package name or `workspace`.
- The description should be imperative, lowercase, and end without a period.
- Keep the subject concise (roughly 72 characters or fewer).
- Use the body to explain *why* the change was made when the subject is not enough.
- Keep one logical change per commit.
- Mark breaking changes with `!` after the type/scope and describe them in a `BREAKING CHANGE:` footer.

### Allowed types

| Type | Use for |
| --- | --- |
| `feat` | A new user-facing capability |
| `fix` | A bug fix |
| `docs` | Documentation-only changes |
| `refactor` | Code changes that neither add a feature nor fix a bug |
| `perf` | Performance improvements |
| `test` | Adding or updating tests |
| `build` | Build system or dependency changes |
| `ci` | CI/CD configuration changes |
| `chore` | Maintenance that does not fit the other types |
| `revert` | Reverting a previous commit |

### Recommended scopes

Use the package name when the change is specific to a package: `media-tools`, `downloader`, `transcriber-api`, or `cli-client`. Use `workspace` for root-level tooling, CI, and dependency changes. Omit the scope for repository-wide documentation changes.

### Examples

```text
feat(cli-client): add command registry
fix(downloader): handle interrupted downloads
docs: document the pnpm development setup
build(workspace): migrate the workspace to pnpm
chore(workspace): configure Nx task caching
test(transcriber-api): cover retry handling
```

Breaking change example:

```text
feat(transcriber-api)!: change transcription response shape

BREAKING CHANGE: the `segments` field is now returned as a map keyed by
segment ID instead of an array.
```

## Agentic Development

Agent sessions must also read [`AGENTS.md`](./AGENTS.md). In short:

- Use `pnpm` exclusively and preserve the pnpm lockfile.
- Inspect the existing workspace before changing files.
- Keep changes minimal and within the requested scope.
- Run relevant Nx verification commands before reporting completion.
- Do not commit, amend, rebase, or push unless the user explicitly asks.
- Use the Conventional Commit format above for any commit you are asked to create.
