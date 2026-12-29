import type { Connections } from './connections'

/** Magic's five colours in their usual order. A colour identity has one bit for each, white being the lowest. */
export const COLORS = ['W', 'U', 'B', 'R', 'G'] as const

export const COLOR_NAMES: Record<string, string> = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
  C: 'colourless',
}

export function toIdentity(colors: readonly string[]): number {
  return COLORS.reduce(
    (mask, color, i) => (colors.includes(color) ? mask | (1 << i) : mask),
    0,
  )
}

/** Number of cards of each colour. A card counts once for every colour it has. */
export type Split = Record<'W' | 'U' | 'B' | 'R' | 'G' | 'C', number>

/**
 * The colour each node is drawn in, following the frames of the cards: one
 * colour (`U`), two (`UR`), more than two (`M`, gold) or none (`A`, the grey of
 * artifacts). A card has its own; a tag takes the one most of its cards share.
 */
export class Colors {
  private frames = new Map<number, string>()

  constructor(private c: Connections) {}

  /** The colours of the cards linked to v, or null when the dataset does not know. */
  split(v: number): Split | null {
    const { g, hub } = this.c
    if (!g.identity || g.kind[v] === hub) return null
    const split: Split = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
    let known = 0
    for (const u of g.neighbors(v)) {
      if (g.kind[u] !== hub) continue
      const mask = g.identity[u] ?? null
      if (mask === null) continue
      known++
      if (mask === 0) split.C++
      COLORS.forEach((color, i) => {
        if (mask & (1 << i)) split[color]++
      })
    }
    return known > 0 ? split : null
  }

  /** The frame of v, or an empty string when its colour is not known. */
  frame(v: number): string {
    const known = this.frames.get(v)
    if (known !== undefined) return known
    const mask = this.c.g.identity?.[v] ?? null
    const split = mask === null ? this.split(v) : null
    const frame =
      mask !== null
        ? frameOf(COLORS.filter((_, i) => mask & (1 << i)))
        : split
          ? this.lean(split, this.c.cards(v))
          : ''
    this.frames.set(v, frame)
    return frame
  }

  /** One or two colours if they clearly lead, grey if most cards have none, gold otherwise. */
  private lean(split: Split, cards: number): string {
    const order = [...COLORS].sort((a, b) => split[b] - split[a])
    const [first, second, third] = order.map((color) => split[color])
    if (first >= cards * 0.33 && first >= second * 1.35)
      return frameOf(order.slice(0, 1))
    if (split.C >= cards * 0.4 && split.C > first) return frameOf([])
    if (second >= cards * 0.25 && second >= third * 1.35)
      return frameOf(order.slice(0, 2))
    return 'M'
  }
}

function frameOf(colors: readonly string[]): string {
  if (colors.length === 0) return 'A'
  if (colors.length > 2) return 'M'
  return COLORS.filter((color) => colors.includes(color)).join('')
}

/** "green", "blue and red", "many colours" */
export function frameName(frame: string): string {
  if (frame === '') return ''
  if (frame === 'M') return 'many colours'
  if (frame === 'A') return COLOR_NAMES.C
  return [...frame].map((color) => COLOR_NAMES[color]).join(' and ')
}
