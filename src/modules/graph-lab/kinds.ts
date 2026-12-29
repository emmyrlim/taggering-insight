import type { IconName } from './ui/icons'

/** How each kind of node looks and is talked about, the same in every dataset. */
export interface KindLook {
  /** Shown as the card itself instead of as a labelled button. */
  picture: boolean
  icon: IconName
  /** Heading for these nodes around a card. */
  onCard?: string
  /** Heading when they only share cards with the focus, and the focus is of another kind. */
  alongside?: string
}

const LOOKS: Record<string, KindLook> = {
  card: { picture: true, icon: 'card' },
  otag: {
    picture: false,
    icon: 'card',
    onCard: 'What it does',
    alongside: 'What they do',
  },
  atag: {
    picture: false,
    icon: 'brush',
    onCard: 'What it shows',
    alongside: 'In the art',
  },
  tag: { picture: false, icon: 'card' },
  commander: { picture: true, icon: 'card' },
}

export function lookOf(kindId: string): KindLook {
  return LOOKS[kindId] ?? LOOKS.tag
}
