import type { Connections, Group } from './connections'
import { sharedNeighbors } from './core/similarity'

/** A sentence, with the parts worth noticing marked. */
export type Phrase = (string | { strong: string })[]

const fmt = new Intl.NumberFormat('en-US')

/**
 * The numbers behind the drawing: what to write next to a node, how thick to
 * draw its link, and how to say in words what connects it to the middle.
 */
export class Facts {
  constructor(private c: Connections) {}

  /** What the numbers in a group count, for its heading. */
  unit(v: number, group: Group): string {
    const { g, hub } = this.c
    if (group.relation === 'beside') {
      if (this.countsShared(v)) return g.hasTree ? 'tags shared' : 'in common'
      return 'shared'
    }
    if (group.relation === 'link') {
      if (g.weights)
        return this.ledDecks(v, group.nodes[0]) ? 'share of theme' : 'synergy'
      if (group.kind === hub) return g.rank ? 'EDHREC rank' : ''
    }
    return 'cards'
  }

  /** The number next to u when v is in the middle. */
  figure(v: number, group: Group, u: number): string {
    const { g, hub } = this.c
    if (group.relation === 'beside') {
      const shared = this.shared(v, u)
      return this.countsShared(v)
        ? fmt.format(shared)
        : percent(shared / this.c.cards(v))
    }
    if (group.relation === 'link') {
      if (g.weights) {
        const strength = percent(this.strength(v, u))
        return this.ledDecks(v, u) ? strength : `+${strength}`
      }
      if (group.kind === hub) {
        if (!g.rank) return ''
        const rank = g.rank[u]
        return rank ? `#${fmt.format(rank)}` : '–'
      }
    }
    return fmt.format(this.c.cards(u))
  }

  /** "1,021 cards" */
  cards(v: number): string {
    const n = this.c.cards(v)
    return `${fmt.format(n)} ${n === 1 ? 'card' : 'cards'}`
  }

  /** How much of v is also u, from 0 (nothing to compare) to 1. */
  share(v: number, group: Group, u: number): number {
    const { g } = this.c
    if (group.relation === 'above') return 1
    if (group.relation === 'link') return g.weights ? this.strength(v, u) : 0
    const whole = this.countsShared(v)
      ? this.comparable(v)
      : Math.max(1, this.c.cards(v))
    const part =
      group.relation === 'below' ? this.c.cards(u) : this.shared(v, u)
    return Math.min(1, part / whole)
  }

  /** One node by itself. */
  describe(v: number): Phrase {
    const { g, hub } = this.c
    const id = g.kindOf(v).id
    const info = g.info?.[v]
    const isTag = id === 'otag' || id === 'atag' || (g.kind[v] !== hub && !info)
    if (isTag) {
      return [
        { strong: this.cards(v) },
        ` where the ${id === 'atag' ? 'art' : 'card'} is tagged `,
        this.quote(v),
      ]
    }
    const rank = g.rank?.[v]
    return [
      { strong: g.label[v] },
      info ? ` · ${info}` : '',
      rank ? ` · EDHREC rank ${fmt.format(rank)}` : '',
    ]
  }

  /** What connects u to the node in the middle. */
  relate(v: number, u: number): Phrase {
    const { g, hub } = this.c
    const group = this.c.of(v).find((x) => x.nodes.includes(u))
    if (!group) return this.describe(u)
    const name = { strong: g.label[v] }
    const other = { strong: g.label[u] }

    if (group.relation === 'link') {
      if (g.weights) {
        const strength = percent(this.strength(v, u))
        if (this.ledDecks(v, u)) {
          const leader = g.kindOf(v).id === 'commander' ? v : u
          return [
            { strong: strength },
            ' of ',
            this.quote(leader === v ? u : v),
            ' decks are led by ',
            { strong: g.label[leader] },
          ]
        }
        const [card, partner] =
          g.kind[v] === hub ? [name, other] : [other, name]
        return [
          card,
          ' has ',
          { strong: `+${strength} synergy` },
          ' with ',
          partner,
        ]
      }
      if (g.kind[v] === hub) return [...this.describe(u), ', including ', name]
      return this.describe(u)
    }

    if (this.countsShared(v) && group.relation === 'beside') {
      const n = this.shared(v, u)
      const what = g.hasTree
        ? `share ${fmt.format(n)} oracle ${n === 1 ? 'tag' : 'tags'}`
        : `have ${fmt.format(n)} ${n === 1 ? 'connection' : 'connections'} in common`
      return [other, ' and ', name, ` ${what}`]
    }

    const all = this.c.cards(v)
    if (group.relation === 'above') {
      const others = this.c.cards(u) - all
      return [
        `${all === 1 ? 'The' : 'All'} `,
        { strong: fmt.format(all) },
        ' ',
        ...this.those(v),
        ' also count as ',
        this.quote(u),
        others > 0 ? `, along with ${fmt.format(others)} others` : '',
      ]
    }
    const part =
      group.relation === 'below' ? this.c.cards(u) : this.shared(v, u)
    const start: Phrase = [
      { strong: `${fmt.format(part)} of ${fmt.format(all)}` },
      ' ',
      ...this.those(v),
    ]
    if (group.relation === 'below')
      return [...start, ' count as ', this.quote(u)]
    return g.kindOf(u).id === 'atag'
      ? [...start, ' have ', this.quote(u), ' in the art']
      : [...start, ' are also tagged ', this.quote(u)]
  }

  private quote(v: number): { strong: string } {
    return { strong: `“${this.c.g.label[v]}”` }
  }

  /** `“mana rock” cards`, `cards with “dragon” in the art` */
  private those(v: number): Phrase {
    return this.c.g.kindOf(v).id === 'atag'
      ? ['cards with ', this.quote(v), ' in the art']
      : [this.quote(v), ' cards']
  }

  /** Two tags are compared by the cards on both; anything else by what both are linked to. */
  private countsShared(v: number): boolean {
    return this.c.g.kind[v] === this.c.hub || !this.c.g.hasTree
  }

  /** Whether u leads to v through a commander's share of a theme's decks, not through synergy. */
  private ledDecks(v: number, u: number): boolean {
    const { g } = this.c
    const ids = [g.kindOf(v).id, g.kindOf(u).id]
    return ids.includes('commander') && ids.includes('tag')
  }

  private strength(v: number, u: number): number {
    const { g } = this.c
    const at = g.neighbors(v).indexOf(u)
    return at < 0 || !g.weights ? 0 : g.weights[g.offsets[v] + at]
  }

  /** Kinds that count when two nodes are compared. The same picture says little about two cards. */
  private counts(v: number): (kind: number) => boolean {
    const { g, hub } = this.c
    if (!this.countsShared(v)) return (kind) => kind === hub
    return (kind) => g.kinds[kind].id !== 'atag'
  }

  private shared(v: number, u: number): number {
    return sharedNeighbors(this.c.g, v, u, this.counts(v)).length
  }

  private comparable(v: number): number {
    const { g } = this.c
    const counts = this.counts(v)
    let n = 0
    for (const u of g.neighbors(v)) if (counts(g.kind[u])) n++
    return Math.max(1, n)
  }
}

function percent(share: number): string {
  const p = share * 100
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
}
