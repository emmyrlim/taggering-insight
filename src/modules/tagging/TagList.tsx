import { Link } from '@tanstack/react-router'
import { slugify } from '#/modules/graph-lab/core/slug'
import { useCardTags } from './useCardTags'

/** A random card. Its tags are in the explorer, which is where it leads. */
export function TagList() {
  const { card, isError } = useCardTags()
  if (isError) return null

  const image =
    card?.image_uris?.normal ?? card?.card_faces?.[0].image_uris?.normal
  return (
    <aside className="random-card" aria-label="A random card">
      {card ? (
        <Link
          to="/explorer/$dataset"
          params={{ dataset: 'tagger' }}
          search={{ sel: `card:${slugify(card.name)}` }}
        >
          <span className="face">{image && <img src={image} alt="" />}</span>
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
