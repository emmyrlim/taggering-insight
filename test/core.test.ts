import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Graph } from '../src/modules/graph-lab/core/graph'
import { PathFinder } from '../src/modules/graph-lab/core/paths'
import {
  Similarity,
  jaccard,
  sharedNeighbors,
} from '../src/modules/graph-lab/core/similarity'
import { slugify } from '../src/modules/graph-lab/core/slug'
import type { GraphFile } from '../src/modules/graph-lab/core/types'

const KINDS = [
  { id: 'card', label: 'Card', plural: 'Cards' },
  { id: 'tag', label: 'Tag', plural: 'Tags' },
]

/** Cards are lower-case letters, tags are upper-case. Edges as "aX" pairs. */
function bipartite(pairs: string[]): Graph {
  const names = [...new Set(pairs.join(''))].sort()
  const idx = new Map(names.map((name, i) => [name, i]))
  const file: GraphFile = {
    meta: { id: 't', title: 't', source: 't', builtAt: '' },
    kinds: KINDS,
    nodes: {
      kind: names.map((x) => (x === x.toUpperCase() ? 1 : 0)),
      label: names,
      key: names,
    },
    edges: {
      src: pairs.map((p) => idx.get(p[0])!),
      dst: pairs.map((p) => idx.get(p[1])!),
    },
  }
  return new Graph(file)
}

const names = (g: Graph, nodes: number[]) =>
  nodes.map((v) => g.label[v]).join('')
const id = (g: Graph, label: string) => g.byLabel(label)!

describe('Graph', () => {
  it('builds sorted, de-duplicated adjacency and ignores self-loops', () => {
    const g = bipartite(['aX', 'aX', 'Xa', 'bX', 'aY', 'aa'])
    expect(g.n).toBe(4)
    expect(g.m).toBe(3)
    expect(names(g, [...g.neighbors(id(g, 'a'))])).toBe('XY')
    expect(names(g, [...g.neighbors(id(g, 'X'))])).toBe('ab')
    expect(g.hasEdge(id(g, 'a'), id(g, 'Y'))).toBe(true)
    expect(g.hasEdge(id(g, 'b'), id(g, 'Y'))).toBe(false)
    expect(g.kindCounts).toEqual([2, 2])
  })

  it('keeps weights aligned with targets', () => {
    const file: GraphFile = {
      meta: { id: 't', title: 't', source: 't', builtAt: '' },
      kinds: KINDS,
      nodes: { kind: [0, 1, 1], label: ['a', 'X', 'Y'], key: ['a', 'X', 'Y'] },
      edges: { src: [0, 0], dst: [2, 1], w: [0.25, 0.75] },
    }
    const g = new Graph(file)
    expect([...g.neighbors(0)]).toEqual([1, 2])
    expect([...g.weights!.subarray(g.offsets[0], g.offsets[1])]).toEqual([
      0.75, 0.25,
    ])
  })
})

describe('PathFinder', () => {
  // a and b share the big tag H (also on c, d, e, f) and are also linked the
  // long way round through two small tags: a - S - m - T - b.
  const g = bipartite([
    'aH',
    'bH',
    'cH',
    'dH',
    'eH',
    'fH',
    'aS',
    'mS',
    'mT',
    'bT',
  ])
  const finder = new PathFinder(g)
  const a = id(g, 'a')
  const b = id(g, 'b')

  it('finds the fewest-hops route', () => {
    const r = finder.find(a, b)
    expect(r.hops).toBe(2)
    expect(r.shortestCount).toBe(1)
    expect(names(g, r.paths[0].nodes)).toBe('aHb')
    expect(r.paths[0].bits).toBeCloseTo(Math.log2(6))
    // further routes follow in order of length
    expect(names(g, r.paths[1].nodes)).toBe('aSmTb')
  })

  it('prefers the specific route under the "specific" metric', () => {
    const r = finder.find(a, b, { metric: 'specific' })
    // S, m and T each have 2 links: 3 bits. H has 6 links: 2.58 bits. H still wins.
    expect(names(g, r.paths[0].nodes)).toBe('aHb')
    // ...but make H big enough and the long specific route wins.
    const big = bipartite([
      'aH',
      'bH',
      ...'cdefghijklnop'.split('').map((x) => `${x}H`),
      'aS',
      'mS',
      'mT',
      'bT',
    ])
    const r2 = new PathFinder(big).find(id(big, 'a'), id(big, 'b'), {
      metric: 'specific',
    })
    expect(names(big, r2.paths[0].nodes)).toBe('aSmTb')
    expect(r2.paths[0].bits).toBeCloseTo(3)
    expect(r2.hops).toBe(2)
  })

  it('routes around hubs when maxDegree excludes them', () => {
    const r = finder.find(a, b, { maxDegree: 3 })
    expect(r.hops).toBe(4)
    expect(names(g, r.paths[0].nodes)).toBe('aSmTb')
    expect(r.paths).toHaveLength(1)
  })

  it('still allows a hub as an endpoint', () => {
    const r = finder.find(id(g, 'H'), id(g, 'T'), { maxDegree: 3 })
    expect(names(g, r.paths[0].nodes)).toBe('HbT')
  })

  it('respects allowKinds', () => {
    // tags may not be passed through, so no card can reach any other card
    expect(finder.find(a, b, { allowKinds: [true, false] }).paths).toHaveLength(
      0,
    )
  })

  it('counts every shortest route and lists them most specific first', () => {
    const g2 = bipartite(['aX', 'bX', 'aY', 'bY', 'cY', 'aZ', 'bZ', 'cZ', 'dZ'])
    const r = new PathFinder(g2).find(id(g2, 'a'), id(g2, 'b'))
    expect(r.shortestCount).toBe(3)
    // the three 2-hop routes come first, smallest tag first, then longer detours
    expect(r.paths.map((p) => names(g2, p.nodes))).toEqual([
      'aXb',
      'aYb',
      'aZb',
      'aYcZb',
      'aZcYb',
    ])
  })

  it('handles identical and disconnected endpoints', () => {
    const g3 = bipartite(['aX', 'bY'])
    const f = new PathFinder(g3)
    expect(f.find(0, 0).hops).toBe(0)
    const r = f.find(id(g3, 'a'), id(g3, 'b'))
    expect(r.hops).toBe(-1)
    expect(r.paths).toEqual([])
  })

  it('never returns a route that revisits a node', () => {
    const r = finder.find(a, b, { k: 50 })
    for (const p of r.paths) expect(new Set(p.nodes).size).toBe(p.nodes.length)
    const costs = r.paths.map((p) => p.hops * 1e6 + p.bits)
    expect(costs).toEqual([...costs].sort((x, y) => x - y))
  })

  it('hopDistances matches find', () => {
    const dist = finder.hopDistances(a)
    expect(dist[b]).toBe(2)
    expect(dist[id(g, 'm')]).toBe(2)
    expect(finder.hopDistances(a, { maxDegree: 3 })[b]).toBe(4)
  })
})

describe('similarity', () => {
  const g = bipartite([
    'aX',
    'bX',
    'aY',
    'bY',
    'cY',
    'aZ',
    'cZ',
    'dZ',
    'eZ',
    'fZ',
  ])
  it('computes shared neighbours and Jaccard overlap', () => {
    expect(names(g, sharedNeighbors(g, id(g, 'a'), id(g, 'b')))).toBe('XY')
    expect(jaccard(g, id(g, 'a'), id(g, 'b'))).toBeCloseTo(2 / 3)
    expect(jaccard(g, id(g, 'b'), id(g, 'd'))).toBe(0)
  })

  it('ranks by rarity-weighted overlap', () => {
    const sim = new Similarity(g)
    const hits = sim.similar(id(g, 'a'), 3)
    // b shares the two rarest tags with a; c shares Y and the common Z
    expect(g.label[hits[0].node]).toBe('b')
    expect(hits[0].shared).toBe(2)
    expect(g.label[hits[1].node]).toBe('c')
    expect(hits[0].score).toBeGreaterThan(hits[1].score)
    expect(sim.between(id(g, 'a'), id(g, 'b'))).toBeCloseTo(hits[0].score)
    // scratch buffers are reset between calls
    expect(sim.similar(id(g, 'a'), 3)).toEqual(hits)
  })
})

describe('sample dataset', () => {
  const file = JSON.parse(
    readFileSync(
      new URL('../public/data/sample.json', import.meta.url),
      'utf8',
    ),
  ) as GraphFile
  const g = new Graph(file)
  const finder = new PathFinder(g)

  it('loads', () => {
    expect(g.kindCounts[0]).toBeGreaterThan(40)
    expect(g.byKey('card', 'sol ring')).toBeDefined()
  })

  it('links two mana rocks through their most specific shared tag', () => {
    const r = finder.find(g.byLabel('Sol Ring')!, g.byLabel('Mana Crypt')!)
    expect(r.hops).toBe(2)
    expect(r.shortestCount).toBe(3)
    expect(g.label[r.paths[0].nodes[1]]).toBe('fast mana')
  })

  it('measures tag-to-tag distance too', () => {
    const r = finder.find(
      g.byLabel('mana rock', 'tag')!,
      g.byLabel('aristocrat', 'tag')!,
    )
    expect(r.hops).toBeGreaterThanOrEqual(4)
    expect(r.hops % 2).toBe(0)
  })
})

describe('slugify', () => {
  it('gives a card the key it has in the Tagger dataset', () => {
    expect(slugify("Y’shtola, Night's Blessed")).toBe('yshtola-nights-blessed')
    expect(slugify('Lim-Dûl the Necromancer')).toBe('lim-dul-the-necromancer')
    expect(slugify('Fire // Ice')).toBe('fire-ice')
  })
})
