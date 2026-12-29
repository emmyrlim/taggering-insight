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
| `/explorer/tagger` | cards, oracle tags, art tags | the tag is applied to the card, or the tag is a narrower version of the other |
| `/explorer/edhrec` | cards, themes, commanders | the card is a signature card of that commander or theme; the commander is built around that theme |
| `/explorer/sample` | cards, tags | hand-written toy data, also used by the tests |

### The graph explorer

One node sits in the middle with everything connected to it around it, grouped by how it is
connected. Click any of those and it becomes the new middle.

- **A tag** is surrounded by its cards, the broader and narrower tags it belongs with, the tags
  that often turn up on the same cards, and what the art of those cards shows. **A card** is
  surrounded by what it does, what its art shows, and similar cards.
- **Beyond the ring**, faintly, are a few of the places each node leads to. A hint with several
  lines is where several of them meet. Hints can be clicked too.
- **Point at** a node to light up its own connections. The sentence above the graph says what it has
  to do with the middle, and a card is shown at a readable size.
- **Headings** with an arrow show the next page of that group; **All links** lists all of them.
- **Back** returns to the previous node; the trail above the graph shows the way.
- **Distance**: pick any two nodes as A and B to get the hop count, how many shortest routes there
  are, and the best routes drawn side by side.

**Colour is information.** A tag wears the frame colour most of its cards share: `dragon` is red,
`elf` is green, `mana rock` is the grey of artifacts. Two colours that lead together split the
edge, and a tag with no clear lead is gold (`colors.ts`). An icon tells an oracle tag from an art
tag, and cards are always shown as the card itself. Lines have the colour of what they lead to and
get thicker the more the two have in common.

The number on a node says how it relates to the middle; its heading says what is being counted.
"Often alongside" and "Similar" are worked out rather than read from the data: tags that share far
more cards than chance would explain (`core/association.ts`), and cards that do the same things
(`core/similarity.ts`).

The address keeps the current node or A/B pair (`/explorer/edhrec?a=…&b=…`), so a view can be
bookmarked or shared.

### What "distance" means here

Hop count alone is a blunt tool on this data: tags like `triggered-ability` sit on 17,000 cards,
so almost any two cards are two or four hops apart. The explorer offers a few ways to sharpen it.

- **Fewest hops** counts links. Among equally short routes, the most specific comes first.
- **Most specific** scores a route in bits: passing through a node with *d* links costs
  log2(*d*). A route through a tag on 3 cards costs 1.6 bits; through a tag on 5,000 cards, 12.3
  bits. The total is the surprisal of a random walk taking that route, so low means "this
  connection is not a coincidence". The best route may take more hops than the shortest one.
- **Via** picks the kinds of node a route may pass through. Art tags start switched off: two
  pictures that both contain a window say little about two cards.
- **Pass through: at most N links** forbids hubs as stepping stones (they can still be endpoints),
  which turns hop count back into something informative.

For two nodes of the same kind it also reports, over the kinds allowed by **via**, shared links, Jaccard overlap, and a similarity
score (cosine over shared links, weighted so that rare links count for more).

The same numbers are available from the command line:

```bash
pnpm distance tagger "Storm Crow" "Black Lotus" --metric specific
```

```bash
pnpm distance tagger "otag:mana rock" "otag:sacrifice outlet"
```

## Data pipelines

`pnpm data` rebuilds every dataset; `pnpm data:tagger` and `pnpm data:edhrec` do one.
`pnpm data:home` then prepares the home page: it picks the tags that belong to each colour the
most and writes `names.json`, every name its search box knows, so that nobody has to load a
dataset (3 MB) to search (0.4 MB, fetched when someone goes to the box);
`pnpm data` includes it. The
results in `public/data/` are committed, and the site is exactly as fresh as they are:
nothing is fetched at build time. The one exception is the price of the card in the middle, which
the browser looks up on Scryfall. Every dataset is one JSON file in the format described in
`src/modules/graph-lab/core/types.ts`. To add one, write a pipeline that fills a
`GraphBuilder` and add an entry to `src/modules/graph-lab/datasets.ts`.

Both pipelines cache every response under `data/` and pace their requests, so re-running them does
not hit the sites again for a week. Behind an HTTP proxy, prefix the command with
`NODE_USE_ENV_PROXY=1` (Node 22.21+) so Node's `fetch` honours `HTTPS_PROXY`.

### Scryfall Tagger (`pnpm data:tagger`)

Three of Scryfall's official [bulk files](https://scryfall.com/docs/api/bulk-data): **Oracle
Cards** (names, type lines, pictures), **Oracle Tags** and **Art Tags** (every tag, what it is
applied to, and its parent tags).

- A tagging is listed once, on the most specific tag: Sol Ring is under `mana rock`, not under the
  broader `mana producer` and `ramp`. The file keeps it that way, which saves a lot of space, and
  the app passes links up the tree when it loads.
- Art tags belong to an illustration, not to a card. Only the illustration of the printing on
  screen counts, so the picture you see always contains what its tags say.
- A dozen art tags about bodies are left out, because the app would put them next to cards unasked.
  They are listed in `LEFT_OUT` in `pipeline/scryfall-tagger.ts`; empty it to get them back.

Result at the time of writing: 36,605 cards, 4,611 oracle tags, 10,857 art tags.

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
- EDHREC's pages leave out what colour a card is. `pipeline/colors.ts` adds it from Scryfall's bulk
  file as a last step, without any request to EDHREC.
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
| `pnpm test` | Unit tests for the graph core and the explorer's scenes |
| `pnpm data` | Refetch the datasets (about four minutes) |
| `pnpm distance <dataset> <A> <B>` | Distance between two nodes |

## Layout

```
src/
  routes/                     file-based routes (__root.tsx is the document shell)
  modules/tagging/            card tagging feature
    useCardTags.ts            react-query hook against the Scryfall API
    TagList.tsx               a random card, leading to its tags in the explorer
    data.json                 sample tagged cards
  modules/home/               the home page and its search; data.json is written by pipeline/home.ts
  modules/graph-lab/          graph experiments
    core/                     graph, shortest routes, similarity, association; no DOM, shared with pipeline/ and test/
    connections.ts            the groups around a node: linked, broader, narrower, often alongside
    scene.ts                  what to show of them, and the faint next steps
    kinds.ts                  icon and headings of each kind of node
    colors.ts                 which colour a card or tag is drawn in
    facts.ts                  the numbers and sentences: what connects a node to the middle
    ui/                       layout, the animated stage (HTML nodes, SVG links), search box, DOM helper
    explorer.ts               the graph explorer: sentence, side sheet, state, page address
    LabPage.tsx               top bar, lettering and small print of every page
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
