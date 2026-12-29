import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  GraphFile,
  GraphMeta,
  KindSpec,
} from '../../src/modules/graph-lab/core/types'

export interface NodeAttrs {
  pop?: number
  rank?: number | null
  identity?: number
  alt?: string | null
  info?: string | null
  img?: string | null
  url?: string | null
}

/** Accumulates nodes and edges, then writes the columnar graph file the app loads. */
export class GraphBuilder {
  private index = new Map<string, number>()
  private kind: number[] = []
  private label: string[] = []
  private key: string[] = []
  private pop: (number | undefined)[] = []
  private rank: (number | null)[] = []
  private identity: (number | null)[] = []
  private alt: (string | null)[] = []
  private info: (string | null)[] = []
  private img: (string | null)[] = []
  private url: (string | null)[] = []
  private src: number[] = []
  private dst: number[] = []
  private w: number[] = []
  private seen = new Set<string>()
  private weighted = false
  private coverOf = new Map<number, number>()
  private child: number[] = []
  private parent: number[] = []

  constructor(
    private meta: Omit<GraphMeta, 'builtAt'>,
    private kinds: KindSpec[],
  ) {}

  has(kindId: string, key: string): boolean {
    return this.index.has(`${kindId}:${key}`)
  }

  /** Add a node, or return the existing one with the same kind and key (filling in missing attributes). */
  node(
    kindId: string,
    key: string,
    label: string,
    attrs: NodeAttrs = {},
  ): number {
    const id = `${kindId}:${key}`
    const existing = this.index.get(id)
    if (existing !== undefined) {
      if (attrs.pop !== undefined && this.pop[existing] === undefined)
        this.pop[existing] = attrs.pop
      if (attrs.info && !this.info[existing]) this.info[existing] = attrs.info
      if (attrs.img && !this.img[existing]) this.img[existing] = attrs.img
      if (attrs.url && !this.url[existing]) this.url[existing] = attrs.url
      return existing
    }
    const kind = this.kinds.findIndex((k) => k.id === kindId)
    if (kind < 0) throw new Error(`unknown kind ${kindId}`)
    const v = this.label.length
    this.index.set(id, v)
    this.kind.push(kind)
    this.label.push(label)
    this.key.push(key)
    this.pop.push(attrs.pop)
    this.rank.push(attrs.rank ?? null)
    this.identity.push(attrs.identity ?? null)
    this.alt.push(attrs.alt ?? null)
    this.info.push(attrs.info ?? null)
    this.img.push(attrs.img ?? null)
    this.url.push(attrs.url ?? null)
    return v
  }

  /** Add an undirected edge once; repeats and self-loops are ignored. */
  edge(a: number, b: number, w?: number): void {
    if (a === b) return
    const id = a < b ? `${a}-${b}` : `${b}-${a}`
    if (this.seen.has(id)) return
    this.seen.add(id)
    this.src.push(a)
    this.dst.push(b)
    this.w.push(w ?? 1)
    if (w !== undefined) this.weighted = true
  }

  /** Put one tag under another. Links are inherited upwards when the graph is loaded. */
  under(child: number, parent: number): void {
    this.child.push(child)
    this.parent.push(parent)
  }

  /** Choose the card whose picture stands for a node. */
  cover(v: number, card: number): void {
    this.coverOf.set(v, card)
  }

  /** Nominate the node the app opens on. */
  startAt(kindId: string, key: string): void {
    this.meta = { ...this.meta, start: `${kindId}:${key}` }
  }

  get nodeCount(): number {
    return this.label.length
  }

  get edgeCount(): number {
    return this.src.length
  }

  toFile(): GraphFile {
    const degree = new Array<number>(this.label.length).fill(0)
    for (let i = 0; i < this.src.length; i++) {
      degree[this.src[i]]++
      degree[this.dst[i]]++
    }
    const rank = trimmed(this.rank)
    const identity = trimmed(this.identity)
    const any = (col: (string | null)[]) => col.some((x) => x !== null)
    return {
      meta: { ...this.meta, builtAt: new Date().toISOString() },
      kinds: this.kinds,
      nodes: {
        kind: this.kind,
        label: this.label,
        key: this.key,
        pop: this.pop.map((p, v) => p ?? degree[v]),
        ...(rank.length > 0 ? { rank } : {}),
        ...(identity.length > 0 ? { identity } : {}),
        ...(any(this.alt) ? { alt: this.alt } : {}),
        ...(any(this.info) ? { info: this.info } : {}),
        ...(any(this.img) ? { img: this.img } : {}),
        ...(any(this.url) ? { url: this.url } : {}),
        ...(this.coverOf.size > 0
          ? { cover: this.label.map((_, v) => this.coverOf.get(v) ?? -1) }
          : {}),
      },
      edges: this.weighted
        ? {
            src: this.src,
            dst: this.dst,
            w: this.w.map((x) => Math.round(x * 1e4) / 1e4),
          }
        : { src: [], dst: [], lists: this.lists() },
      ...(this.child.length > 0
        ? { tree: { child: this.child, parent: this.parent } }
        : {}),
    }
  }

  /** Links grouped by their second end, neighbours as gaps: a quarter of the size of src/dst. */
  private lists(): number[][] {
    const byEnd = new Map<number, number[]>()
    for (let i = 0; i < this.src.length; i++) {
      const list = byEnd.get(this.dst[i])
      if (list) list.push(this.src[i])
      else byEnd.set(this.dst[i], [this.src[i]])
    }
    return [...byEnd].map(([end, list]) => {
      list.sort((x, y) => x - y)
      return [end, ...list.map((v, i) => (i === 0 ? v : v - list[i - 1]))]
    })
  }

  write(path: string): GraphFile {
    const file = this.toFile()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(file))
    return file
  }
}

/** A column without the nulls after its last value. */
export function trimmed(column: (number | null)[]): (number | null)[] {
  const last = column.reduce<number>((at, x, i) => (x === null ? at : i), -1)
  return column.slice(0, last + 1)
}
