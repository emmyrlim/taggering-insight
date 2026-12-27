import type { Graph } from './graph'

/** Neighbours two nodes have in common (both adjacency lists are sorted, so this is a merge). */
export function sharedNeighbors(g: Graph, a: number, b: number): number[] {
  const na = g.neighbors(a)
  const nb = g.neighbors(b)
  const out: number[] = []
  let i = 0
  let j = 0
  while (i < na.length && j < nb.length) {
    if (na[i] === nb[j]) {
      out.push(na[i])
      i++
      j++
    } else if (na[i] < nb[j]) i++
    else j++
  }
  return out
}

/** |N(a) ∩ N(b)| / |N(a) ∪ N(b)| */
export function jaccard(g: Graph, a: number, b: number): number {
  const shared = sharedNeighbors(g, a, b).length
  const union = g.degree(a) + g.degree(b) - shared
  return union === 0 ? 0 : shared / union
}

export interface SimilarHit {
  node: number
  /** Cosine similarity of the two neighbour sets, with each neighbour weighted by its rarity. 0..1 */
  score: number
  /** How many neighbours the two nodes share. */
  shared: number
}

/**
 * "Which nodes look most like this one?" by rarity-weighted neighbour overlap.
 *
 * Sharing a tag that sits on 4 cards says a lot; sharing one that sits on 6,000
 * says almost nothing. Each neighbour t is weighted by idf(t) = log2(n / degree(t)).
 */
export class Similarity {
  private idf: Float32Array
  private norm: Float32Array
  private score: Float64Array
  private shared: Uint32Array

  constructor(readonly g: Graph) {
    const n = g.n
    this.idf = new Float32Array(n)
    for (let v = 0; v < n; v++)
      this.idf[v] = Math.log2(n / Math.max(1, g.degree(v)))
    this.norm = new Float32Array(n)
    for (let v = 0; v < n; v++) {
      let sum = 0
      for (const u of g.neighbors(v)) sum += this.idf[u] ** 2
      this.norm[v] = Math.sqrt(sum)
    }
    this.score = new Float64Array(n)
    this.shared = new Uint32Array(n)
  }

  /** How rare a node is as a shared neighbour, in bits. */
  rarity(v: number): number {
    return this.idf[v]
  }

  /** Similarity of one specific pair. */
  between(a: number, b: number): number {
    const denom = this.norm[a] * this.norm[b]
    if (denom === 0) return 0
    let dot = 0
    for (const t of sharedNeighbors(this.g, a, b)) dot += this.idf[t] ** 2
    return dot / denom
  }

  /** The k nodes two hops away that are most similar to `a`. */
  similar(a: number, k = 10): SimilarHit[] {
    const { g, idf, norm, score, shared } = this
    const touched: number[] = []
    const na = g.neighbors(a)
    for (const t of na) {
      const w = idf[t] ** 2
      const nt = g.neighbors(t)
      for (const b of nt) {
        if (b === a) continue
        if (shared[b] === 0) touched.push(b)
        shared[b]++
        score[b] += w
      }
    }
    const hits: SimilarHit[] = []
    for (const b of touched) {
      const denom = norm[a] * norm[b]
      hits.push({
        node: b,
        score: denom === 0 ? 0 : score[b] / denom,
        shared: shared[b],
      })
      score[b] = 0
      shared[b] = 0
    }
    hits.sort(
      (x, y) => y.score - x.score || y.shared - x.shared || x.node - y.node,
    )
    return hits.slice(0, k)
  }
}
