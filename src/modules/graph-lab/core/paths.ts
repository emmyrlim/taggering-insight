import type { Graph } from './graph'
import { MinHeap } from './heap'

/**
 * Two ways to measure how far apart two nodes are:
 *
 * - `hops`: fewest edges. Ties are broken towards the more specific route.
 * - `specific`: fewest "bits". Passing through a node with d links costs
 *   log2(d) bits, so a route through a tag on 3 cards (1.6 bits) is far shorter
 *   than a route through a tag on 5,000 cards (12.3 bits). The total is the
 *   surprisal of a random walk following that route, which makes it a rough
 *   measure of how coincidental the connection is.
 */
export type Metric = 'hops' | 'specific'

export interface PathOptions {
  metric?: Metric
  /** Nodes with more links than this cannot be passed through (endpoints are always allowed). */
  maxDegree?: number
  /** Per kind index: may nodes of that kind be passed through? Default: all. */
  allowKinds?: readonly boolean[]
  /** How many routes to return, best first. Default 8. */
  k?: number
  /** Safety valve on the route enumeration. */
  maxExpansions?: number
}

export interface FoundPath {
  nodes: number[]
  hops: number
  bits: number
}

export interface PathResult {
  source: number
  target: number
  metric: Metric
  /** Best routes under the chosen metric, best first. Empty when the nodes are not connected. */
  paths: FoundPath[]
  /** Fewest edges between the two nodes, or -1 when not connected. */
  hops: number
  /** How many distinct routes have that fewest-edges length. */
  shortestCount: number
}

const HOP = 1e6
const EPS = 1e-6

interface Partial {
  node: number
  hops: number
  bits: number
  prev: Partial | null
}

export class PathFinder {
  /** log2(degree): the cost in bits of passing through each node. */
  readonly bits: Float32Array
  private fieldCache = new Map<string, Float64Array>()
  private travCache = new Map<string, Uint8Array>()

  constructor(readonly g: Graph) {
    this.bits = new Float32Array(g.n)
    for (let v = 0; v < g.n; v++)
      this.bits[v] = Math.log2(Math.max(1, g.degree(v)))
  }

  find(source: number, target: number, opts: PathOptions = {}): PathResult {
    const metric = opts.metric ?? 'hops'
    const k = opts.k ?? 8
    const result: PathResult = {
      source,
      target,
      metric,
      paths: [],
      hops: -1,
      shortestCount: 0,
    }
    if (source === target) {
      result.paths.push({ nodes: [source], hops: 0, bits: 0 })
      result.hops = 0
      result.shortestCount = 1
      return result
    }
    const trav = this.traversable(opts)
    const h = this.field(target, metric, trav, travKey(opts))
    if (!Number.isFinite(h[source])) return result

    const count = this.countShortest(source, target, trav)
    result.hops = count.hops
    result.shortestCount = count.count

    // Best-first enumeration. h is the exact cost-to-target, so complete routes
    // come off the heap in order of increasing cost.
    const { g, bits } = this
    const cost = (p: Partial) =>
      metric === 'hops' ? p.hops * HOP + p.bits : p.bits + p.hops * EPS
    const heap = new MinHeap<Partial>()
    heap.push(h[source], { node: source, hops: 0, bits: 0, prev: null })
    let expansions = 0
    const maxExpansions = opts.maxExpansions ?? 20000
    while (
      heap.size > 0 &&
      result.paths.length < k &&
      expansions < maxExpansions
    ) {
      const p = heap.pop()!
      if (p.node === target) {
        const nodes: number[] = []
        for (let q: Partial | null = p; q; q = q.prev) nodes.push(q.node)
        nodes.reverse()
        result.paths.push({ nodes, hops: p.hops, bits: p.bits })
        continue
      }
      expansions++
      const nb = g.neighbors(p.node)
      for (const y of nb) {
        if (y !== target && !trav[y]) continue
        if (!Number.isFinite(h[y])) continue
        let seen = false
        for (let q: Partial | null = p; q; q = q.prev) {
          if (q.node === y) {
            seen = true
            break
          }
        }
        if (seen) continue
        const next: Partial = {
          node: y,
          hops: p.hops + 1,
          bits: p.bits + (y === target ? 0 : bits[y]),
          prev: p,
        }
        heap.push(cost(next) + h[y], next)
      }
    }
    return result
  }

  /**
   * Hop distance from `source` to every node (-1 where unreachable), honouring
   * the same pass-through restrictions as `find`.
   */
  hopDistances(source: number, opts: PathOptions = {}): Int32Array {
    const { g } = this
    const trav = this.traversable(opts)
    const dist = new Int32Array(g.n).fill(-1)
    const queue = new Uint32Array(g.n)
    let head = 0
    let tail = 0
    dist[source] = 0
    queue[tail++] = source
    while (head < tail) {
      const x = queue[head++]
      if (x !== source && !trav[x]) continue
      const nb = g.neighbors(x)
      for (const y of nb) {
        if (dist[y] !== -1) continue
        dist[y] = dist[x] + 1
        queue[tail++] = y
      }
    }
    return dist
  }

  private traversable(opts: PathOptions): Uint8Array {
    const key = travKey(opts)
    let trav = this.travCache.get(key)
    if (trav) return trav
    const { g } = this
    const maxDegree = opts.maxDegree ?? Infinity
    trav = new Uint8Array(g.n)
    for (let v = 0; v < g.n; v++) {
      const kindOk = opts.allowKinds
        ? opts.allowKinds[g.kind[v]] !== false
        : true
      trav[v] = kindOk && g.degree(v) <= maxDegree ? 1 : 0
    }
    if (this.travCache.size > 16) this.travCache.clear()
    this.travCache.set(key, trav)
    return trav
  }

  /** Exact cost from every node to `target` (Dijkstra run backwards from the target). */
  private field(
    target: number,
    metric: Metric,
    trav: Uint8Array,
    key: string,
  ): Float64Array {
    const cacheKey = `${target}|${metric}|${key}`
    const cached = this.fieldCache.get(cacheKey)
    if (cached) return cached
    const { g, bits } = this
    const step = metric === 'hops' ? HOP : EPS
    const h = new Float64Array(g.n).fill(Infinity)
    const heap = new MinHeap<number>()
    h[target] = 0
    heap.push(0, target)
    while (heap.size > 0) {
      const d = heap.peekKey()
      const y = heap.pop()!
      if (d > h[y]) continue
      // Routes may end at y without passing through it, so y keeps its value
      // even when it cannot be passed through; it just is not extended.
      if (y !== target && !trav[y]) continue
      const through = d + step + (y === target ? 0 : bits[y])
      const nb = g.neighbors(y)
      for (const x of nb) {
        if (through < h[x]) {
          h[x] = through
          heap.push(through, x)
        }
      }
    }
    if (this.fieldCache.size >= 6)
      this.fieldCache.delete(this.fieldCache.keys().next().value!)
    this.fieldCache.set(cacheKey, h)
    return h
  }

  /** Fewest hops and the number of routes of that length (breadth-first, Brandes-style counting). */
  private countShortest(
    source: number,
    target: number,
    trav: Uint8Array,
  ): { hops: number; count: number } {
    const { g } = this
    const dist = new Int32Array(g.n).fill(-1)
    const sigma = new Float64Array(g.n)
    const queue = new Uint32Array(g.n)
    let head = 0
    let tail = 0
    dist[source] = 0
    sigma[source] = 1
    queue[tail++] = source
    while (head < tail) {
      const x = queue[head++]
      if (dist[target] !== -1 && dist[x] >= dist[target]) break
      if (x !== source && !trav[x]) continue
      const nb = g.neighbors(x)
      for (const y of nb) {
        if (dist[y] === -1) {
          dist[y] = dist[x] + 1
          queue[tail++] = y
        }
        if (dist[y] === dist[x] + 1) sigma[y] += sigma[x]
      }
    }
    return { hops: dist[target], count: sigma[target] }
  }
}

function travKey(opts: PathOptions): string {
  const kinds = opts.allowKinds
    ? opts.allowKinds.map((b) => (b === false ? 0 : 1)).join('')
    : '*'
  return `${opts.maxDegree ?? 'inf'}|${kinds}`
}
