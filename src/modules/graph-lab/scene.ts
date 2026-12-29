import type { Connections, Group } from './connections'

/** A group as it appears around the focus: one page of its nodes. */
export interface Sector {
  group: Group
  /** Index of the first node shown. */
  start: number
  shown: number[]
}

/** A node beyond the ring, and the ring nodes it is linked to. */
export interface Ghost {
  node: number
  from: number[]
}

export interface FocusScene {
  focus: number
  sectors: Sector[]
  ghosts: Ghost[]
  /** Links among the nodes around the focus. */
  chords: [number, number][]
}

export interface Budget {
  /** Nodes per sector, for pictures of cards and for tags. */
  cards: number
  tags: number
  /** Broader and narrower tags; as many as other tags if left out. */
  family?: number
  /** Faint next steps per node on the ring. */
  ghosts: number
}

const GHOST_LINKS = 4

/**
 * What to draw when v is in the middle: a page of every group around it, and
 * beyond each of those a few of the places it leads to.
 *
 * `cameFrom` is always given a place if it belongs to one of the groups, so the
 * way back never disappears from view.
 */
export function buildScene(
  connections: Connections,
  focus: number,
  budget: Budget,
  starts: ReadonlyMap<string, number>,
  cameFrom: number | null,
): FocusScene {
  const { g } = connections
  const near = new Set<number>()
  const sectors: Sector[] = []
  const groups = connections.of(focus)
  // A theme has both cards and commanders: two rows of pictures share the space of one.
  const pictures = groups.filter((x) => isPicture(connections, x)).length
  const cards =
    pictures > 1 ? Math.max(2, Math.ceil(budget.cards * 0.55)) : budget.cards
  for (const group of groups) {
    const family = group.relation === 'above' || group.relation === 'below'
    const room = isPicture(connections, group)
      ? cards
      : family
        ? (budget.family ?? budget.tags)
        : budget.tags
    // Implied tags stay in the side panel; around the card they only repeat the others.
    const nodes = group.nodes.filter(
      (u) =>
        !near.has(u) &&
        (group.relation !== 'link' || !connections.isImplied(focus, u)),
    )
    if (nodes.length === 0) continue
    const wanted = starts.get(group.id) ?? 0
    const start = wanted < nodes.length ? wanted : 0
    const shown = nodes.slice(start, start + room)
    if (
      cameFrom !== null &&
      group.nodes.includes(cameFrom) &&
      !shown.includes(cameFrom)
    )
      shown.splice(shown.length < room ? shown.length : room - 1, 1, cameFrom)
    for (const u of shown) near.add(u)
    sectors.push({ group: { ...group, nodes }, start, shown })
  }

  const chords: [number, number][] = []
  const ring = [...near]
  ring.forEach((u, i) => {
    for (const w of ring.slice(i + 1)) if (g.hasEdge(u, w)) chords.push([u, w])
  })

  const ghosts = new Map<number, Ghost>()
  for (const u of ring) {
    let added = 0
    for (const next of connections.peek(u, budget.ghosts * 4)) {
      if (added >= budget.ghosts) break
      if (next === focus || near.has(next) || ghosts.has(next)) continue
      ghosts.set(next, { node: next, from: [u] })
      added++
    }
  }
  // A ghost that several ring nodes lead to is the interesting kind: show all its links.
  for (const ghost of ghosts.values()) {
    for (const u of ring) {
      if (ghost.from.length >= GHOST_LINKS) break
      if (!ghost.from.includes(u) && g.hasEdge(ghost.node, u))
        ghost.from.push(u)
    }
  }

  return { focus, sectors, ghosts: [...ghosts.values()], chords }
}

function isPicture(connections: Connections, group: Group): boolean {
  const { id } = connections.g.kinds[group.kind]
  return id === 'card' || id === 'commander'
}
