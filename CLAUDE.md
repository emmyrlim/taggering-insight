# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

`taggering-insight` — a tag visualizer for Magic: The Gathering cards.

The product intent (from `.cursorrules`): an LLM-powered app that derives "tags" from a
card. It reads a custom or existing card plus a library of all other cards, then
recommends cards that are **similar to** or **synergize with** it.

None of the LLM part is built yet: `src/modules/tagging/` still only shows a random
Scryfall card. Treat that module as a scaffold with a clear destination, not as a
partial implementation to preserve.

What is built is the **graph lab** (`src/modules/graph-lab/`): graph experiments on card
data from Scryfall Tagger and EDHREC. The first is the graph explorer at
`/explorer/<dataset>`. See `README.md` for what it does and where the data comes from.

## Stack

TanStack Start 1.170 (Vite 8, SSR, server functions) · TanStack Router (file-based) ·
TanStack Query, wired into the router context · React 19.2 · Tailwind v4 · TypeScript 6 ·
ESLint + Prettier · Nitro (server output; picks the Vercel preset by itself when building
there) · HTML nodes over SVG links with d3-zoom for the graph lab · Vitest.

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
| `pnpm test` | Vitest, `test/**/*.test.ts` — graph core and explorer scenes/layout, no DOM |
| `pnpm data` | Refetch every dataset into `public/data/`; ~700 slow, cached requests |
| `pnpm data:home` | Redo the home page's tags and search names from the datasets; no requests |
| `pnpm distance <dataset> <A> <B>` | Distance between two nodes, from the command line |

Run `typecheck`, `lint`, `test`, and `build` before calling work done. `vitest.config.ts`
is separate from `vite.config.ts` on purpose, so tests do not start the Start and Nitro
plugins.

If `pnpm dev` needs to be stopped, kill by port (`kill $(lsof -ti :3000)`) — the process
command line is `node .../vite/bin/vite.js dev --port 3000`, so `pkill -f "vite dev"`
silently matches nothing.

## Layout

```
src/
  routes/                       file-based routes; __root.tsx is the document shell
  modules/<feature>/            feature code — `home/`, `tagging/`, `graph-lab/`
  integrations/tanstack-query/  QueryClient + devtools wiring
  router.tsx                    router construction + SSR query integration
  routeTree.gen.ts              GENERATED — never edit by hand
pipeline/                       scripts that build the datasets (run with tsx, not bundled)
public/data/                    dataset snapshots, committed; the site is as fresh as these
data/                           the pipelines' download cache, not committed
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
- **The graph explorer is not React inside.** `GraphExplorer.tsx` loads the dataset and
  hands an element to `mountExplorer()` (`explorer.ts`), which owns its DOM. It reports
  every change to the URL search params (pushing history when the middle node changes) and
  follows them through `sync()` on Back/Forward; a re-render must not remount it. Its route
  is `ssr: false`.
- **Clicking a node re-centres the content, not the camera.** The clicked node becomes the
  focus and the ring is rebuilt around it. Do not bring back a persistent force layout that
  pans; that was tried and was not what the project owner wanted.
- **Hovering must never change layout.** Pointing at something may change colours, outlines and
  line opacity, never a size, a position, or anything it is not connected to. The sentence strip
  has a fixed height because its text follows the pointer: when it could wrap, the stage resized
  and the whole graph was laid out again under the pointer. Do not dim everything else either; it
  flashes the stage as the pointer crosses it.
- **Colour means Magic colour.** Tags, lines and panels take the frame colour most of their cards
  share (`colors.ts`; the values are in `graph-lab.css` under `[data-frame]`). Kinds are told
  apart by icon, not by colour. A new kind needs an entry in `kinds.ts`.
- **The home page never loads a dataset.** Its search uses `public/data/names.json`, fetched on
  first use. Both search boxes match names with `core/search.ts`; change it there.
- **Every page sits in `LabPage`**, which brings the top bar, fonts, colours and the Fan Content
  notice. The home page shows data (`modules/home/data.json`), not a row of bordered boxes; the
  project owner does not want the generic look.
- **The stylesheet sets the size of nodes; the stage measures them.** `StageView.prepare()` puts
  them in the page, reads their size and hands it to `layout.ts`. No sizes in TypeScript.
- **No Wizards logos, mana symbols or card fonts.** Colours are plain circles with a letter, the
  lettering is Alegreya Sans and Newsreader, and card pictures are shown whole, never cropped.
- **Tag links are stored once and expanded on load.** `tagger.json` lists a card only under
  its most specific tag; `Graph` passes it up the tag tree. Do not read `edges` directly.
- **`graph-lab.css` styles plain elements**, all nested under `.graph-lab`. Keep new rules
  inside that block or they leak into the Tailwind pages.
- **Do not add request volume to the EDHREC pipeline.** It reads undocumented JSON, one
  request at a time, at most four per second, cached for a week. Never fetch EDHREC from
  the browser or at build time.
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
