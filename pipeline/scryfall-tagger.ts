/**
 * Builds public/data/tagger.json: the card <-> oracle-tag graph from Scryfall Tagger.
 *
 *   pnpm data:tagger [-- --min-cards 2]
 *
 * Two downloads, both cached under data/:
 *   1. Scryfall's "Oracle Cards" bulk export (card names, type lines, images).
 *   2. https://api.scryfall.com/private/tags/oracle, a single JSON document
 *      listing every oracle tag with the oracle ids it applies to. It is the
 *      export behind the `otag:` search keyword. It is not part of the
 *      documented API, so it may change or disappear without notice.
 *
 * Things worth knowing about the tag export:
 *   - Taggings are inherited: a card tagged `mana-rock` is also listed under its
 *     parent `ramp`. The parent/child links themselves are not in the export.
 *   - Aliases appear as separate tags with identical card lists (`ramp`,
 *     `mana-ramp`, `acceleration`). Tags with identical card lists are merged
 *     into one node here; the other names stay searchable.
 */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { GraphBuilder } from './lib/builder'
import { downloadFile, fetchJson, parseArgs, stats } from './lib/http'

interface BulkEntry {
  type: string
  download_uri?: string
  jsonl_download_uri?: string
}

interface ScryfallCard {
  id: string
  oracle_id?: string
  name: string
  type_line?: string
  mana_cost?: string
  scryfall_uri?: string
  edhrec_rank?: number
  image_uris?: { normal?: string }
  card_faces?: {
    oracle_id?: string
    type_line?: string
    image_uris?: { normal?: string }
  }[]
}

interface TaggerTag {
  id: string
  label: string
  type: string
  description: string | null
  oracle_ids: string[]
}

const { flags } = parseArgs(process.argv.slice(2))
const minCards = Number(flags['min-cards'] ?? 1)

async function loadCards(): Promise<Map<string, ScryfallCard>> {
  const index = await fetchJson<{ data: BulkEntry[] }>(
    'https://api.scryfall.com/bulk-data',
    { maxAgeMs: 12 * 60 * 60 * 1000 },
  )
  const entry = index!.data.find((e) => e.type === 'oracle_cards')
  if (!entry)
    throw new Error('Scryfall bulk-data index has no oracle_cards entry')
  const cards = new Map<string, ScryfallCard>()
  const keep = (card: ScryfallCard) => {
    const oracleId = card.oracle_id ?? card.card_faces?.[0]?.oracle_id
    if (oracleId) cards.set(oracleId, card)
  }
  if (entry.jsonl_download_uri) {
    const path = await downloadFile(
      entry.jsonl_download_uri,
      'oracle-cards.jsonl.gz',
    )
    const lines = createInterface({
      input: createReadStream(path).pipe(createGunzip()),
      crlfDelay: Infinity,
    })
    for await (const line of lines)
      if (line.trim()) keep(JSON.parse(line) as ScryfallCard)
  } else if (entry.download_uri) {
    const path = await downloadFile(entry.download_uri, 'oracle-cards.json')
    const { readFileSync } = await import('node:fs')
    for (const card of JSON.parse(readFileSync(path, 'utf8')) as ScryfallCard[])
      keep(card)
  } else {
    throw new Error('oracle_cards bulk entry has no download link')
  }
  return cards
}

/**
 * Merge tags whose card lists are identical (aliases). The export does not say
 * which name is the canonical one, but only the canonical tag carries a
 * description, so that name wins; failing that, the shortest.
 */
function mergeAliases(tags: TaggerTag[]): {
  label: string
  aliases: string[]
  description: string | null
  oracleIds: string[]
}[] {
  const groups = new Map<string, TaggerTag[]>()
  for (const tag of tags) {
    const signature = [...tag.oracle_ids].sort().join(',')
    const group = groups.get(signature)
    if (group) group.push(tag)
    else groups.set(signature, [tag])
  }
  return [...groups.values()].map((group) => {
    const labels = [...group]
      .sort(
        (x, y) =>
          Number(Boolean(y.description)) - Number(Boolean(x.description)) ||
          x.label.length - y.label.length ||
          x.label.localeCompare(y.label),
      )
      .map((t) => t.label)
    return {
      label: labels[0],
      aliases: labels.slice(1),
      description: group.find((t) => t.description)?.description ?? null,
      oracleIds: group[0].oracle_ids,
    }
  })
}

/** Tag descriptions are Markdown; flatten links and whitespace for a one-line display. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const cards = await loadCards()
console.log(`cards in bulk export: ${cards.size}`)

const raw = await fetchJson<{ data: TaggerTag[] }>(
  'https://api.scryfall.com/private/tags/oracle',
)
const tags = mergeAliases(raw!.data)
console.log(
  `tags: ${raw!.data.length} in export, ${tags.length} after merging identical card lists`,
)

const b = new GraphBuilder(
  {
    id: 'tagger',
    title: 'Scryfall Tagger (oracle tags)',
    source:
      'Card data and oracle tags from Scryfall and its community Tagger project (scryfall.com, tagger.scryfall.com).',
    notes:
      'Taggings include inherited ones (a mana-rock card is also listed under ramp). Tags with identical card lists are merged.',
  },
  [
    { id: 'card', label: 'Card', plural: 'Cards' },
    { id: 'tag', label: 'Tag', plural: 'Tags' },
  ],
)

let unknownCards = 0
let droppedTags = 0
const missing = new Set<string>()
for (const tag of tags) {
  const known = tag.oracleIds.filter((id) => cards.has(id))
  for (const id of tag.oracleIds) if (!cards.has(id)) missing.add(id)
  if (known.length < minCards) {
    droppedTags++
    continue
  }
  const info = [
    tag.aliases.length > 0 ? `Also: ${tag.aliases.join(', ')}.` : '',
    tag.description ? plain(tag.description) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const tagNode = b.node('tag', tag.label, tag.label, {
    alt: tag.aliases.length > 0 ? tag.aliases.join(' ') : null,
    info: info || null,
    url: `https://tagger.scryfall.com/tags/card/${tag.label}`,
  })
  for (const id of known) {
    const card = cards.get(id)!
    const image =
      card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal
    const cardNode = b.node('card', id, card.name, {
      pop: card.edhrec_rank ? 1e6 / card.edhrec_rank : 0,
      info: card.type_line ?? card.card_faces?.[0]?.type_line ?? null,
      img: image ? image.split('?')[0] : null,
      url: card.scryfall_uri ? card.scryfall_uri.split('?')[0] : null,
    })
    b.edge(cardNode, tagNode)
  }
}
unknownCards = missing.size

const out = new URL('../public/data/tagger.json', import.meta.url).pathname
b.write(out)
console.log(`wrote ${out}: ${b.nodeCount} nodes, ${b.edgeCount} edges`)
console.log(
  `skipped ${unknownCards} tagged oracle ids missing from the bulk export, ${droppedTags} tags under --min-cards ${minCards}`,
)
console.log(`requests: ${stats.network} network, ${stats.cached} from cache`)
