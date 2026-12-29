import { describe, expect, it } from 'vitest'
import { Connections } from '../src/modules/graph-lab/connections'
import { Association } from '../src/modules/graph-lab/core/association'
import { Graph } from '../src/modules/graph-lab/core/graph'
import type { GraphFile } from '../src/modules/graph-lab/core/types'
import { buildScene } from '../src/modules/graph-lab/scene'
import { layoutFocus } from '../src/modules/graph-lab/ui/layout'
import type { Box } from '../src/modules/graph-lab/ui/layout'

/**
 * Cards c0..c5. `rock` sits under `producer`, which sits under `ramp`; `untap`
 * turns up on the same cards as `rock`; `jewel` is an art tag.
 */
const LABELS = 'c0 c1 c2 c3 c4 c5 ramp producer rock untap other jewel'.split(
  ' ',
)
const id = (label: string) => LABELS.indexOf(label)
const file: GraphFile = {
  meta: { id: 't', title: 't', source: 't', builtAt: '' },
  kinds: [
    { id: 'card', label: 'Card', plural: 'Cards' },
    { id: 'otag', label: 'Oracle tag', plural: 'Oracle tags' },
    { id: 'atag', label: 'Art tag', plural: 'Art tags' },
  ],
  nodes: {
    kind: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2],
    label: LABELS,
    key: LABELS,
    cover: LABELS.map((_, i) => (i < 6 ? -1 : 0)),
  },
  edges: {
    src: [],
    dst: [],
    // [node, first neighbour, gap, gap, ...]
    lists: [
      [id('producer'), id('c2')],
      [id('rock'), id('c0'), 1],
      [id('untap'), id('c0'), 1],
      [id('other'), id('c3'), 1, 1],
      [id('jewel'), id('c0'), 5],
    ],
  },
  tree: {
    child: [id('rock'), id('producer')],
    parent: [id('producer'), id('ramp')],
  },
}
const g = new Graph(file)
const names = (nodes: Iterable<number>) =>
  [...nodes]
    .map((v) => g.label[v])
    .sort()
    .join(' ')

describe('compact links and the tag tree', () => {
  it('spells the lists out and passes cards up to every broader tag', () => {
    expect(names(g.neighbors(id('rock')))).toBe('c0 c1 producer')
    expect(names(g.neighbors(id('producer')))).toBe('c0 c1 c2 ramp rock')
    expect(names(g.neighbors(id('ramp')))).toBe('c0 c1 c2 producer')
  })

  it('knows a tag’s relatives in both directions', () => {
    expect(names(g.parents(id('rock')))).toBe('producer')
    expect(names(g.children(id('ramp')))).toBe('producer')
    expect(names(g.lineage(id('rock'), 'up'))).toBe('producer ramp')
    expect(names(g.lineage(id('ramp'), 'down'))).toBe('producer rock')
  })
})

describe('Association', () => {
  it('finds tags sharing more cards than chance explains, but not relatives', () => {
    const hits = new Association(g).find(id('rock'), 1, 0, 10)
    expect(names(hits.map((h) => h.node))).toBe('untap')
    expect(hits[0].shared).toBe(2)
  })
})

describe('buildScene', () => {
  const connections = new Connections(g)
  const budget = { cards: 2, tags: 4, ghosts: 2 }
  const scene = (
    focus: string,
    starts = new Map<string, number>(),
    cameFrom: number | null = null,
  ) => buildScene(connections, id(focus), budget, starts, cameFrom)
  const sector = (s: ReturnType<typeof scene>, title: string) =>
    s.sectors.find((x) => x.group.title === title)

  it('surrounds a tag with its cards, relatives and companions', () => {
    const s = scene('producer')
    expect(names(sector(s, 'Part of')!.shown)).toBe('ramp')
    expect(names(sector(s, 'Includes')!.shown)).toBe('rock')
    expect(names(sector(s, 'Often alongside')!.shown)).toBe('untap')
    expect(sector(s, 'Cards')!.group.nodes).toHaveLength(3)
    expect(sector(s, 'Cards')!.shown).toHaveLength(2)
  })

  it('leaves out tags on a card that a narrower one already implies', () => {
    expect(names(sector(scene('c0'), 'What it does')!.shown)).toBe('rock untap')
    expect(names(sector(scene('c0'), 'What it shows')!.shown)).toBe('jewel')
  })

  it('pages through a group and always shows the way back', () => {
    const first = sector(scene('producer'), 'Cards')!.shown
    const second = sector(scene('producer', new Map([['card', 2]])), 'Cards')!
    expect(second.start).toBe(2)
    expect(first).not.toContain(second.shown[0])
    const [missing] = sector(scene('producer'), 'Cards')!.group.nodes.slice(2)
    const back = scene('producer', new Map(), missing)
    expect(sector(back, 'Cards')!.shown).toContain(missing)
  })

  it('hints only at nodes that are not on screen already', () => {
    const s = scene('jewel')
    const near = new Set([s.focus, ...s.sectors.flatMap((x) => x.shown)])
    for (const ghost of s.ghosts) {
      expect(near.has(ghost.node)).toBe(false)
      for (const u of ghost.from) expect(g.hasEdge(u, ghost.node)).toBe(true)
    }
    expect(s.ghosts.length).toBeGreaterThan(0)
  })

  // A window, a phone, and a phone on its side, where no card fits above or below the middle.
  it.each([
    [900, 640],
    [390, 640],
    [844, 270],
  ])('lays everything out without overlaps at %i x %i', (w, h) => {
    const layout = layoutFocus(
      scene('producer'),
      { w, h },
      (kind) => g.kinds[kind].id,
      {
        focus: { w: 180, h: 90 },
        near: (v) => (v < 6 ? { w: 82, h: 105 } : { w: 110, h: 30 }),
        ghost: () => ({ w: 60, h: 18 }),
        hub: () => ({ w: 90, h: 22 }),
        isPicture: (kind) => kind === 0,
      },
    )
    const boxes: Box[] = [
      layout.focus,
      ...layout.near.values(),
      ...layout.hubs.values(),
      ...layout.ghosts.values(),
    ]
    boxes.forEach((a, i) => {
      expect(a.x - a.w / 2).toBeGreaterThanOrEqual(0)
      expect(a.x + a.w / 2).toBeLessThanOrEqual(w)
      expect(a.y + a.h / 2).toBeLessThanOrEqual(h)
      for (const b of boxes.slice(i + 1))
        expect(
          Math.abs(a.x - b.x) >= (a.w + b.w) / 2 ||
            Math.abs(a.y - b.y) >= (a.h + b.h) / 2,
        ).toBe(true)
    })
  })
})
