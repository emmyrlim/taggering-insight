/**
 * Builds public/data/tagger.json: cards, oracle tags (what a card does) and art
 * tags (what its picture shows) from Scryfall Tagger.
 *
 *   pnpm data:tagger [-- --min-cards 2]
 *
 * Three of Scryfall's official bulk exports, cached under data/:
 *   - oracle_cards: one printing per card, with its name, type line and picture.
 *   - oracle_tags:  every oracle tag, the cards it is on, and its parent tags.
 *   - art_tags:     every art tag, the illustrations it is on, and its parents.
 *
 * Things worth knowing:
 *   - A tagging is listed once, on the most specific tag: Sol Ring is under
 *     `mana rock`, not under its parents `mana producer` and `ramp`. The file
 *     keeps it that way and the app passes links up the tree on load.
 *   - Art tags belong to an illustration, not to a card. Only the illustration
 *     of the printing shown in the app counts here, so that the picture on
 *     screen always contains what its art tags say.
 */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { GraphBuilder } from './lib/builder'
import { downloadFile, fetchJson, parseArgs, stats } from './lib/http'

interface BulkEntry {
  type: string
  jsonl_download_uri?: string
}

interface CardFace {
  oracle_id?: string
  type_line?: string
  illustration_id?: string
  image_uris?: { normal?: string }
}

interface ScryfallCard extends CardFace {
  name: string
  set: string
  collector_number: string
  edhrec_rank?: number
  card_faces?: CardFace[]
}

type Weight = 'weak' | 'median' | 'strong' | 'very_strong'
const WEIGHTS: Weight[] = ['weak', 'median', 'strong', 'very_strong']

interface TaggerTag {
  id: string
  label: string
  slug: string
  uri: string
  description: string | null
  parent_ids: string[]
  child_ids: string[]
  aliases: string[]
  taggings: { oracle_id?: string; illustration_id?: string; weight: Weight }[]
}

/**
 * Art tags about bodies that the app would otherwise put next to a card unasked.
 * An editorial choice for a public page, not a data problem: empty it to get them back.
 */
const LEFT_OUT = new Set([
  'bare-buttock',
  'bear-buttock',
  'bondage',
  'boob-plate',
  'cleavage',
  'cleavage-window',
  'nipple',
  'nipple-piercing',
  'no-nipple',
  'nude',
  'phallic',
  'sexually-suggestive',
])

const { flags } = parseArgs(process.argv.slice(2))
const minCards = Number(flags['min-cards'] ?? 1)

async function readBulk<T>(
  index: BulkEntry[],
  type: string,
  name: string,
): Promise<T[]> {
  const uri = index.find((e) => e.type === type)?.jsonl_download_uri
  if (!uri) throw new Error(`Scryfall has no JSONL bulk export "${type}"`)
  const path = await downloadFile(uri, name)
  const rows: T[] = []
  const lines = createInterface({
    input: createReadStream(path).pipe(createGunzip()),
    crlfDelay: Infinity,
  })
  for await (const line of lines)
    if (line.trim()) rows.push(JSON.parse(line) as T)
  return rows
}

/** Tag descriptions are Markdown; flatten links and whitespace for a one-line display. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const index = (await fetchJson<{ data: BulkEntry[] }>(
  'https://api.scryfall.com/bulk-data',
  { maxAgeMs: 12 * 60 * 60 * 1000 },
))!.data
const [printings, oracleTags, artTags] = await Promise.all([
  readBulk<ScryfallCard>(index, 'oracle_cards', 'oracle-cards.jsonl.gz'),
  readBulk<TaggerTag>(index, 'oracle_tags', 'oracle-tags.jsonl.gz'),
  readBulk<TaggerTag>(index, 'art_tags', 'art-tags.jsonl.gz'),
])
console.log(
  `in the exports: ${printings.length} cards, ${oracleTags.length} oracle tags, ${artTags.length} art tags`,
)

const b = new GraphBuilder(
  {
    id: 'tagger',
    title: 'Scryfall Tagger',
    source:
      'Cards, oracle tags and art tags from Scryfall and its community Tagger project (scryfall.com, tagger.scryfall.com).',
    notes:
      'Art tags are those of the printing shown. Tags count the cards of every tag below them.',
  },
  [
    { id: 'card', label: 'Card', plural: 'Cards' },
    { id: 'otag', label: 'Oracle tag', plural: 'Oracle tags' },
    { id: 'atag', label: 'Art tag', plural: 'Art tags' },
  ],
)

// Cards: anything with an oracle tag. That leaves out tokens, art cards and the like.
const tagged = new Set(
  oracleTags.flatMap((t) => t.taggings.map((x) => x.oracle_id)),
)
const byOracleId = new Map<string, number>()
const byIllustration = new Map<string, number>()
const rank = (card: ScryfallCard) => card.edhrec_rank ?? Infinity
printings.sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name))
for (const card of printings) {
  const front = card.card_faces?.[0]
  const oracleId = card.oracle_id ?? front?.oracle_id
  if (!oracleId || !tagged.has(oracleId) || byOracleId.has(oracleId)) continue
  let key = slugify(card.name)
  if (!key || b.has('card', key)) key = `${key}-${oracleId.slice(0, 8)}`
  const image = card.image_uris?.normal ?? front?.image_uris?.normal
  const v = b.node('card', key, card.name, {
    pop: card.edhrec_rank ? Math.round(1e6 / card.edhrec_rank) : 0,
    rank: card.edhrec_rank,
    info: card.type_line ?? front?.type_line ?? null,
    img: image ? image.split('?')[0] : null,
    url: `https://scryfall.com/card/${card.set}/${card.collector_number}`,
  })
  byOracleId.set(oracleId, v)
  const art = card.illustration_id ?? front?.illustration_id
  if (art) byIllustration.set(art, v)
}

function addTags(
  kind: 'otag' | 'atag',
  tags: TaggerTag[],
  cardOf: (tagging: TaggerTag['taggings'][number]) => number | undefined,
): void {
  const byId = new Map(tags.map((t) => [t.id, t]))
  const direct = new Map<string, Map<number, number>>()
  for (const tag of tags) {
    const cards = new Map<number, number>()
    for (const tagging of tag.taggings) {
      const card = cardOf(tagging)
      if (card !== undefined) cards.set(card, WEIGHTS.indexOf(tagging.weight))
    }
    direct.set(tag.id, cards)
  }
  const all = new Map<string, Set<number>>()
  const collect = (id: string): Set<number> => {
    const done = all.get(id)
    if (done) return done
    const cards = new Set(direct.get(id)?.keys())
    all.set(id, cards)
    for (const child of byId.get(id)?.child_ids ?? [])
      for (const card of collect(child)) cards.add(card)
    return cards
  }

  const nodes = new Map<string, number>()
  for (const tag of tags) {
    const cards = collect(tag.id)
    if (cards.size < minCards) continue
    const v = b.node(kind, tag.slug, tag.label, {
      pop: cards.size,
      alt: tag.aliases.length > 0 ? tag.aliases.join(', ') : null,
      info: tag.description ? plain(tag.description) : null,
      url: tag.uri,
    })
    nodes.set(tag.id, v)
    // The card that shows the tag best: strongest tagging, then the best-known card.
    const own = direct.get(tag.id)!
    const candidates = own.size > 0 ? [...own.keys()] : [...cards]
    b.cover(
      v,
      candidates.reduce((best, card) => {
        const gain = (own.get(card) ?? 0) - (own.get(best) ?? 0)
        return gain > 0 || (gain === 0 && card < best) ? card : best
      }),
    )
    for (const card of own.keys()) b.edge(card, v)
  }
  for (const tag of tags) {
    const child = nodes.get(tag.id)
    if (child === undefined) continue
    for (const id of tag.parent_ids) {
      const parent = nodes.get(id)
      if (parent !== undefined) b.under(child, parent)
    }
  }
  console.log(`${kind}: ${nodes.size} tags with at least ${minCards} card(s)`)
}

addTags('otag', oracleTags, (x) => byOracleId.get(x.oracle_id ?? ''))
addTags(
  'atag',
  artTags.filter((t) => !LEFT_OUT.has(t.slug)),
  (x) => byIllustration.get(x.illustration_id ?? ''),
)
b.startAt('otag', 'mana-producer')

const out = new URL('../public/data/tagger.json', import.meta.url).pathname
b.write(out)
console.log(`wrote ${out}: ${b.nodeCount} nodes, ${b.edgeCount} edges`)
console.log(`requests: ${stats.network} network, ${stats.cached} from cache`)
