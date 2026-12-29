import { describe, expect, it } from 'vitest'
import { Colors, frameName, toIdentity } from '../src/modules/graph-lab/colors'
import { Connections } from '../src/modules/graph-lab/connections'
import { Graph } from '../src/modules/graph-lab/core/graph'

/** The colour of a tag that is on cards of these colours. */
function frameOf(...cards: string[]): string {
  const n = cards.length
  const g = new Graph({
    meta: { id: 't', title: 't', source: 't', builtAt: '' },
    kinds: [
      { id: 'card', label: 'Card', plural: 'Cards' },
      { id: 'otag', label: 'Tag', plural: 'Tags' },
    ],
    nodes: {
      key: [...cards.map((_, i) => `c${i}`), 'tag'],
      label: [...cards.map((_, i) => `c${i}`), 'tag'],
      kind: [...cards.map(() => 0), 1],
      identity: cards.map((colors) => toIdentity([...colors])),
    },
    edges: { src: cards.map((_, i) => i), dst: cards.map(() => n) },
  })
  return new Colors(new Connections(g)).frame(n)
}

describe('Colours', () => {
  it('gives a tag the colour most of its cards share', () => {
    expect(frameOf('G', 'G', 'G', 'U')).toBe('G')
    expect(frameOf('', '', '', 'U', 'R')).toBe('A')
  })

  it('names two colours when two lead together, in the usual order', () => {
    expect(frameOf('R', 'R', 'R', 'U', 'U', 'U', 'G')).toBe('UR')
  })

  it('falls back to gold when nothing leads', () => {
    expect(frameOf('W', 'U', 'B', 'R', 'G')).toBe('M')
  })

  it('says the colour in words', () => {
    expect(frameName('UR')).toBe('blue and red')
    expect(frameName('A')).toBe('colourless')
    expect(frameName('')).toBe('')
  })
})
