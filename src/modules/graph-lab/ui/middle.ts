import { COLOR_NAMES } from '../colors'
import type { Colors, Split } from '../colors'
import type { Connections } from '../connections'
import type { Facts } from '../facts'
import { lookOf } from '../kinds'
import { fmt, h } from './dom'
import { icon } from './icons'
import { cardImage, picture } from './images'
import { liveCard } from './live'

export interface MiddleHandlers {
  /** Show everything connected to the node as lists. */
  onLists: () => void
  /** Measure a distance starting at the node. */
  onMeasure: () => void
}

/** Clicking through quickly should not look up every card on the way. */
const LOOKUP_DELAY = 350

/** The node in the middle: a panel of facts for a tag, the card itself for a card. */
export function middle(
  v: number,
  connections: Connections,
  facts: Facts,
  colors: Colors,
  handlers: MiddleHandlers,
): HTMLElement[] {
  const { g } = connections
  const look = lookOf(g.kindOf(v).id)
  const url = g.url?.[v]
  const action = (label: string, title: string, onClick: () => void) =>
    h('button', { type: 'button', title, onClick }, label)
  const actions = h(
    'div',
    { class: 'actions' },
    action('All links', 'List everything connected to this', handlers.onLists),
    action('Distance', 'Measure the distance from here', handlers.onMeasure),
    url &&
      h(
        'a',
        { href: url, target: '_blank', rel: 'noopener noreferrer' },
        siteName(url),
      ),
  )
  if (look.picture) return card(v, connections, actions)

  const info = g.info?.[v]
  const split = colors.split(v)
  // A theme's one line is its number of decks, which belongs with the numbers.
  const decks = info && !g.hasTree ? info : null
  return [
    h(
      'div',
      { class: 'panel' },
      h('h2', null, icon(look.icon), h('span', null, g.label[v])),
      info && !decks && h('p', { class: 'about' }, info),
      h(
        'p',
        { class: 'pair' },
        h('span', null, g.kindOf(v).label),
        h('span', null, decks ?? facts.cards(v)),
      ),
      decks &&
        h(
          'p',
          { class: 'pair' },
          h('span', null, 'Signature cards'),
          h('span', null, fmt.format(connections.cards(v))),
        ),
      split && splitRow(split),
      actions,
    ),
  ]
}

function card(
  v: number,
  { g }: Connections,
  actions: HTMLElement,
): HTMLElement[] {
  const rankText = (rank: number) => `EDHREC #${fmt.format(rank)}`
  const own = g.rank?.[v]
  const left = h(
    'span',
    { class: 'left' },
    own ? rankText(own) : g.kindOf(v).id === 'commander' ? g.info?.[v] : null,
  )
  const right = h('span', { class: 'price', title: 'Price from Scryfall' })
  const plate = h('div', { class: 'plate' }, left, right)
  setTimeout(() => {
    if (!plate.isConnected) return
    void liveCard(g.img?.[v]).then((live) => {
      if (live?.price) right.textContent = `$${live.price}`
      if (live?.rank && !left.textContent)
        left.textContent = rankText(live.rank)
    })
  }, LOOKUP_DELAY)
  return [
    h(
      'span',
      { class: 'face', role: 'img', 'aria-label': g.label[v] },
      h('span', { class: 'placeholder' }, g.label[v]),
      picture(cardImage(g, v, 'normal')),
    ),
    plate,
    actions,
  ]
}

/** Cards per colour, most first. */
function splitRow(split: Split): HTMLElement {
  return h(
    'div',
    { class: 'split' },
    Object.entries(split)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([color, n]) =>
        h(
          'span',
          { title: `${fmt.format(n)} ${COLOR_NAMES[color]}` },
          h('i', { class: `gem ${color}` }, color),
          fmt.format(n),
        ),
      ),
  )
}

function siteName(url: string): string {
  const host = new URL(url).hostname
  if (host.startsWith('tagger.')) return 'Tagger ↗'
  return host.includes('edhrec') ? 'EDHREC ↗' : 'Scryfall ↗'
}
