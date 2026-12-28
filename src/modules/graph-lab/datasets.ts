import { Graph } from './core/graph'
import type { GraphFile } from './core/types'

export interface DatasetSpec {
  id: string
  title: string
  /** Address of the file, served from public/. */
  file: string
  /** Command that builds it, shown when the file cannot be loaded. */
  build: string
  blurb: string
}

export const DATASETS: DatasetSpec[] = [
  {
    id: 'tagger',
    title: 'Tagger',
    file: '/data/tagger.json',
    build: 'pnpm data:tagger',
    blurb:
      'Cards, what they do (oracle tags) and what their art shows (art tags), from the Scryfall Tagger community.',
  },
  {
    id: 'edhrec',
    title: 'EDHREC',
    file: '/data/edhrec.json',
    build: 'pnpm data:edhrec',
    blurb:
      'Commanders, the cards played with them, and the themes they are built around, from EDHREC.',
  },
  {
    id: 'sample',
    title: 'Sample',
    file: '/data/sample.json',
    build: 'pnpm data:sample',
    blurb:
      'A tiny hand-written card/tag graph for trying the tools without fetching anything.',
  },
]

export function findDataset(id: string): DatasetSpec | undefined {
  return DATASETS.find((d) => d.id === id)
}

export async function fetchGraph(spec: DatasetSpec): Promise<Graph> {
  const response = await fetch(spec.file)
  if (!response.ok) {
    throw new Error(`${spec.file} answered ${response.status}`)
  }
  return new Graph((await response.json()) as GraphFile)
}
