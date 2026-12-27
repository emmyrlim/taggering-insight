import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  GraphFile,
  GraphMeta,
  KindSpec,
} from '../../src/modules/graph-lab/core/types'

export interface NodeAttrs {
  pop?: number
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
  private alt: (string | null)[] = []
  private info: (string | null)[] = []
  private img: (string | null)[] = []
  private url: (string | null)[] = []
  private src: number[] = []
  private dst: number[] = []
  private w: number[] = []
  private seen = new Set<string>()
  private weighted = false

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
    const any = (col: (string | null)[]) => col.some((x) => x !== null)
    return {
      meta: { ...this.meta, builtAt: new Date().toISOString() },
      kinds: this.kinds,
      nodes: {
        kind: this.kind,
        label: this.label,
        key: this.key,
        pop: this.pop.map((p, v) => p ?? degree[v]),
        ...(any(this.alt) ? { alt: this.alt } : {}),
        ...(any(this.info) ? { info: this.info } : {}),
        ...(any(this.img) ? { img: this.img } : {}),
        ...(any(this.url) ? { url: this.url } : {}),
      },
      edges: {
        src: this.src,
        dst: this.dst,
        ...(this.weighted
          ? { w: this.w.map((x) => Math.round(x * 1e4) / 1e4) }
          : {}),
      },
    }
  }

  write(path: string): GraphFile {
    const file = this.toFile()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(file))
    return file
  }
}
