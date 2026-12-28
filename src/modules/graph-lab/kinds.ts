/** How each kind of node looks and is talked about, the same in every dataset. */
export interface KindLook {
  /** Colour class; the colour itself is set in graph-lab.css. */
  cls: string
  /** `card`: a picture of the card. `hex`: a hexagon. `bubble`: a pill with a round picture. */
  shape: 'card' | 'hex' | 'bubble'
  /** Heading for these nodes around a card. */
  onCard?: string
  /** Heading when they only share cards with the focus, and the focus is of another kind. */
  alongside?: string
}

const LOOKS: Record<string, KindLook> = {
  card: { cls: 'kind-card', shape: 'card' },
  otag: {
    cls: 'kind-otag',
    shape: 'hex',
    onCard: 'What it does',
    alongside: 'What those cards do',
  },
  atag: {
    cls: 'kind-atag',
    shape: 'bubble',
    onCard: 'What it shows',
    alongside: 'In the art',
  },
  tag: { cls: 'kind-otag', shape: 'hex' },
  commander: { cls: 'kind-commander', shape: 'card' },
}

export function lookOf(kindId: string): KindLook {
  return LOOKS[kindId] ?? LOOKS.tag
}
