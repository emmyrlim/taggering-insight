import { Association } from './core/association'
import type { Graph } from './core/graph'
import { Similarity } from './core/similarity'
import { lookOf } from './kinds'

/** How a group of nodes relates to the focused node. */
export type Relation =
  /** Directly linked: a card and its tags, a commander and its cards. */
  | 'link'
  /** The tags this one is part of, and the tags that are part of it. */
  | 'above'
  | 'below'
  /** Not linked, but sharing far more neighbours than chance would explain. */
  | 'beside'

/** One family of things connected to a node, best first. */
export interface Group {
  id: string
  title: string
  kind: number
  relation: Relation
  /** Everything in the group. For `beside` this is only as far as it was worth ranking. */
  nodes: number[]
}

const BESIDE_LIMIT = 60

/** Answers "what is this node connected to, and what matters most?" for any dataset. */
export class Connections {
  private association: Association
  private similarity: Similarity
  private cache = new Map<number, Group[]>()
  /** Kinds whose nodes sit between others: what two tags have in common is cards. */
  readonly hub: number

  constructor(readonly g: Graph) {
    this.association = new Association(g)
    this.hub = Math.max(
      0,
      g.kinds.findIndex((k) => k.id === 'card'),
    )
    // Two cards are alike when they do the same things; a similar picture does not count.
    const art = g.kinds.findIndex((k) => k.id === 'atag')
    this.similarity = new Similarity(g, (kind) => kind !== art)
  }

  /** How many cards a tag, theme or commander is linked to. */
  cards(v: number): number {
    return this.association.count(v, this.hub)
  }

  /** Every group around v, in a fixed order, empty ones left out. */
  of(v: number): Group[] {
    const known = this.cache.get(v)
    if (known) return known
    const { g } = this
    const own = g.kind[v]
    const family = new Set([...g.parents(v), ...g.children(v)])
    const isCard = own === this.hub
    const groups: Group[] = []
    const add = (group: Group) => {
      if (group.nodes.length > 0) groups.push(group)
    }

    add({
      id: 'above',
      title: 'Part of',
      kind: own,
      relation: 'above',
      nodes: this.bySize(g.parents(v)),
    })
    g.kinds.forEach((k, kind) => {
      const look = lookOf(k.id)
      const direct: number[] = []
      for (const u of g.neighbors(v))
        if (g.kind[u] === kind && !family.has(u)) direct.push(u)
      if (direct.length > 0) {
        add({
          id: k.id,
          title: (isCard && look.onCard) || k.plural,
          kind,
          relation: 'link',
          nodes: this.rank(v, direct, kind),
        })
      } else if (kind === own && (isCard || !g.hasTree)) {
        add({
          id: `similar-${k.id}`,
          title: `Similar ${k.plural.toLowerCase()}`,
          kind,
          relation: 'beside',
          nodes: this.similarity
            .similar(v, BESIDE_LIMIT * 4)
            .filter((hit) => g.kind[hit.node] === kind)
            .slice(0, BESIDE_LIMIT)
            .map((hit) => hit.node),
        })
      } else if (!isCard) {
        add({
          id: `beside-${k.id}`,
          title:
            kind === own ? 'Often alongside' : (look.alongside ?? k.plural),
          kind,
          relation: 'beside',
          nodes: this.association
            .find(v, kind, this.hub, BESIDE_LIMIT)
            .map((hit) => hit.node),
        })
      }
    })
    add({
      id: 'below',
      title: 'Includes',
      kind: own,
      relation: 'below',
      nodes: this.bySize(g.children(v)),
    })
    this.cache.set(v, groups)
    return groups
  }

  /**
   * A handful of nodes one step beyond v, for hinting at where it leads. Must be
   * cheap: it runs for every node on screen, so nothing here may walk two steps.
   */
  peek(v: number, count: number): number[] {
    const { g } = this
    const byKind = g.kinds.map((): number[] => [])
    for (const u of g.neighbors(v)) byKind[g.kind[u]].push(u)
    const lists = byKind
      .filter((list) => list.length > 0)
      .map((list) => this.rank(v, list, g.kind[list[0]]))
    // Take turns between the kinds, so a card hints at what it does and at its art.
    const out: number[] = []
    for (let i = 0; out.length < count; i++) {
      const row = lists.flatMap((list) => list.slice(i, i + 1))
      if (row.length === 0) break
      out.push(...row)
    }
    return out.slice(0, count)
  }

  private bySize(nodes: readonly number[]): number[] {
    return [...nodes].sort((x, y) => this.g.pop[y] - this.g.pop[x] || x - y)
  }

  /** Linked nodes, most worth seeing first. */
  private rank(v: number, nodes: number[], kind: number): number[] {
    const { g } = this
    if (g.weights) {
      const strength = new Map<number, number>()
      const start = g.offsets[v]
      g.neighbors(v).forEach((u, i) => strength.set(u, g.weights![start + i]))
      return [...nodes].sort(
        (x, y) =>
          strength.get(y)! - strength.get(x)! || g.pop[y] - g.pop[x] || x - y,
      )
    }
    if (kind === this.hub || g.kind[v] !== this.hub) return this.bySize(nodes)

    // Tags on a card. `mana rock` already says `mana producer` and `ramp`, so tags
    // implied by a more specific one go last. Among the rest, prefer tags on
    // around a hundred cards: rare enough to mean something, common enough to lead somewhere.
    const present = new Set(nodes)
    const implied = (t: number) => g.children(t).some((c) => present.has(c))
    const offBeat = (t: number) => Math.abs(Math.log2(g.pop[t] + 1) - 6.6)
    return nodes
      .map((t) => ({ t, late: implied(t), off: offBeat(t) }))
      .sort((x, y) => Number(x.late) - Number(y.late) || x.off - y.off)
      .map((x) => x.t)
  }

  /** Tags on a card that say something its other tags do not already imply. */
  isImplied(v: number, tag: number): boolean {
    return this.g.children(tag).some((c) => this.g.hasEdge(v, c))
  }
}
