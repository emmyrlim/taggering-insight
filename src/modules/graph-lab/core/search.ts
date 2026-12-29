/** A list of names that can be searched. */
export interface Searchable {
  /** Folded names; see `fold`. */
  names: string[]
  /** Folded other names, if there are any. */
  alts?: (string | null)[] | null
  /** How well known each one is. Only the order counts. */
  weight: ArrayLike<number>
}

/** What people type instead of the exact letters: "yshtola" is "Y'shtola", "lim-dul" is "Lim-Dûl". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
}

/** Exact match or its plural, then the start of the name, the start of a word, anywhere, another name; then by weight. */
export function searchNames(
  { names, alts, weight }: Searchable,
  query: string,
  limit = 12,
): number[] {
  const q = fold(query).trim()
  if (!q) return []
  const hits: { i: number; rank: number }[] = []
  for (let i = 0; i < names.length; i++) {
    const at = names[i].indexOf(q)
    if (at < 0) {
      if (alts?.[i]?.includes(q)) hits.push({ i, rank: 4 })
      continue
    }
    let rank = 3
    if (at === 0) rank = names[i] === q || names[i] === q + 's' ? 0 : 1
    else if (/[\s\-,/]/.test(names[i][at - 1])) rank = 2
    hits.push({ i, rank })
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      weight[b.i] - weight[a.i] ||
      names[a.i].length - names[b.i].length,
  )
  return hits.slice(0, limit).map((x) => x.i)
}
