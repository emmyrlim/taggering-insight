/**
 * Writes what the home page needs from the datasets, so that it does not have
 * to load them: the tags and themes that belong to each colour the most, and
 * the names its search looks through. Reads public/data, fetches nothing.
 *
 *   pnpm data:home
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { Colors } from '../src/modules/graph-lab/colors'
import { Connections } from '../src/modules/graph-lab/connections'
import { Graph } from '../src/modules/graph-lab/core/graph'
import type { GraphFile } from '../src/modules/graph-lab/core/types'
import { slugify } from '../src/modules/graph-lab/core/slug'
import type { ByColor, HomeData } from '../src/modules/home/data'
import type { NameGroup } from '../src/modules/home/names'

const PER_COLOR = 5
/** Tags that name a colour, or that sort cards for reasons of their own. */
const SAYS_NOTHING =
  /\b(white|blue|black|red|green) (effect|magic)\b|^(synergy|hate|cycle)-|with set|\((origin|continent)\)|^front-card$|^type addition|^unique plane|^inverted|^no one$|^color pie$|^dominaria /

function load(name: string) {
  const path = new URL(`../public/data/${name}.json`, import.meta.url)
  const g = new Graph(JSON.parse(readFileSync(path, 'utf8')) as GraphFile)
  const connections = new Connections(g)
  return { g, connections, colors: new Colors(connections) }
}

function pick(
  { g, connections, colors }: ReturnType<typeof load>,
  kindId: string,
  minCards: number,
): ByColor {
  const found: ByColor = { W: [], U: [], B: [], R: [], G: [], C: [] }
  for (const color of Object.keys(found) as (keyof ByColor)[]) {
    const rows: { v: number; share: number; score: number }[] = []
    for (let v = 0; v < g.n; v++) {
      if (g.kindOf(v).id !== kindId || SAYS_NOTHING.test(g.label[v])) continue
      if (colors.frame(v) !== (color === 'C' ? 'A' : color)) continue
      const cards = connections.cards(v)
      if (cards < minCards) continue
      const share = colors.split(v)![color] / cards
      // How much it belongs to the colour comes first, how common it is second.
      const known = g.hasTree ? cards : g.pop[v]
      rows.push({ v, share, score: share ** 2 * known ** 0.3 })
    }
    rows.sort((a, b) => b.score - a.score)
    const taken = new Set<number>()
    const words = new Set<string>()
    for (const { v, share } of rows) {
      if (found[color].length === PER_COLOR) break
      // One tag of a family is enough: not `burn` and `burn player` too.
      const [word] = g.label[v].toLowerCase().split(/[\s-]/)
      if (taken.has(v) || words.has(word)) continue
      words.add(word)
      for (const u of g.lineage(v, 'up')) taken.add(u)
      for (const u of g.lineage(v, 'down')) taken.add(u)
      found[color].push([g.key[v], g.label[v], Math.round(share * 100)])
    }
  }
  return found
}

const tagger = load('tagger')
const edhrec = load('edhrec')
const count = ({ g }: ReturnType<typeof load>, kindId: string) =>
  g.kindCounts[g.kinds.findIndex((k) => k.id === kindId)]

const solRing = tagger.g.byKey('card', 'sol-ring')!

const home: HomeData = {
  counts: {
    cards: count(tagger, 'card'),
    oracleTags: count(tagger, 'otag'),
    artTags: count(tagger, 'atag'),
    themes: count(edhrec, 'tag'),
    commanders: count(edhrec, 'commander'),
  },
  card: {
    name: tagger.g.label[solRing],
    image: tagger.g.img![solRing]!,
  },
  does: pick(tagger, 'otag', 150),
  shows: pick(tagger, 'atag', 100),
  builds: pick(edhrec, 'tag', 40),
}
const out = new URL('../src/modules/home/data.json', import.meta.url)
writeFileSync(out, JSON.stringify(home, null, 1) + '\n')
for (const row of [home.does, home.shows, home.builds])
  for (const [color, tags] of Object.entries(row))
    console.log(color, tags.map((t) => `${t[1]} ${t[2]}%`).join(' | '))

/** Tokens, emblems and the title cards of starter packs: in the data, but not cards to look up. */
const NO_CARD = /^(Token|Emblem|Card)\b/

/** Names of one kind, the best known first. */
function names(
  { g, connections, colors }: ReturnType<typeof load>,
  kindId: string,
  about: Pick<NameGroup, 'label' | 'unit'>,
): NameGroup {
  // Some names are used twice; the better known one is the one to find.
  const byName = new Map<string, number>()
  Array.from(g.kind.keys())
    .filter(
      (v) =>
        g.kindOf(v).id === kindId &&
        !(kindId === 'card' && NO_CARD.test(g.info?.[v] ?? '')),
    )
    .sort((a, b) => g.pop[b] - g.pop[a])
    .forEach((v) => {
      if (!byName.has(g.label[v])) byName.set(g.label[v], v)
    })
  const nodes = [...byName.values()]
  const some = (value: (v: number) => string | null | undefined) =>
    Object.fromEntries(
      nodes.flatMap((v, i) => (value(v) ? [[i, value(v)!]] : [])),
    )
  return {
    dataset: g.meta.id,
    kind: kindId,
    ...about,
    names: nodes.map((v) => g.label[v]),
    frames: nodes.map((v) => colors.frame(v)).join(' '),
    counts: about.unit
      ? nodes.map((v) =>
          about.unit === 'cards' ? connections.cards(v) : g.pop[v],
        )
      : undefined,
    keys: some((v) => (slugify(g.label[v]) === g.key[v] ? null : g.key[v])),
    alts: some((v) => g.alt?.[v]),
  }
}

const groups = [
  names(tagger, 'card', { label: 'Card' }),
  names(tagger, 'otag', { label: 'Oracle tag', unit: 'cards' }),
  names(tagger, 'atag', { label: 'Art tag', unit: 'cards' }),
  names(edhrec, 'commander', { label: 'Commander', unit: 'decks' }),
  names(edhrec, 'tag', { label: 'Theme', unit: 'decks' }),
]
const list = new URL('../public/data/names.json', import.meta.url)
writeFileSync(list, JSON.stringify(groups))
console.log(
  groups.map((group) => `${group.names.length} ${group.kind}`).join(', '),
)
