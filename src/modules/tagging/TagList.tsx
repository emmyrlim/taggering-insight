import { Link } from '@tanstack/react-router'
import { slugify } from '#/modules/graph-lab/core/slug'
import { HOME } from '#/modules/home/data'
import { useCardTags } from './useCardTags'
import type { Card } from './useCardTags'

const picture = (card: Card) =>
  card.image_uris?.normal ?? card.card_faces?.[0].image_uris?.normal

/** A random card. Its tags are in the explorer, which is where it leads. */
export function TagList() {
  const { card: random, isError } = useCardTags()
  // Always a card in this place: without one, the page below would jump up.
  const card = isError
    ? HOME.card
    : random && { name: random.name, image: picture(random) }

  return (
    <aside className="random-card" aria-label="A random card">
      {card ? (
        <Link
          to="/explorer/$dataset"
          params={{ dataset: 'tagger' }}
          search={{ sel: `card:${slugify(card.name)}` }}
        >
          <span className="face">
            {card.image && <img src={card.image} alt="" />}
          </span>
          <p className="name">{card.name}</p>
          <p className="muted">See what is around it</p>
        </Link>
      ) : (
        <>
          <span className="face" />
          <p />
          <p />
        </>
      )}
    </aside>
  )
}
