/**
 * Adds the colour identity of every card to a dataset that does not have it.
 * EDHREC's pages leave it out, so it comes from Scryfall's bulk export, matched
 * by name. Makes no requests to EDHREC and can be run on its own:
 *
 *   tsx pipeline/colors.ts edhrec
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { toIdentity } from '../src/modules/graph-lab/colors'
import type { GraphFile } from '../src/modules/graph-lab/core/types'
import { trimmed } from './lib/builder'
import { readBulk } from './lib/bulk'

const name = process.argv.at(2) ?? 'edhrec'
const path = new URL(`../public/data/${name}.json`, import.meta.url).pathname
const file = JSON.parse(readFileSync(path, 'utf8')) as GraphFile
const { nodes } = file

const byName = new Map<string, number>()
for (const card of await readBulk<{ name: string; color_identity: string[] }>(
  'oracle_cards',
)) {
  const identity = toIdentity(card.color_identity)
  // The full name wins; "Front // Back" is also known by its front alone.
  byName.set(card.name, identity)
  const [front] = card.name.split(' // ')
  if (!byName.has(front)) byName.set(front, identity)
}

const pictured = new Set(
  file.kinds.flatMap((k, i) =>
    k.id === 'card' || k.id === 'commander' ? [i] : [],
  ),
)
let missing = 0
nodes.identity = trimmed(
  nodes.label.map((label, v) => {
    if (!pictured.has(nodes.kind[v])) return null
    const identity = byName.get(label) ?? byName.get(label.split(' // ')[0])
    if (identity === undefined) missing++
    return identity ?? null
  }),
)
writeFileSync(path, JSON.stringify(file))
console.log(`${name}: colours added, ${missing} cards not found by name`)
