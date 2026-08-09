# taggering-insight

tag visualizer for magic the gathering cards

LLM-powered card app that derives "tags" from a card. It reads a custom (or existing)
card plus a library of all other cards, then recommends cards that are similar to or
synergize with it.

## Stack

- [TanStack Start](https://tanstack.com/start) (Vite, SSR, server functions)
- [TanStack Router](https://tanstack.com/router) — file-based routes in `src/routes`
- [TanStack Query](https://tanstack.com/query) — wired into the router context via
  `src/integrations/tanstack-query/root-provider.tsx`
- Tailwind CSS v4
- TypeScript, ESLint + Prettier

> Originally scaffolded with `create-next-app`; migrated to TanStack Start in Aug 2026.

## Getting started

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000>.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Dev server on port 3000 |
| `pnpm build` | Production build |
| `pnpm preview` | Preview the production build |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier write + `eslint --fix` |
| `pnpm generate-routes` | Regenerate `src/routeTree.gen.ts` |

## Layout

```
src/
  routes/                     file-based routes (__root.tsx is the document shell)
  modules/tagging/            card tagging feature
    useCardTags.ts            react-query hook against the Scryfall API
    TagList.tsx               renders the tags
    data.json                 sample tagged cards
  integrations/tanstack-query/ QueryClient + devtools wiring
  router.tsx                  router construction + SSR query integration
```

`src/routeTree.gen.ts` is generated — don't edit it by hand.

Path alias: `#/*` maps to `./src/*` (`@/*` also works).
