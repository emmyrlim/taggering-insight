import { useCardTags } from './useCardTags'

export function TagList() {
  const { card, isLoading } = useCardTags()

  if (isLoading || !card) return <div>Loading…</div>

  return <div>{card.name}</div>
}
