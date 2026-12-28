import { describe, expect, it } from 'vitest'
import { Connections } from '../src/modules/graph-lab/connections'
import { Graph } from '../src/modules/graph-lab/core/graph'
import type { GraphFile } from '../src/modules/graph-lab/core/types'
import { Facts } from '../src/modules/graph-lab/facts'
import type { Phrase } from '../src/modules/graph-lab/facts'

const text = (phrase: Phrase) =>
  phrase.map((x) => (typeof x === 'string' ? x : x.strong)).join('')

/** Reads the numbers off a graph by name, the way the explorer does. */
function reader(file: GraphFile) {
  const g = new Graph(file)
  const connections = new Connections(g)
  const facts = new Facts(connections)
  const id = (label: string) => g.label.indexOf(label)
  const group = (v: string, u: string) =>
    connections.of(id(v)).find((x) => x.nodes.includes(id(u)))!
  return {
    unit: (v: string, u: string) => facts.unit(id(v), group(v, u)),
    figure: (v: string, u: string) => facts.figure(id(v), group(v, u), id(u)),
    share: (v: string, u: string) => facts.share(id(v), group(v, u), id(u)),
    describe: (v: string) => text(facts.describe(id(v))),
    relate: (v: string, u: string) => text(facts.relate(id(v), id(u))),
  }
}

describe('Tagger', () => {
  // `rock` (c0 c1) sits under `producer` (c0 c1 c2 c3); `refund` is on c0 c1; `jewel` is in the art of c0 c1.
  const labels = 'c0 c1 c2 c3 c4 c5 c6 c7 producer rock refund jewel'.split(' ')
  const at = (label: string) => labels.indexOf(label)
  const r = reader({
    meta: { id: 't', title: 't', source: 't', builtAt: '' },
    kinds: [
      { id: 'card', label: 'Card', plural: 'Cards' },
      { id: 'otag', label: 'Oracle tag', plural: 'Oracle tags' },
      { id: 'atag', label: 'Art tag', plural: 'Art tags' },
    ],
    nodes: {
      kind: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2],
      label: labels,
      key: labels,
      rank: labels.map((_, i) => (i < 7 ? (i + 1) * 1000 : null)),
      info: labels.map((_, i) => (i < 8 ? 'Artifact' : null)),
    },
    edges: {
      src: [],
      dst: [],
      lists: [
        [at('producer'), 2, 1],
        [at('rock'), 0, 1],
        [at('refund'), 0, 1],
        [at('jewel'), 0, 1],
      ],
    },
    tree: { child: [at('rock')], parent: [at('producer')] },
  })

  it('shows how much of a tag another one covers', () => {
    expect(r.figure('producer', 'refund')).toBe('50%')
    expect(r.unit('producer', 'refund')).toBe('shared')
    expect(r.share('producer', 'refund')).toBe(0.5)
    expect(r.relate('producer', 'refund')).toBe(
      '2 of 4 “producer” cards are also tagged “refund”',
    )
    expect(r.relate('producer', 'jewel')).toBe(
      '2 of 4 “producer” cards have “jewel” in the art',
    )
    expect(r.relate('jewel', 'refund')).toBe(
      '2 of 2 cards with “jewel” in the art are also tagged “refund”',
    )
  })

  it('counts cards up and down the tag tree', () => {
    expect(r.figure('producer', 'rock')).toBe('2')
    expect(r.share('producer', 'rock')).toBe(0.5)
    expect(r.relate('producer', 'rock')).toBe(
      '2 of 4 “producer” cards count as “rock”',
    )
    expect(r.figure('rock', 'producer')).toBe('4')
    expect(r.share('rock', 'producer')).toBe(1)
    expect(r.relate('rock', 'producer')).toBe(
      'All 2 “rock” cards also count as “producer”, along with 2 others',
    )
  })

  it('gives cards their exact EDHREC rank', () => {
    expect(r.unit('producer', 'c1')).toBe('EDHREC rank')
    expect(r.figure('producer', 'c1')).toBe('#2,000')
    expect(r.describe('c1')).toBe('c1 · Artifact · EDHREC rank 2,000')
    expect(r.describe('c7')).toBe('c7 · Artifact')
  })

  it('compares two cards by the oracle tags they share', () => {
    expect(r.unit('c0', 'c1')).toBe('tags shared')
    expect(r.figure('c0', 'c1')).toBe('3')
    expect(r.share('c0', 'c1')).toBe(1)
    expect(r.relate('c0', 'c1')).toBe('c1 and c0 share 3 oracle tags')
    expect(r.relate('c0', 'jewel')).toBe(
      '2 cards where the art is tagged “jewel”, including c0',
    )
  })
})

describe('EDHREC', () => {
  const labels = ['card', 'theme', 'leader']
  const r = reader({
    meta: { id: 'e', title: 'e', source: 'e', builtAt: '' },
    kinds: [
      { id: 'card', label: 'Card', plural: 'Cards' },
      { id: 'tag', label: 'Theme', plural: 'Themes' },
      { id: 'commander', label: 'Commander', plural: 'Commanders' },
    ],
    nodes: {
      kind: [0, 1, 2],
      label: labels,
      key: labels,
      info: [null, '90 decks', '10 decks'],
    },
    edges: { src: [0, 0, 1], dst: [1, 2, 2], w: [0.4, 0.25, 0.004] },
  })

  it('tells synergy from a share of decks', () => {
    expect(r.unit('leader', 'card')).toBe('synergy')
    expect(r.figure('leader', 'card')).toBe('+25%')
    expect(r.relate('leader', 'card')).toBe('card has +25% synergy with leader')
    expect(r.relate('card', 'theme')).toBe('card has +40% synergy with theme')
    expect(r.unit('theme', 'leader')).toBe('share of theme')
    expect(r.figure('theme', 'leader')).toBe('<1%')
    expect(r.relate('leader', 'theme')).toBe(
      '<1% of “theme” decks are led by leader',
    )
    expect(r.describe('theme')).toBe('theme · 90 decks')
  })
})
