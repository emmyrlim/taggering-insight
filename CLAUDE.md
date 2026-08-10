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
- **Every dep is pinned to a range — keep it that way.** The TanStack CLI scaffold shipped
  nine `@tanstack/*` deps as `"latest"`, a mutable dist-tag with no upper bound that will
  cross majors; they were replaced with real ranges on 2026-08-09 (caret for 1.x/5.x,
  tilde for the 0.x packages, where semver puts breaking changes in the *minor* position).
  Do not reintroduce `"latest"`.
- **Changing a specifier alone dirties `pnpm-lock.yaml`.** The lockfile stores the
  specifier string next to the resolved version, so editing a range in `package.json`
  fails `pnpm install --frozen-lockfile` until you run a plain `pnpm install` to refresh
  the `specifier:` lines. That refresh leaves resolved versions untouched — a diff
  touching anything but `specifier:` lines means the range actually moved a version.
- Scryfall (`api.scryfall.com`) is public and keyless, so calling it from a `useQuery`
  in the browser is fine.
- **LLM calls must not follow that pattern.** Put them behind a
  `createServerFn` server function so the API key stays server-side and responses can
  stream. See `src/modules/tagging/useCardTags.ts` for the existing client-side shape and
  do *not* copy it for anything requiring a secret.

## Agent skills

### Issue tracker

GitHub Issues on `emmyrlim/taggering-insight`, driven by the `gh` CLI.
See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical roles, each label string equal to its name.
See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` and `docs/adr/` at the repo root. Neither exists yet;
`/domain-modeling` creates them lazily. See `docs/agents/domain.md`.

## Open tasks

Handoff notes as of 2026-08-09. Delete each item once done.

### 1. Open the migration PR

`migrate-to-tanstack-start` is pushed and tracking `origin`, but `origin/main` is still
the Next.js version — the PR is not open yet. The `gh` CLI is **not installed on this
machine**, so `gh pr create` (and every workflow in `docs/agents/issue-tracker.md`) will
fail until someone runs `brew install gh` and an interactive `gh auth login`. Until then,
open PRs by hand at
`https://github.com/emmyrlim/taggering-insight/pull/new/migrate-to-tanstack-start`.

### 2. `pnpm check` has never passed

`prettier --check .` fails on seven files — `CLAUDE.md`, `README.md`, `package.json`,
`tsconfig.json`, `prettier.config.js`, `src/routes/index.tsx`, `src/styles.css` — and has
done since the migration commit `c95f4a0`; it is not fallout from any later change. Fix
with a single `pnpm format` commit that touches nothing else, so the reformat stays
reviewable. Note `check` is a real script in `package.json` but is missing from the
Commands table above; add it when this is fixed.

## History

Originally scaffolded with `create-next-app` (Mar 2025) and left at ~35 lines of original
code on top of untouched boilerplate. Migrated to TanStack Start in Aug 2026 — Next.js was
providing nothing here, since `page.tsx` was `"use client"` and the app has no SEO
requirement. Pre-migration history is preserved in `git log`.
