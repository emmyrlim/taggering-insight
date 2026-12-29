import type { Graph } from '../core/graph'
import { h } from './dom'

export type ImageSize = 'small' | 'normal'

/**
 * Address of a card's picture. Scryfall serves each at several sizes under
 * otherwise identical addresses. Always the whole card, never a crop: that keeps
 * the artist's name on screen.
 */
export function cardImage(g: Graph, v: number, size: ImageSize): string | null {
  if (v < 0) return null
  return g.img?.[v]?.replace('/normal/', `/${size}/`) ?? null
}

export function picture(src: string | null): HTMLElement | null {
  if (!src) return null
  return h('img', {
    src,
    alt: '',
    draggable: false,
    decoding: 'async',
    onError: (e: Event) => (e.target as HTMLElement).remove(),
  })
}

/** A card drawn `width` wide; the browser takes the sharper picture where the screen can show it. */
export function cardPicture(
  g: Graph,
  v: number,
  width: string,
): HTMLElement | null {
  const small = cardImage(g, v, 'small')
  const img = picture(small)
  if (!img || !small) return null
  img.setAttribute('sizes', width)
  img.setAttribute('srcset', `${small} 146w, ${cardImage(g, v, 'normal')} 488w`)
  return img
}
