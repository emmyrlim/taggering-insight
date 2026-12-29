/** What changes too often to keep in a dataset, looked up on Scryfall when a card is opened. */
export interface LiveCard {
  /** In US dollars, foil if there is nothing else. */
  price: string | null
  rank: number | null
}

const known = new Map<string, Promise<LiveCard | null>>()

/** Looks up the printing in a picture address; Scryfall names its pictures after them. */
export function liveCard(
  image: string | null | undefined,
): Promise<LiveCard | null> {
  const id = image?.match(/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\./)
  if (!id) return Promise.resolve(null)
  let card = known.get(id[1])
  if (!card) {
    card = fetch(`https://api.scryfall.com/cards/${id[1]}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => (data === null ? null : read(data)))
      // Nice to have, nothing more: without it the card is shown without a price.
      .catch(() => null)
    known.set(id[1], card)
  }
  return card
}

function read(data: {
  edhrec_rank?: number
  prices?: { usd?: string | null; usd_foil?: string | null }
}): LiveCard {
  return {
    price: data.prices?.usd ?? data.prices?.usd_foil ?? null,
    rank: data.edhrec_rank ?? null,
  }
}
