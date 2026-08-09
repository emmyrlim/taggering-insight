# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

`taggering-insight` — a tag visualizer for Magic: The Gathering cards.

The product intent (from `.cursorrules`): an LLM-powered app that derives "tags" from a
card. It reads a custom or existing card plus a library of all other cards, then
recommends cards that are **similar to** or **synergize with** it.

Almost none of that is built yet. As of the TanStack migration the app is one route
rendering a single random Scryfall card name. Treat the repo as a scaffold with a clear
destination, not as a partial implementation to preserve.

## Stack

TanStack Start 1.168 (Vite 8, SSR, server functions) · TanStack Router (file-based) ·
TanStack Query, wired into the router context · React 19.2 · Tailwind v4 · TypeScript 6 ·
ESLint + Prettier.

Package manager is **pnpm** (`pnpm-lock.yaml`). `pnpm-workspace.yaml` exists but only
carries `allowBuilds` for esbuild/lightningcss — this is **not** a monorepo.

## Commands

| Command | Notes |
| --- | --- |
| `pnpm dev` | Vite dev server on **port 3000** |
| `pnpm build` | Builds both client and SSR bundles |
| `pnpm typecheck` | `tsc --noEmit` — **separate from lint; lint alone misses type errors** |
| `pnpm lint` | ESLint |
| `pnpm format` | `prettier --write . && eslint --fix` |
| `pnpm generate-routes` | `tsr generate` — regenerates `src/routeTree.gen.ts` |

Run `typecheck`, `lint`, and `build` before calling work done. There are **no tests** and
no test runner configured.

If `pnpm dev` needs to be stopped, kill by port (`kill $(lsof -ti :3000)`) — the process
command line is `node .../vite/bin/vite.js dev --port 3000`, so `pkill -f "vite dev"`
silently matches nothing.

## Layout

```
src/
  routes/                       file-based routes; __root.tsx is the document shell
  modules/<feature>/            feature code — currently only `tagging/`
  integrations/tanstack-query/  QueryClient + devtools wiring
  router.tsx                    router construction + SSR query integration
  routeTree.gen.ts              GENERATED — never edit by hand
```

- Path alias `#/*` → `./src/*` (`@/*` also resolves, but prefer `#/*`; it is the one
  declared in `package.json` `imports`).
- New features go under `src/modules/<feature>/`, not directly in `src/routes/`. Routes
  should stay thin and import from modules.

## Conventions and traps

- **`noUnusedLocals` and `noUnusedParameters` are on.** An unused import fails
  `pnpm typecheck`. The original TanStack scaffold shipped three unused imports in
  `src/router.tsx` and did not pass its own typecheck; they have been removed.
- **Nine `@tanstack/*` deps declare `"latest"`** in `package.json` — a TanStack CLI
  scaffold default. `"latest"` is a mutable dist-tag, not a range, so it has no upper
  bound and will cross majors. `pnpm-lock.yaml` is the only thing currently holding
  versions steady. See "Open tasks" below.
- Scryfall (`api.scryfall.com`) is public and keyless, so calling it from a `useQuery`
  in the browser is fine.
- **LLM calls must not follow that pattern.** Put them behind a
  `createServerFn` server function so the API key stays server-side and responses can
  stream. See `src/modules/tagging/useCardTags.ts` for the existing client-side shape and
  do *not* copy it for anything requiring a secret.

## Open tasks

Handoff notes as of 2026-08-09. Delete each item once done.

### 1. Pin the nine `"latest"` deps in `package.json`

Replace each `"latest"` with the range below. These match what `pnpm-lock.yaml` already
resolved, so **no reinstall is needed and the lockfile should not change** — this only
makes the manifest state what the code was written against. Caret for 1.x/5.x; tilde for
the 0.x packages, where semver puts breaking changes in the *minor* position.

| Package | Replace `"latest"` with |
| --- | --- |
| `@tanstack/react-start` | `^1.168.42` |
| `@tanstack/react-router` | `^1.170.25` |
| `@tanstack/react-router-ssr-query` | `^1.167.1` |
| `@tanstack/react-router-devtools` | `^1.167.1` |
| `@tanstack/react-query` | `^5.101.4` |
| `@tanstack/react-query-devtools` | `^5.101.4` |
| `@tanstack/react-devtools` | `~0.10.9` |
| `@tanstack/devtools-vite` | `~0.8.3` |
| `@tanstack/eslint-config` | `~0.4.0` |

Verify with `pnpm install --frozen-lockfile` — it should succeed and report no changes.

### 2. Finish `/mattpocock-skills:setup-matt-pocock-skills`

The skill was started from `~/Dev` (wrong scope) and interrupted during exploration.
Re-run it from inside this folder. Exploration already resolved every branch:

- **Section A (issue tracker)** → **GitHub**. Remote is `git@github.com:emmyrlim/taggering-insight.git`.
  Leave the "PRs as a request surface" flag off.
- **Section B (triage labels)** → **runs**; the `triage` skill is installed. Keep the five
  default labels unless there's reason not to.
- **Section C (domain docs)** → **single-context**. Not a monorepo: no `packages/`, no
  `workspaces` field, and `pnpm-workspace.yaml` carries only `allowBuilds`.
- **Step 4 (file to edit)** → this file. `CLAUDE.md` exists, so the skill must edit it and
  must **not** create `AGENTS.md`.

The skill will want to seed `CONTEXT.md`. The only existing statement of product intent is
`.cursorrules` (3 lines, reproduced under "What this is" above) — worth expanding by hand
rather than accepting an empty template.

### 3. Push the branch

`migrate-to-tanstack-start` is committed but **unpushed**; `origin/main` is still the
Next.js version. Push (and open a PR) once the migration has been reviewed.

## History

Originally scaffolded with `create-next-app` (Mar 2025) and left at ~35 lines of original
code on top of untouched boilerplate. Migrated to TanStack Start in Aug 2026 — Next.js was
providing nothing here, since `page.tsx` was `"use client"` and the app has no SEO
requirement. Pre-migration history is preserved in `git log`.
