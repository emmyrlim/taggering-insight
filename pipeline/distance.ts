/**
 * Distance between two nodes from the command line.
 *
 *   pnpm distance tagger "Sol Ring" "Blood Artist"
 *   pnpm distance tagger "otag:mana rock" "otag:sacrifice outlet" --metric specific
 *   pnpm distance edhrec "Sol Ring" "Doubling Season" --hub 200
 *
 * Names match labels exactly (case-insensitive). Prefix with `card:`, `otag:`,
 * `atag:`, `tag:` or `commander:` when a name exists in more than one kind.
 * As in the app, routes do not pass through art tags unless you add `--art true`.
 */
import { readFileSync } from 'node:fs'
import { Graph } from '../src/modules/graph-lab/core/graph'
import { PathFinder } from '../src/modules/graph-lab/core/paths'
import type { Metric } from '../src/modules/graph-lab/core/paths'
import {
  Similarity,
  jaccard,
  sharedNeighbors,
} from '../src/modules/graph-lab/core/similarity'
import type { GraphFile } from '../src/modules/graph-lab/core/types'
import { parseArgs } from './lib/http'

const { flags, rest } = parseArgs(process.argv.slice(2))
const [dataset, nameA, nameB] = rest
if (!dataset || !nameA || !nameB) {
  console.error(
    'usage: pnpm distance <dataset> <node A> <node B> [--metric hops|specific] [--hub N] [--k N] [--art true]',
  )
  process.exit(1)
}

const path = new URL(`../public/data/${dataset}.json`, import.meta.url).pathname
let t = performance.now()
const g = new Graph(JSON.parse(readFileSync(path, 'utf8')) as GraphFile)
const loadMs = performance.now() - t

function resolve(name: string): number {
  const kindId = g.kinds.find((k) =>
    name.toLowerCase().startsWith(`${k.id}:`),
  )?.id
  const label = kindId ? name.slice(kindId.length + 1) : name
  const v = g.byLabel(label, kindId)
  if (v === undefined) {
    console.error(
      `no node labelled "${label}"${kindId ? ` of kind ${kindId}` : ''} in ${dataset}`,
    )
    process.exit(1)
  }
  return v
}

const a = resolve(nameA)
const b = resolve(nameB)
const metric: Metric = flags.metric === 'specific' ? 'specific' : 'hops'
const maxDegree = flags.hub ? Number(flags.hub) : undefined
const allowKinds = g.kinds.map((k) => k.id !== 'atag' || flags.art === 'true')
const counts = (kind: number) => allowKinds[kind]
const finder = new PathFinder(g)
t = performance.now()
const result = finder.find(a, b, {
  metric,
  maxDegree,
  allowKinds,
  k: Number(flags.k ?? 5),
})
const findMs = performance.now() - t

const show = (v: number) =>
  `${g.label[v]} [${g.kindOf(v).id}, ${g.degree(v)} links]`
console.log(
  `${g.meta.title}: ${g.n} nodes, ${g.m} links (loaded in ${loadMs.toFixed(0)} ms)`,
)
console.log(`A: ${show(a)}`)
console.log(`B: ${show(b)}`)
if (result.paths.length === 0) {
  console.log('not connected under these settings')
} else {
  console.log(
    `\n${result.hops} hops, ${result.shortestCount} shortest route(s); search took ${findMs.toFixed(0)} ms`,
  )
  if (g.kind[a] === g.kind[b]) {
    const shared = sharedNeighbors(g, a, b, counts).length
    const similarity = new Similarity(g, counts).between(a, b)
    console.log(
      `${shared} shared links, overlap ${(jaccard(g, a, b, counts) * 100).toFixed(1)}%, similarity ${similarity.toFixed(3)}`,
    )
  }
  console.log(
    `\nbest routes by ${metric === 'hops' ? 'fewest hops, then specificity' : 'specificity'}:`,
  )
  for (const p of result.paths) {
    console.log(
      `  ${p.hops} hops, ${p.bits.toFixed(1)} bits: ${p.nodes.map((v) => g.label[v]).join(' -> ')}`,
    )
  }
}
