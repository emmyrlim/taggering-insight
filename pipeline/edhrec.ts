/**
 * Builds public/data/edhrec.json: commanders, cards and themes ("tags") from EDHREC.
 *
 *   pnpm data:edhrec [-- --commanders 300 --min-synergy 0.05 --min-tag-share 0.01 --min-theme-decks 100]
 *
 * EDHREC has no documented API. This reads the same JSON files its own pages
 * load from json.edhrec.com, one request at a time with a pause in between, and
 * caches every response under data/cache so re-runs do not hit the site again.
 *
 * What is crawled:
 *   - pages/tags.json                  every theme with its deck count
 *   - pages/tags/<slug>.json           a theme's top commanders and cards
 *   - pages/commanders/year*.json      commanders ranked by decks (top N kept)
 *   - pages/commanders/<slug>.json     a commander's cards and themes
 *
 * Links and their strength (`w`):
 *   - commander - card, tag - card: w = synergy, EDHREC's "how much more often
 *     is this card played here than in comparable decks" score (-1..1). Links
 *     under --min-synergy are dropped, which removes format staples such as
 *     Sol Ring from most pages and leaves the signature cards. Pass
 *     `--min-synergy -1` to keep every listed card.
 *   - commander - tag: w = the share of the theme's decks built with that
 *     commander. A commander's own minor themes (under --min-tag-share of its
 *     decks) are dropped, and so are theme-page commanders with under 10 decks.
 *   - Themes with fewer than --min-theme-decks decks are skipped entirely: their
 *     statistics are a handful of decks' worth of noise.
 *
 * Only the top --commanders commanders get their own page crawled. Commanders
 * that appear solely on a theme page are still added, linked to that theme.
 */
import { GraphBuilder } from './lib/builder'
import { fetchJson, parseArgs, stats } from './lib/http'
import type { FetchOptions } from './lib/http'

interface CardView {
  id?: string
  name: string
  sanitized?: string
  slug?: string
  url?: string
  synergy?: number
  lift?: number
  num_decks?: number
  potential_decks?: number
  rank?: number
}

interface CardList {
  header?: string
  tag?: string
  cardviews: CardView[]
  more?: string | null
}

interface Page {
  header?: string
  container?: { json_dict?: { cardlists?: CardList[] } }
  panels?: { taglinks?: { count: number; slug: string; value: string }[] }
}

interface MorePage {
  cardviews: CardView[]
  more?: string | null
}

const { flags } = parseArgs(process.argv.slice(2))
const commanderLimit = Number(flags.commanders ?? 300)
const minSynergy = Number(flags['min-synergy'] ?? 0.05)
const minTagShare = Number(flags['min-tag-share'] ?? 0.01)
const minThemeDecks = Number(flags['min-theme-decks'] ?? 100)
const MIN_COMMANDER_THEME_DECKS = 10

const BASE = 'https://json.edhrec.com/pages'
const HTTP: FetchOptions = { minIntervalMs: 250, allow404: true }
const page = <T = Page>(path: string) => fetchJson<T>(`${BASE}/${path}`, HTTP)
const lists = (p: Page | null): CardList[] =>
  p?.container?.json_dict?.cardlists ?? []
const image = (id?: string) =>
  id
    ? `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`
    : null
const fmt = new Intl.NumberFormat('en-US')

const b = new GraphBuilder(
  {
    id: 'edhrec',
    title: 'EDHREC',
    source:
      'Commander deck statistics from EDHREC (edhrec.com). Card images from Scryfall.',
    notes: `Top ${commanderLimit} commanders and themes with ${minThemeDecks}+ decks. Card links below synergy ${minSynergy} are left out.`,
    weightLabel: 'synergy, or share of the theme',
  },
  [
    { id: 'card', label: 'Card', plural: 'Cards' },
    { id: 'tag', label: 'Theme', plural: 'Themes' },
    { id: 'commander', label: 'Commander', plural: 'Commanders' },
  ],
)

const cardNode = (view: CardView): number | null => {
  const slug = view.url?.startsWith('/cards/')
    ? view.url.split('/')[2]
    : (view.sanitized ?? view.slug)
  if (!slug) return null
  return b.node('card', slug, view.name, {
    img: image(view.id),
    url: `https://edhrec.com/cards/${slug}`,
  })
}

const commanderNode = (
  view: CardView,
  decks?: number,
  rank?: number,
): number | null => {
  const slug = view.url?.split('/')[2]
  if (!slug) return null
  const info = decks
    ? `${rank ? `Rank #${rank} · ` : ''}${fmt.format(decks)} decks`
    : null
  return b.node('commander', slug, view.name, {
    pop: decks,
    info,
    img: image(view.id),
    url: `https://edhrec.com/commanders/${slug}`,
  })
}

/** Add card links from a page's card lists to `owner`, keeping those at or above the synergy floor. */
function linkCards(owner: number, cardlists: CardList[]): number {
  let added = 0
  for (const list of cardlists) {
    for (const view of list.cardviews) {
      if (!view.url?.startsWith('/cards/')) continue
      const synergy = view.synergy ?? 0
      if (synergy < minSynergy) continue
      const card = cardNode(view)
      if (card === null) continue
      b.edge(owner, card, synergy)
      added++
    }
  }
  return added
}

// ------------------------------------------------------------------ themes
const tagIndex = await page('tags.json')
const tagViews = lists(tagIndex)
  .flatMap((l) => l.cardviews)
  .filter((v) => v.url?.startsWith('/tags/'))
if (tagViews.length === 0)
  throw new Error(
    'EDHREC tag index came back empty; the page format may have changed',
  )
const tagDecks = new Map<string, number>()
const tagNodes = new Map<string, number>()
for (const view of tagViews) {
  const slug = view.url!.split('/')[2]
  if ((view.num_decks ?? 0) < minThemeDecks) continue
  tagDecks.set(slug, view.num_decks ?? 0)
  tagNodes.set(
    slug,
    b.node('tag', slug, view.name, {
      pop: view.num_decks,
      info: view.num_decks ? `${fmt.format(view.num_decks)} decks` : null,
      url: `https://edhrec.com/tags/${slug}`,
    }),
  )
}
console.log(
  `themes: ${tagNodes.size} of ${tagViews.length} have at least ${minThemeDecks} decks`,
)

// -------------------------------------------------------------- commanders
const ranked: CardView[] = []
let next: string | null | undefined = 'commanders/year.json'
while (next && ranked.length < commanderLimit) {
  if (ranked.length === 0) {
    const first: Page | null = await page(next)
    const list: CardList | undefined = lists(first).at(0)
    ranked.push(...(list?.cardviews ?? []))
    next = list?.more
  } else {
    const more: MorePage | null = await page<MorePage>(next)
    ranked.push(...(more?.cardviews ?? []))
    next = more?.more
  }
}
ranked.length = Math.min(ranked.length, commanderLimit)
if (ranked[0]?.url) b.startAt('commander', ranked[0].url.split('/')[2])
console.log(`commanders to crawl: ${ranked.length}`)

let done = 0
for (const view of ranked) {
  const commander = commanderNode(view, view.num_decks, view.rank)
  if (commander === null) continue
  const slug = view.url!.split('/')[2]
  const data = await page(`commanders/${slug}.json`)
  if (data) {
    linkCards(commander, lists(data))
    const total = view.num_decks ?? 0
    for (const link of data.panels?.taglinks ?? []) {
      const tag = tagNodes.get(link.slug)
      if (tag === undefined) continue
      if (total > 0 && link.count / total < minTagShare) continue
      if (link.count < MIN_COMMANDER_THEME_DECKS) continue
      b.edge(commander, tag, Math.min(1, link.count / tagDecks.get(link.slug)!))
    }
  }
  if (++done % 50 === 0) console.log(`  commanders ${done}/${ranked.length}`)
}

// ------------------------------------------------------- theme pages
done = 0
for (const [slug, tag] of [...tagNodes]) {
  const data = await page(`tags/${slug}.json`)
  if (data) {
    linkCards(tag, lists(data))
    for (const list of lists(data)) {
      for (const view of list.cardviews) {
        if (!view.url?.startsWith('/commanders/')) continue
        if ((view.num_decks ?? 0) < MIN_COMMANDER_THEME_DECKS) continue
        const commander = commanderNode(view)
        if (commander === null) continue
        const share =
          view.num_decks && view.potential_decks
            ? view.num_decks / view.potential_decks
            : 0
        b.edge(commander, tag, Math.min(1, share))
      }
    }
  }
  if (++done % 50 === 0) console.log(`  themes ${done}/${tagNodes.size}`)
}

const out = new URL('../public/data/edhrec.json', import.meta.url).pathname
b.write(out)
console.log(`wrote ${out}: ${b.nodeCount} nodes, ${b.edgeCount} edges`)
console.log(`requests: ${stats.network} network, ${stats.cached} from cache`)
