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

## The graph lab

Graph experiments on card data from [Scryfall Tagger](https://tagger.scryfall.com) and
[EDHREC](https://edhrec.com). Each dataset is one undirected graph, and the same tools work
on all of them:

| Address | Nodes | A link means |
| --- | --- | --- |
| `/explorer/tagger` | cards, oracle tags | the tag is applied to the card |
| `/explorer/edhrec` | cards, themes, commanders | the card is a signature card of that commander or theme; the commander is built around that theme |
| `/explorer/sample` | cards, tags | hand-written toy data, also used by the tests |

### The neighbourhood explorer

It shows a slice of the graph and lets you grow it.

- **Find** a card, tag, theme or commander; it appears with its links (a card's tags, a tag's cards).
- **Click** a node to select it; the view glides over to put it in the middle, so you move through
  the graph by clicking where you want to go. Panning or zooming by hand takes the camera back, and
  Fit shows everything again.
- **Double-click** any node to pull in more of its neighbours. Every real link between two nodes
  on screen is drawn, so cards that share several tags visibly cluster.
- **Distance**: pick any two nodes (two cards, two tags, or one of each) as A and B. You get the
  hop count, how many shortest routes there are, and the best routes listed and drawn.
- **Selected** panel: a node's links, the most similar nodes of the same kind, and its "reach"
  (how much of the graph sits 1, 2, 3… hops away).

The address keeps the current selection and A/B pair (`/explorer/edhrec?a=…&b=…`), so a view can
be bookmarked or shared.

### What "distance" means here

Hop count alone is a blunt tool on this data: tags like `triggered-ability` sit on 17,000 cards,
so almost any two cards are two or four hops apart. The explorer offers three ways to sharpen it.

- **Fewest hops** counts links. Among equally short routes, the most specific comes first.
- **Most specific** scores a route in bits: passing through a node with *d* links costs
  log2(*d*). A route through a tag on 3 cards costs 1.6 bits; through a tag on 5,000 cards, 12.3
  bits. The total is the surprisal of a random walk taking that route, so low means "this
  connection is not a coincidence". The best route may take more hops than the shortest one.
- **Pass through: at most N links** forbids hubs as stepping stones (they can still be endpoints),
  which turns hop count back into something informative.

For two nodes of the same kind it also reports shared links, Jaccard overlap, and a similarity
score (cosine over shared links, weighted so that rare links count for more).

The same numbers are available from the command line:

```bash
pnpm distance tagger "Storm Crow" "Black Lotus" --metric specific
```

```bash
pnpm distance tagger tag:mana-rock tag:sacrifice-outlet
```

## Data pipelines

`pnpm data` rebuilds every dataset; `pnpm data:tagger` and `pnpm data:edhrec` do one. The
results in `public/data/` are committed, and the site is exactly as fresh as they are:
nothing is fetched at build time. Every dataset is one JSON file in the format described in
`src/modules/graph-lab/core/types.ts`. To add one, write a pipeline that fills a
`GraphBuilder` and add an entry to `src/modules/graph-lab/datasets.ts`.

Both pipelines cache every response under `data/` and pace their requests, so re-running them does
not hit the sites again for a week. Behind an HTTP proxy, prefix the command with
`NODE_USE_ENV_PROXY=1` (Node 22.21+) so Node's `fetch` honours `HTTPS_PROXY`.

### Scryfall Tagger (`pnpm data:tagger`)

Three requests in total:

1. Scryfall's bulk-data index, then the **Oracle Cards** bulk file (names, type lines, images).
2. `https://api.scryfall.com/private/tags/oracle`: one JSON document listing every oracle tag with
   the cards it applies to. This is the export behind the `otag:` search keyword. It is **not part
   of Scryfall's documented API** and may change or disappear.

Notes on that export:

- Taggings are inherited. A `mana-rock` card is also listed under the parent tag `ramp`. The
  parent/child relationships themselves are not included.
- Aliases show up as separate tags with identical card lists (`ramp`, `mana-ramp`,
  `acceleration`). Tags with identical card lists are merged into one node; the other names stay
  searchable. The export does not mark which name is canonical, so the one carrying a description
  wins, then the shortest.

Result at the time of writing: 36,604 cards, 4,531 tags, 443,596 links.

### EDHREC (`pnpm data:edhrec`)

EDHREC has no documented API. The pipeline reads the JSON files that EDHREC's own pages load from
`json.edhrec.com`, one request at a time, four per second at most.

- Every theme with at least `--min-theme-decks` decks (default 100; about 370 themes) and the
  pages of the top N commanders (`--commanders`, default 300). About 700 requests, three minutes.
- A card is linked to a commander or theme only when its **synergy** there is at least
  `--min-synergy` (default 0.05). That drops format staples such as Sol Ring from most pages and
  keeps the signature cards. Use `--min-synergy -1` to keep every listed card.
- A commander is linked to a theme when at least `--min-tag-share` (default 1%) of its decks carry
  that theme, or when it is one of the theme's top commanders with 10 or more decks. Commanders
  outside the top N still appear, linked only to their themes.
- Link strength is the synergy score, or for commander–theme links the commander's share of the
  theme's decks. The explorer uses it to decide which neighbours to show first.

Result at the time of writing: 16,452 cards, 369 themes, 1,803 commanders, 129,137 links.

Please keep the request rate low and the cache intact; this is someone else's server.

## Deploying

Import the repository in Vercel; there are no settings to change. Nitro detects Vercel and
writes the output it expects.

## Data and attribution

Card data and tags come from [Scryfall](https://scryfall.com) and its community Tagger
project; deck statistics come from [EDHREC](https://edhrec.com). The snapshots in
`public/data/` are derived from those sources (EDHREC's via pages it has not documented for
reuse) and are not covered by this repository's licence. Keep the attribution with them.

taggering-insight is unofficial Fan Content permitted under the Fan Content Policy. Not
approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the
Coast. ©Wizards of the Coast LLC.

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
| `pnpm test` | Unit tests for the graph core |
| `pnpm data` | Refetch the datasets (about four minutes) |
| `pnpm distance <dataset> <A> <B>` | Distance between two nodes |

## Layout

```
src/
  routes/                     file-based routes (__root.tsx is the document shell)
  modules/tagging/            card tagging feature
    useCardTags.ts            react-query hook against the Scryfall API
    TagList.tsx               renders the tags
    data.json                 sample tagged cards
  modules/graph-lab/          graph experiments
    core/                     graph, shortest routes, similarity; no DOM, shared with pipeline/ and test/
    ui/                       canvas force-directed view, search box, DOM helper
    explorer.ts               the neighbourhood explorer
    GraphExplorer.tsx         React wrapper: loads a dataset and mounts the explorer
    datasets.ts               the list of datasets
  integrations/tanstack-query/ QueryClient + devtools wiring
  router.tsx                  router construction + SSR query integration
pipeline/                     scripts that build the datasets, and the distance CLI
public/data/                  dataset snapshots (committed)
data/                         download cache of the pipelines (not committed)
```

`src/routeTree.gen.ts` is generated — don't edit it by hand.

Path alias: `#/*` maps to `./src/*` (`@/*` also works).
