import { useQuery } from '@tanstack/react-query'

export interface Card {
  id: string
  name: string
  oracle_text?: string
  type_line?: string
  image_uris?: { normal?: string }
  /** Cards with two sides have their pictures here. */
  card_faces?: { image_uris?: { normal?: string } }[]
}

/** Cards one could play that have rules text. The others have no tags, or are not cards. */
const PLAYABLE =
  'game:paper -is:vanilla -is:funny -t:token -st:memorabilia -st:token'

export function useCardTags() {
  const {
    data: card,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['tags'],
    queryFn: async (): Promise<Card> => {
      const response = await fetch(
        `https://api.scryfall.com/cards/random?q=${encodeURIComponent(PLAYABLE)}`,
      )
      if (!response.ok) {
        throw new Error('Network response was not ok')
      }
      return response.json()
    },
    // A new card each visit, not each time the window gets the focus back.
    staleTime: Infinity,
    // There is a card to show instead, so do not wait long.
    retry: 1,
  })

  return { card, isLoading, isError }
}
