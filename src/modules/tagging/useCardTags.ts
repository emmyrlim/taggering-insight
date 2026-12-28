import { useQuery } from '@tanstack/react-query'

export interface Card {
  id: string
  name: string
  oracle_text?: string
  type_line?: string
}

export function useCardTags() {
  const { data: card, isLoading } = useQuery({
    queryKey: ['tags'],
    queryFn: async (): Promise<Card> => {
      const response = await fetch('https://api.scryfall.com/cards/random')
      if (!response.ok) {
        throw new Error('Network response was not ok')
      }
      return response.json()
    },
  })

  return { card, isLoading }
}
