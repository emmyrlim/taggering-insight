import json from './data.json'

/** Key, name, and the share of its cards that have the colour, in percent. */
export type Entry = [key: string, label: string, share: number]

export type ByColor = Record<'W' | 'U' | 'B' | 'R' | 'G' | 'C', Entry[]>

/** Written by pipeline/home.ts from the datasets, so that the page needs none of them. */
export interface HomeData {
  counts: {
    cards: number
    oracleTags: number
    artTags: number
    themes: number
    commanders: number
  }
  does: ByColor
  shows: ByColor
  builds: ByColor
}

export const HOME = json as unknown as HomeData
