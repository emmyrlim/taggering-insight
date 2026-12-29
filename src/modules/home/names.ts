import { fold } from '#/modules/graph-lab/core/search'
import type { Searchable } from '#/modules/graph-lab/core/search'
import { slugify } from '#/modules/graph-lab/core/slug'

/**
 * Names of one kind, the best known first. Written by pipeline/home.ts to
 * public/data/names.json, so that the home page can search everything without
 * loading a dataset.
 */
export interface NameGroup {
  dataset: string
  kind: string
  label: string
  names: string[]
  /** Frame colours, separated by spaces, in the order of `names`. */
  frames: string
  /** How many `unit` each one has. */
  counts?: number[]
  unit?: string
  /** Keys that are not simply the name turned into one, by position. */
  keys: Record<number, string>
  /** Other names, by position. */
  alts: Record<number, string>
}

export interface Name {
  group: NameGroup
  label: string
  key: string
  frame: string
  count: number | undefined
}

export class NameIndex implements Searchable {
  readonly names: string[] = []
  readonly alts: (string | null)[] = []
  readonly weight: number[] = []
  private readonly frames: string[][]

  constructor(private readonly groups: NameGroup[]) {
    this.frames = groups.map((group) => group.frames.split(' '))
    for (const group of groups)
      group.names.forEach((name, i) => {
        this.names.push(fold(name))
        this.alts.push(group.alts[i] ? fold(group.alts[i]) : null)
        // Decks and cards do not compare, but the place among its own kind does.
        this.weight.push(1 - i / group.names.length)
      })
  }

  at(position: number): Name {
    let i = position
    let g = 0
    while (i >= this.groups[g].names.length) i -= this.groups[g++].names.length
    const group = this.groups[g]
    const label = group.names[i]
    return {
      group,
      label,
      key: group.keys[i] ?? slugify(label),
      frame: this.frames[g][i],
      count: group.counts?.[i],
    }
  }
}

export async function fetchNames(): Promise<NameIndex> {
  const response = await fetch('/data/names.json')
  if (!response.ok) throw new Error(`names.json answered ${response.status}`)
  return new NameIndex((await response.json()) as NameGroup[])
}
