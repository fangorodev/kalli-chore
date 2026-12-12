# Agent Instructions

Kallichore is a pnpm-managed Nx monorepo. Read [`README.md`](./README.md) and [`CONTRIBUTING.md`](./CONTRIBUTING.md) before making changes.

## Workspace Rules

- Use `pnpm` for all package management and scripts. Never use `npm` or `yarn`.
- Never create or commit `package-lock.json` or `yarn.lock`. Preserve and commit `pnpm-lock.yaml`.
- Keep changes scoped and minimal. Follow the existing project structure.
- Do not edit generated output such as `dist/`, `.nx/`, or `node_modules/`.

## Common Commands

```bash
pnpm install
pnpm nx show projects
pnpm nx graph
pnpm nx run-many -t build
```

## Verification

Run the relevant Nx targets after changes. For the current TypeScript packages:

```bash
pnpm nx run-many -t build
```

Report which commands were run and whether they passed.

## Commits

All commits must follow the Conventional Commits format described in [`CONTRIBUTING.md`](./CONTRIBUTING.md), for example:

```text
feat(cli-client): add command registry
docs: document the pnpm development setup
```

Do not commit, amend, rebase, or push unless the user explicitly asks.
