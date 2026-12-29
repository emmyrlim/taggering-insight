/** Turns a card's name into its key in the Tagger dataset: "Y'shtola, Night's Blessed" is `yshtola-nights-blessed`. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
