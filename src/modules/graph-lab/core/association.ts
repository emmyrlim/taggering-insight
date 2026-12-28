import type { Graph } from './graph'

export interface AssociatedHit {
  node: number
  /** Cards (or whatever sits in between) that both nodes are linked to. */
  shared: number
  score: number
}

/**
 * "What tends to turn up alongside this?": nodes of one kind that share more
 * neighbours with v than chance would explain.
 *
 * Score = shared x log2(shared / expected), where `expected` is the overlap two
 * unrelated nodes of the same sizes would have. The factor in front keeps a tag
 * with one lucky match below a tag with two hundred solid ones; the logarithm
 * keeps tags that are simply on everything (`triggered ability`) out.
 */
export class Association {
  private shared: Uint32Array
  /** Links of each node, by the kind at the other end. */
  private degreeByKind: Uint32Array[]

  constructor(readonly g: Graph) {
    this.shared = new Uint32Array(g.n)
    this.degreeByKind = g.kinds.map(() => new Uint32Array(g.n))
    for (let v = 0; v < g.n; v++)
      for (const u of g.neighbors(v)) this.degreeByKind[g.kind[u]][v]++
  }

  /** How many links v has to nodes of a kind. */
  count(v: number, kind: number): number {
    return this.degreeByKind[kind][v]
  }

  /** The k nodes of `kind` most associated with v through nodes of kind `via`. */
  find(v: number, kind: number, via: number, k: number): AssociatedHit[] {
    const { g, shared } = this
    const skip = new Set([
      v,
      ...g.lineage(v, 'up'),
      ...g.lineage(v, 'down'),
      ...g.neighbors(v),
    ])
    const touched: number[] = []
    for (const between of g.neighbors(v)) {
      if (g.kind[between] !== via) continue
      for (const u of g.neighbors(between)) {
        if (g.kind[u] !== kind) continue
        if (shared[u]++ === 0) touched.push(u)
      }
    }
    const links = this.degreeByKind[via]
    const total = g.kindCounts[via]
    const hits: AssociatedHit[] = []
    for (const u of touched) {
      const expected = (links[v] * links[u]) / total
      const score = shared[u] * Math.log2(shared[u] / expected)
      if (score > 0 && !skip.has(u))
        hits.push({ node: u, shared: shared[u], score })
      shared[u] = 0
    }
    hits.sort((x, y) => y.score - x.score || x.node - y.node)

    // `dragon` and `dragon (common)` say the same thing twice: keep the better of the two.
    const kept: AssociatedHit[] = []
    const covered = new Set<number>()
    for (const hit of hits) {
      if (kept.length >= k) break
      if (covered.has(hit.node)) continue
      kept.push(hit)
      for (const u of g.lineage(hit.node, 'up')) covered.add(u)
      for (const u of g.lineage(hit.node, 'down')) covered.add(u)
    }
    return kept
  }
}
