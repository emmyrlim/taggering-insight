import type { GraphFile, GraphMeta, KindSpec } from './types'

/**
 * Immutable undirected graph in CSR (compressed sparse row) form.
 *
 * The whole dataset lives here in typed arrays, so traversals over a million
 * edges take milliseconds. Views only ever render a small subgraph of it.
 */
export class Graph {
  readonly meta: GraphMeta
  readonly kinds: KindSpec[]
  readonly n: number
  /** Number of undirected edges after dropping self-loops and duplicates. */
  readonly m: number
  readonly kind: Uint8Array
  readonly label: string[]
  readonly key: string[]
  readonly alt: (string | null)[] | null
  readonly info: (string | null)[] | null
  readonly img: (string | null)[] | null
  readonly url: (string | null)[] | null
  readonly pop: Float32Array
  /** Neighbours of v are targets[offsets[v] .. offsets[v + 1]), sorted ascending. */
  readonly offsets: Uint32Array
  readonly targets: Uint32Array
  /** Edge strengths aligned with `targets`, when the dataset has them. */
  readonly weights: Float32Array | null
  readonly kindCounts: number[]
  private keyIndex: Map<string, number> | null = null

  constructor(file: GraphFile) {
    const { nodes, edges } = file
    const n = nodes.label.length
    if (nodes.kind.length !== n || nodes.key.length !== n) {
      throw new Error('graph file: node columns have different lengths')
    }
    if (edges.src.length !== edges.dst.length) {
      throw new Error('graph file: edge columns have different lengths')
    }
    this.meta = file.meta
    this.kinds = file.kinds
    this.n = n
    this.kind = Uint8Array.from(nodes.kind)
    this.label = nodes.label
    this.key = nodes.key
    this.alt = nodes.alt ?? null
    this.info = nodes.info ?? null
    this.img = nodes.img ?? null
    this.url = nodes.url ?? null
    this.kindCounts = file.kinds.map(() => 0)
    for (let i = 0; i < n; i++) this.kindCounts[this.kind[i]]++

    const { src, dst, w } = edges
    const e = src.length
    const deg = new Uint32Array(n + 1)
    for (let i = 0; i < e; i++) {
      const a = src[i]
      const b = dst[i]
      if (a === b) continue
      if (!(a >= 0 && a < n && b >= 0 && b < n))
        throw new Error(`graph file: edge ${i} out of range`)
      deg[a]++
      deg[b]++
    }
    const offsets = new Uint32Array(n + 1)
    for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + deg[i]
    const targets = new Uint32Array(offsets[n])
    const weights = w ? new Float32Array(offsets[n]) : null
    const cursor = offsets.slice(0, n)
    for (let i = 0; i < e; i++) {
      const a = src[i]
      const b = dst[i]
      if (a === b) continue
      if (weights) {
        weights[cursor[a]] = w![i]
        weights[cursor[b]] = w![i]
      }
      targets[cursor[a]++] = b
      targets[cursor[b]++] = a
    }

    // Sort each adjacency list and drop duplicate edges, compacting in place.
    let write = 0
    let start = 0
    for (let v = 0; v < n; v++) {
      const end = offsets[v + 1]
      if (weights) sortPaired(targets, weights, start, end)
      else targets.subarray(start, end).sort()
      const from = write
      for (let i = start; i < end; i++) {
        if (i > start && targets[i] === targets[i - 1]) continue
        targets[write] = targets[i]
        if (weights) weights[write] = weights[i]
        write++
      }
      offsets[v] = from
      start = end
    }
    offsets[n] = write
    this.offsets = offsets
    this.targets = targets.subarray(0, write)
    this.weights = weights ? weights.subarray(0, write) : null
    this.m = write / 2

    this.pop = new Float32Array(n)
    for (let v = 0; v < n; v++)
      this.pop[v] = nodes.pop ? nodes.pop[v] : this.degree(v)
  }

  degree(v: number): number {
    return this.offsets[v + 1] - this.offsets[v]
  }

  neighbors(v: number): Uint32Array {
    return this.targets.subarray(this.offsets[v], this.offsets[v + 1])
  }

  hasEdge(a: number, b: number): boolean {
    let lo = this.offsets[a]
    let hi = this.offsets[a + 1] - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const t = this.targets[mid]
      if (t === b) return true
      if (t < b) lo = mid + 1
      else hi = mid - 1
    }
    return false
  }

  kindOf(v: number): KindSpec {
    return this.kinds[this.kind[v]]
  }

  /** Look a node up by kind id and key. */
  byKey(kindId: string, key: string): number | undefined {
    if (!this.keyIndex) {
      this.keyIndex = new Map()
      for (let v = 0; v < this.n; v++)
        this.keyIndex.set(`${this.kinds[this.kind[v]].id}:${this.key[v]}`, v)
    }
    return this.keyIndex.get(`${kindId}:${key}`)
  }

  /** Case-insensitive exact match on the label (or, failing that, an alternative name), optionally within one kind. */
  byLabel(label: string, kindId?: string): number | undefined {
    const want = label.trim().toLowerCase()
    let viaAlt: number | undefined
    for (let v = 0; v < this.n; v++) {
      if (kindId && this.kinds[this.kind[v]].id !== kindId) continue
      if (this.label[v].toLowerCase() === want) return v
      const alt = this.alt?.[v]
      if (
        viaAlt === undefined &&
        alt &&
        alt
          .toLowerCase()
          .split(/[\s,]+/)
          .includes(want)
      )
        viaAlt = v
    }
    return viaAlt
  }
}

function sortPaired(
  targets: Uint32Array,
  weights: Float32Array,
  start: number,
  end: number,
): void {
  const len = end - start
  if (len < 2) return
  const order = new Uint32Array(len)
  for (let i = 0; i < len; i++) order[i] = i
  const t = targets.slice(start, end)
  const w = weights.slice(start, end)
  order.sort((a, b) => t[a] - t[b])
  for (let i = 0; i < len; i++) {
    targets[start + i] = t[order[i]]
    weights[start + i] = w[order[i]]
  }
}
