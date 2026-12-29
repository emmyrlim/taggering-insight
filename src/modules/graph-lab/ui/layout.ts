import type { Relation } from '../connections'
import type { FocusScene, Sector } from '../scene'

export interface Size {
  w: number
  h: number
}

export interface Box extends Size {
  /** Centre of the box. */
  x: number
  y: number
}

export interface FocusLayout {
  focus: Box
  near: Map<number, Box>
  ghosts: Map<number, Box>
  /** Sector headings, by group id. Links to a sector's nodes are bundled through its heading. */
  hubs: Map<string, Box>
}

export interface Metrics {
  focus: Size
  near: (v: number) => Size
  ghost: (v: number) => Size
  hub: (sector: Sector) => Size
  isPicture: (kind: number) => boolean
}

interface Item extends Box {
  tx: number
  ty: number
}

const TAU = Math.PI * 2
const EDGE = 8
/** Kept free for the trail above. */
const TOP = 34
const BOTTOM = 10

/**
 * Where a sector sits, going clockwise from the right: cards, then narrower tags
 * at the bottom, other kinds on the left, and broader tags at the top.
 */
const ORDER: Record<Relation, (kindId: string) => number> = {
  above: () => 5,
  below: () => 1,
  link: (id) =>
    id === 'card' ? 0 : id === 'atag' || id === 'commander' ? 2 : 3,
  beside: (id) =>
    id === 'card' ? 0 : id === 'atag' || id === 'commander' ? 2 : 3,
}

export function layoutFocus(
  scene: FocusScene,
  stage: Size,
  kindId: (kind: number) => string,
  metrics: Metrics,
): FocusLayout {
  const cx = stage.w / 2
  const cy = stage.h / 2
  const tall = stage.h > stage.w * 1.1
  const focus: Box = { x: cx, y: cy, ...metrics.focus }
  const rx = Math.min(stage.w * 0.33, 460)
  // A tall screen has to make up in height for what it lacks in width.
  const ry = Math.min(stage.h * (tall ? 0.39 : 0.33), 380)

  const sectors = [...scene.sectors].sort(
    (a, b) =>
      ORDER[a.group.relation](kindId(a.group.kind)) -
      ORDER[b.group.relation](kindId(b.group.kind)),
  )
  // A picture needs more of the ring than a tag; every sector gets some air.
  const demand = sectors.map(
    (s) => 34 + s.shown.length * (metrics.isPicture(s.group.kind) ? 44 : 40),
  )
  const total = demand.reduce((sum, d) => sum + d, 0)
  const spans = demand.map((d) =>
    sectors.length === 1 ? TAU : (d / total) * TAU,
  )

  const near = new Map<number, Item>()
  const hubs = new Map<string, Item>()
  // The first sector is centred on the right, or at the bottom of a tall screen.
  let angle = (tall ? Math.PI / 2 : 0) - (spans.at(0) ?? 0) / 2
  sectors.forEach((sector, s) => {
    const span = spans[s]
    const n = sector.shown.length
    const picture = metrics.isPicture(sector.group.kind)
    const rows = picture && n > 5 ? 2 : 1
    sector.shown.forEach((v, i) => {
      const a = angle + ((i + 0.5) / n) * span
      const reach = rows === 2 ? (i % 2 ? 1.36 : 0.9) : i % 2 ? 1.1 : 0.96
      near.set(
        v,
        item(
          metrics.near(v),
          cx + rx * reach * Math.cos(a),
          cy + ry * reach * Math.sin(a),
        ),
      )
    })
    const mid = angle + span / 2
    hubs.set(
      sector.group.id,
      item(
        metrics.hub(sector),
        cx + Math.max(rx * 0.52, focus.w / 2 + 44) * Math.cos(mid),
        cy + Math.max(ry * 0.52, focus.h / 2 + 24) * Math.sin(mid),
      ),
    )
    angle += span
  })

  // On a low screen a card fits beside the middle, but neither above nor below it.
  for (const a of near.values()) {
    if (focus.h / 2 + 16 + a.h + TOP <= cy) continue
    const clear = (focus.w + a.w) / 2 + 24
    if (Math.abs(a.x - cx) >= clear) continue
    a.x = a.tx = cx + (a.x < cx ? -clear : clear)
  }

  const ring = [...near.values(), ...hubs.values()]
  relax(ring, [pad(focus, 16)], stage, 9, 260)
  separate(ring, [pad(focus, 8)], stage, 4)

  const ghosts = new Map<number, Item>()
  const siblings = new Map<number, number>()
  for (const ghost of scene.ghosts) {
    const parent = near.get(ghost.from[0])
    if (!parent) continue
    // Fan out from the node it belongs to, away from the middle.
    const nth = siblings.get(ghost.from[0]) ?? 0
    siblings.set(ghost.from[0], nth + 1)
    const a =
      Math.atan2((parent.y - cy) / ry, (parent.x - cx) / rx) +
      (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * 0.13
    ghosts.set(
      ghost.node,
      item(
        metrics.ghost(ghost.node),
        cx + stage.w * 0.47 * Math.cos(a),
        cy + stage.h * 0.465 * Math.sin(a),
      ),
    )
  }
  const solid = [...ring.map((b) => pad(b, 2)), pad(focus, 10)]
  relax([...ghosts.values()], solid, stage, 5, 160)
  // Better a missing hint than a smudge: drop whatever found no room.
  const placed: Box[] = [...solid]
  for (const [v, box] of ghosts) {
    if (placed.some((other) => overlap(box, other, 0))) ghosts.delete(v)
    else placed.push(box)
  }

  return { focus, near, ghosts, hubs }
}

/** Routes side by side: the start on the left, the end on the right, the chosen route through the middle. */
export function layoutRoutes(
  routes: readonly (readonly number[])[],
  active: number,
  stage: Size,
  size: (v: number) => Size,
): Map<number, Box> {
  const boxes = new Map<number, Item>()
  const tall = stage.h > stage.w * 1.1
  const order = [
    ...routes.slice(active, active + 1),
    ...routes.filter((_, i) => i !== active),
  ]
  const long = tall ? stage.h : stage.w
  const wide = tall ? stage.w : stage.h
  const margin = Math.min(110, long * 0.14)
  order.forEach((route, r) => {
    const lane = (r % 2 ? 1 : -1) * Math.ceil(r / 2)
    route.forEach((v, i) => {
      if (boxes.has(v)) return
      const along =
        margin + (i / Math.max(1, route.length - 1)) * (long - 2 * margin)
      const across = wide / 2 + (lane * wide) / 7
      boxes.set(v, item(size(v), tall ? across : along, tall ? along : across))
    })
  })
  const all = [...boxes.values()]
  relax(all, [], stage, 14, 240)
  separate(all, [], stage, 6)
  return boxes
}

function item(size: Size, x: number, y: number): Item {
  return { ...size, x, y, tx: x, ty: y }
}

function pad(box: Box, by: number): Box {
  return { x: box.x, y: box.y, w: box.w + by * 2, h: box.h + by * 2 }
}

function overlap(a: Box, b: Box, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap
  )
}

/**
 * Pull every item towards its target while pushing overlapping boxes apart. The
 * pull fades out, so the last rounds only separate. Same input, same result.
 */
function relax(
  items: Item[],
  fixed: Box[],
  stage: Size,
  gap: number,
  rounds: number,
): void {
  for (let round = 0; round < rounds; round++) {
    const pull = 0.12 * Math.max(0, 1 - round / (rounds * 0.7))
    for (const a of items) {
      a.x += (a.tx - a.x) * pull
      a.y += (a.ty - a.y) * pull
    }
    items.forEach((a, i) => {
      for (let j = i + 1; j < items.length; j++) push(a, items[j], gap, 0.5)
      for (const b of fixed) push(a, b, gap, 1)
    })
    for (const a of items) {
      a.x = clamp(a.x, a.w / 2 + EDGE, stage.w - a.w / 2 - EDGE)
      a.y = clamp(a.y, a.h / 2 + TOP, stage.h - a.h / 2 - BOTTOM)
    }
  }
}

/**
 * Pushing can jam in a corner or against the middle. Whatever still overlaps
 * jumps to the nearest free spot, if there is one.
 */
function separate(items: Item[], fixed: Box[], stage: Size, gap: number): void {
  const free = (box: Box, self: Item) =>
    box.x - box.w / 2 >= EDGE &&
    box.x + box.w / 2 <= stage.w - EDGE &&
    box.y - box.h / 2 >= TOP &&
    box.y + box.h / 2 <= stage.h - BOTTOM &&
    !fixed.some((other) => overlap(box, other, gap)) &&
    !items.some((other) => other !== self && overlap(box, other, gap))
  // Twice, because one node's jump can make room for another. Small ones are easiest to place, so they go last.
  const order = [...items].sort((a, b) => b.w * b.h - a.w * a.h)
  for (const a of [...order, ...order]) {
    if (free(a, a)) continue
    // The nearest free spot touches something on each axis, unless it is straight across.
    const others = [...fixed, ...items.filter((other) => other !== a)]
    const reach = gap + 0.01
    const xs = [a.x, a.w / 2 + EDGE, stage.w - a.w / 2 - EDGE]
    const ys = [a.y, a.h / 2 + TOP, stage.h - a.h / 2 - BOTTOM]
    for (const b of others) {
      xs.push(b.x - (a.w + b.w) / 2 - reach, b.x + (a.w + b.w) / 2 + reach)
      ys.push(b.y - (a.h + b.h) / 2 - reach, b.y + (a.h + b.h) / 2 + reach)
    }
    let best = Infinity
    let spot: Box = a
    for (const x of xs) {
      for (const y of ys) {
        const far = Math.hypot(x - a.x, y - a.y)
        const box = { x, y, w: a.w, h: a.h }
        if (far >= best || !free(box, a)) continue
        best = far
        spot = box
      }
    }
    a.x = spot.x
    a.y = spot.y
  }
}

/** Separate two boxes along the axis where they overlap least. `share` is how much of it `a` moves. */
function push(a: Box, b: Box, gap: number, share: number): void {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const ox = (a.w + b.w) / 2 + gap - Math.abs(dx)
  const oy = (a.h + b.h) / 2 + gap - Math.abs(dy)
  if (ox <= 0 || oy <= 0) return
  if (ox < oy) {
    const step = (dx < 0 ? -ox : ox) * 0.6
    a.x += step * share
    if (share < 1) b.x -= step * (1 - share)
  } else {
    const step = (dy < 0 ? -oy : oy) * 0.6
    a.y += step * share
    if (share < 1) b.y -= step * (1 - share)
  }
}

function clamp(value: number, low: number, high: number): number {
  return high < low ? (low + high) / 2 : Math.min(high, Math.max(low, value))
}
