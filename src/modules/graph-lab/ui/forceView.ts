import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force'
import type {
  Simulation,
  SimulationLinkDatum,
  SimulationNodeDatum,
} from 'd3-force'
import { select } from 'd3-selection'
import { zoom, zoomIdentity } from 'd3-zoom'
import type { ZoomBehavior, ZoomTransform } from 'd3-zoom'

export type Shape = 'circle' | 'diamond' | 'square'

export interface ViewNode {
  id: number
  kind: number
  label: string
  /** Radius in world units. */
  r: number
  /** Expanded nodes get a bolder label and label priority. */
  expanded: boolean
  /** Distance endpoints push other nodes away harder, so the route between them is laid out in the open. */
  anchor?: boolean
}

export interface Highlight {
  selected: number | null
  /** Distance endpoints, drawn with "A" / "B" badges. */
  a: number | null
  b: number | null
  pathNodes: Set<number>
  /** Keys from `edgeKey`. */
  pathEdges: Set<string>
}

export interface ForceViewOptions {
  /** Per kind index. */
  shapes: Shape[]
  /** Per kind index: name of a CSS custom property holding the fill colour. */
  colorVars: string[]
  onHover: (id: number | null, clientX: number, clientY: number) => void
  onClick: (id: number | null) => void
  onDblClick: (id: number) => void
}

interface SimNode extends SimulationNodeDatum, ViewNode {
  x: number
  y: number
  textWidth?: number
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  source: SimNode
  target: SimNode
  key: string
}

interface Theme {
  surface: string
  text: string
  textSecondary: string
  link: string
  kinds: string[]
}

export const edgeKey = (a: number, b: number) =>
  a < b ? `${a}-${b}` : `${b}-${a}`

const LABEL_FONT = '11px system-ui, -apple-system, "Segoe UI", sans-serif'
const LABEL_FONT_BOLD =
  '600 12px system-ui, -apple-system, "Segoe UI", sans-serif'
const MAX_LABELS = 220

/**
 * Force-directed node-link view on a canvas. It only ever holds the subgraph
 * currently on screen; the full dataset stays in the CSR `Graph`.
 */
export class ForceView {
  private ctx: CanvasRenderingContext2D
  private sim: Simulation<SimNode, SimLink>
  private nodes: SimNode[] = []
  private links: SimLink[] = []
  private byId = new Map<number, SimNode>()
  private adj = new Map<number, Set<number>>()
  private transform: ZoomTransform = zoomIdentity
  private zoomBehavior: ZoomBehavior<HTMLCanvasElement, unknown>
  private hover: SimNode | null = null
  private highlight: Highlight = {
    selected: null,
    a: null,
    b: null,
    pathNodes: new Set(),
    pathEdges: new Set(),
  }
  private width = 1
  private height = 1
  private dpr = 1
  private frame = 0
  private autoFit = true
  private theme: Theme
  private resizeObserver: ResizeObserver
  private schemeQuery = window.matchMedia('(prefers-color-scheme: dark)')
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private dragging: { node: SimNode; dx: number; dy: number } | null = null
  /** A camera move in progress: gliding to a node, then staying on it while the layout is still moving. */
  private travel: {
    node: SimNode
    fromX: number
    fromY: number
    start: number
    duration: number
  } | null = null
  private travelFrame = 0
  private down: {
    x: number
    y: number
    node: SimNode | null
    moved: boolean
  } | null = null
  private onScheme = () => {
    this.theme = this.readTheme()
    this.requestDraw()
  }

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: ForceViewOptions,
  ) {
    this.ctx = canvas.getContext('2d')!
    this.theme = this.readTheme()
    this.schemeQuery.addEventListener('change', this.onScheme)

    this.sim = forceSimulation<SimNode, SimLink>()
      // Settle in roughly two seconds rather than d3's default five.
      .alphaDecay(0.045)
      .velocityDecay(0.35)
      .force(
        'link',
        forceLink<SimNode, SimLink>()
          .id((d) => d.id)
          .distance((l) => 34 + l.source.r + l.target.r),
      )
      .force(
        'charge',
        forceManyBody<SimNode>()
          .strength((d) => (-90 - d.r * 10) * (d.anchor ? 6 : 1))
          .distanceMax(700),
      )
      .force(
        'collide',
        forceCollide<SimNode>((d) => d.r + 7),
      )
      .force('x', forceX<SimNode>(0).strength(0.035))
      .force('y', forceY<SimNode>(0).strength(0.035))
      .on('tick', () => {
        if (this.autoFit) this.fit(0.18)
        this.requestDraw()
      })
      .stop()

    this.zoomBehavior = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.05, 8])
      // Leave presses on a node to the node-drag handling below.
      .filter((event: Event) => {
        if (event.type === 'wheel') return true
        if (event.type === 'dblclick') return false
        const p = pointOf(event, this.canvas)
        return !p || !this.pick(p[0], p[1])
      })
      .on('zoom', (event) => {
        this.transform = event.transform
        // Panning or zooming by hand takes the camera back from any automatic move.
        if (event.sourceEvent) {
          this.autoFit = false
          this.travel = null
        }
        this.requestDraw()
      })
    select(canvas).call(this.zoomBehavior)

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerUp)
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    canvas.addEventListener('dblclick', this.onDblClick)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas.parentElement!)
    this.resize()
  }

  destroy(): void {
    this.travel = null
    cancelAnimationFrame(this.travelFrame)
    this.sim.stop()
    this.resizeObserver.disconnect()
    this.schemeQuery.removeEventListener('change', this.onScheme)
    cancelAnimationFrame(this.frame)
    select(this.canvas).on('.zoom', null)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerUp)
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.canvas.removeEventListener('dblclick', this.onDblClick)
  }

  /**
   * Replace the visible subgraph. Nodes that stay keep their positions; new
   * ones appear next to a node they are linked to, so expansion grows outward.
   */
  setData(
    nodes: ViewNode[],
    links: [number, number][],
    opts: { refit?: boolean } = {},
  ): void {
    const previous = this.byId
    this.byId = new Map()
    this.adj = new Map()
    for (const [a, b] of links) {
      if (!this.adj.has(a)) this.adj.set(a, new Set())
      if (!this.adj.has(b)) this.adj.set(b, new Set())
      this.adj.get(a)!.add(b)
      this.adj.get(b)!.add(a)
    }
    const fresh: SimNode[] = []
    let anchorsChanged = false
    this.nodes = []
    for (const spec of nodes) {
      const old = previous.get(spec.id)
      if (old && Boolean(old.anchor) !== Boolean(spec.anchor))
        anchorsChanged = true
      const node: SimNode = old
        ? Object.assign(old, spec)
        : { ...spec, x: NaN, y: NaN }
      if (old && old.label !== spec.label) node.textWidth = undefined
      if (!old) fresh.push(node)
      this.byId.set(spec.id, node)
      this.nodes.push(node)
    }
    for (const node of fresh) {
      let anchor: SimNode | undefined
      for (const other of this.adj.get(node.id) ?? []) {
        const candidate = this.byId.get(other)
        if (candidate && !Number.isNaN(candidate.x)) {
          anchor = candidate
          break
        }
      }
      const angle = Math.random() * Math.PI * 2
      const radius = anchor ? 30 + Math.random() * 30 : Math.random() * 60
      node.x = (anchor?.x ?? 0) + Math.cos(angle) * radius
      node.y = (anchor?.y ?? 0) + Math.sin(angle) * radius
    }
    this.links = links.map(([a, b]) => ({
      source: this.byId.get(a)!,
      target: this.byId.get(b)!,
      key: edgeKey(a, b),
    }))
    if (this.hover && !this.byId.has(this.hover.id)) this.hover = null

    this.sim.nodes(this.nodes)
    ;(
      this.sim.force('link') as ReturnType<typeof forceLink<SimNode, SimLink>>
    ).links(this.links)
    if (this.travel && this.byId.get(this.travel.node.id) !== this.travel.node)
      this.travel = null
    if (opts.refit || previous.size === 0) {
      this.autoFit = true
      this.travel = null
    }
    if (fresh.length > 0 || previous.size !== this.byId.size || anchorsChanged)
      this.sim.alpha(0.7).restart()
    this.requestDraw()
  }

  setHighlight(highlight: Highlight): void {
    this.highlight = highlight
    this.requestDraw()
  }

  /** Bring every node into view. `ease` < 1 moves only part of the way (used while the layout settles). */
  fit(ease = 1): void {
    if (this.nodes.length === 0) return
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const n of this.nodes) {
      minX = Math.min(minX, n.x - n.r)
      minY = Math.min(minY, n.y - n.r)
      maxX = Math.max(maxX, n.x + n.r)
      maxY = Math.max(maxY, n.y + n.r)
    }
    const pad = 56
    const w = Math.max(1, maxX - minX)
    const hgt = Math.max(1, maxY - minY)
    const k = Math.min(
      1.6,
      (this.width - pad * 2) / w,
      (this.height - pad * 2) / hgt,
    )
    const tx = this.width / 2 - k * (minX + w / 2)
    const ty = this.height / 2 - k * (minY + hgt / 2)
    const t = this.transform
    const next = zoomIdentity
      .translate(t.x + (tx - t.x) * ease, t.y + (ty - t.y) * ease)
      .scale(t.k + (Math.max(0.05, k) - t.k) * ease)
    select(this.canvas).call(this.zoomBehavior.transform, next)
  }

  refit(): void {
    this.autoFit = true
    this.travel = null
    this.fit()
  }

  /**
   * Glide the camera so that a node sits in the middle of the view, at the
   * current zoom. The destination is re-read every frame, so the camera stays
   * on the node while the layout is still settling (after an expansion, say).
   * Any pan, zoom or drag by hand ends it.
   */
  centerOn(id: number): void {
    const node = this.byId.get(id)
    if (!node) return
    this.autoFit = false
    // Already on its way there (the second click of a double-click): keep going.
    if (this.travel?.node === node) return
    // The node is about to leave the pointer, so whatever was hovered no longer is.
    if (this.hover) {
      this.hover = null
      this.canvas.style.cursor = ''
    }
    this.opts.onHover(null, 0, 0)
    const t = this.transform
    const distance = Math.hypot(
      t.applyX(node.x) - this.width / 2,
      t.applyY(node.y) - this.height / 2,
    )
    // Longer trips take longer, within limits; no animation for people who have asked for less motion.
    const duration = this.reducedMotion.matches
      ? 0
      : Math.min(900, 320 + distance * 0.9)
    this.travel = {
      node,
      fromX: t.x,
      fromY: t.y,
      start: performance.now(),
      duration,
    }
    cancelAnimationFrame(this.travelFrame)
    this.stepTravel()
  }

  private stepTravel = (): void => {
    const travel = this.travel
    if (!travel) return
    const elapsed = performance.now() - travel.start
    const progress =
      travel.duration > 0 ? Math.min(1, elapsed / travel.duration) : 1
    const eased = glide(progress)
    const k = this.transform.k
    const toX = this.width / 2 - k * travel.node.x
    const toY = this.height / 2 - k * travel.node.y
    const next = zoomIdentity
      .translate(
        travel.fromX + (toX - travel.fromX) * eased,
        travel.fromY + (toY - travel.fromY) * eased,
      )
      .scale(k)
    select(this.canvas).call(this.zoomBehavior.transform, next)
    if (progress < 1 || this.sim.alpha() > this.sim.alphaMin()) {
      this.travelFrame = requestAnimationFrame(this.stepTravel)
    } else {
      this.travel = null
    }
  }

  /** Where a node currently is on screen (for tests and screenshots). */
  screenPosition(id: number): [number, number] | null {
    const node = this.byId.get(id)
    return node
      ? [this.transform.applyX(node.x), this.transform.applyY(node.y)]
      : null
  }

  // ---------------------------------------------------------------- input

  private pick(sx: number, sy: number): SimNode | null {
    const [wx, wy] = this.transform.invert([sx, sy])
    const slack = 8 / this.transform.k
    let best: SimNode | null = null
    let bestDist = Infinity
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - wx, n.y - wy)
      if (d <= n.r + slack && d - n.r < bestDist) {
        best = n
        bestDist = d - n.r
      }
    }
    return best
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    const [sx, sy] = pointOf(event, this.canvas)!
    const node = this.pick(sx, sy)
    this.down = { x: sx, y: sy, node, moved: false }
    if (node) {
      const [wx, wy] = this.transform.invert([sx, sy])
      this.dragging = { node, dx: node.x - wx, dy: node.y - wy }
      this.canvas.setPointerCapture(event.pointerId)
    }
  }

  private onPointerMove = (event: PointerEvent) => {
    const [sx, sy] = pointOf(event, this.canvas)!
    if (this.down && Math.hypot(sx - this.down.x, sy - this.down.y) > 4)
      this.down.moved = true
    if (this.dragging && this.down?.moved) {
      const [wx, wy] = this.transform.invert([sx, sy])
      const { node, dx, dy } = this.dragging
      node.fx = wx + dx
      node.fy = wy + dy
      this.autoFit = false
      // The camera must not chase a node that is being dragged.
      this.travel = null
      this.sim.alphaTarget(0.25).restart()
      return
    }
    if (this.down) return
    const node = this.pick(sx, sy)
    if (node !== this.hover) {
      this.hover = node
      this.canvas.style.cursor = node ? 'pointer' : ''
      this.requestDraw()
    }
    this.opts.onHover(node ? node.id : null, event.clientX, event.clientY)
  }

  private onPointerUp = (event: PointerEvent) => {
    const down = this.down
    this.down = null
    if (this.dragging) {
      const { node } = this.dragging
      node.fx = null
      node.fy = null
      this.dragging = null
      this.sim.alphaTarget(0)
      if (this.canvas.hasPointerCapture(event.pointerId))
        this.canvas.releasePointerCapture(event.pointerId)
    }
    if (down && !down.moved && event.type === 'pointerup')
      this.opts.onClick(down.node ? down.node.id : null)
  }

  private onPointerLeave = () => {
    if (this.hover) {
      this.hover = null
      this.requestDraw()
    }
    this.opts.onHover(null, 0, 0)
  }

  private onDblClick = (event: MouseEvent) => {
    const [sx, sy] = pointOf(event, this.canvas)!
    const node = this.pick(sx, sy)
    if (node) this.opts.onDblClick(node.id)
  }

  // -------------------------------------------------------------- drawing

  private readTheme(): Theme {
    const css = getComputedStyle(this.canvas)
    const v = (name: string) => css.getPropertyValue(name).trim()
    return {
      surface: v('--surface-1'),
      text: v('--text-primary'),
      textSecondary: v('--text-secondary'),
      link: v('--axis'),
      kinds: this.opts.colorVars.map(v),
    }
  }

  private resize(): void {
    const box = this.canvas.parentElement!.getBoundingClientRect()
    this.width = Math.max(1, box.width)
    this.height = Math.max(1, box.height)
    this.dpr = window.devicePixelRatio || 1
    this.canvas.width = Math.round(this.width * this.dpr)
    this.canvas.height = Math.round(this.height * this.dpr)
    this.canvas.style.width = `${this.width}px`
    this.canvas.style.height = `${this.height}px`
    if (this.autoFit) this.fit()
    this.draw()
  }

  private requestDraw(): void {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.draw()
    })
  }

  private tracePath(n: SimNode, grow = 0): void {
    const { ctx } = this
    const r = n.r + grow
    const shape = this.opts.shapes[n.kind] ?? 'circle'
    ctx.beginPath()
    if (shape === 'circle') {
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2)
    } else if (shape === 'diamond') {
      const d = r * 1.18
      ctx.moveTo(n.x, n.y - d)
      ctx.lineTo(n.x + d, n.y)
      ctx.lineTo(n.x, n.y + d)
      ctx.lineTo(n.x - d, n.y)
      ctx.closePath()
    } else {
      const s = r * 0.9
      ctx.roundRect(n.x - s, n.y - s, s * 2, s * 2, Math.min(3, s / 3))
    }
  }

  private draw(): void {
    const {
      ctx,
      width,
      height,
      dpr,
      transform: t,
      theme,
      highlight,
      hover,
    } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (this.nodes.length === 0) return
    const hoverAdj = hover
      ? (this.adj.get(hover.id) ?? new Set<number>())
      : null
    const lit = (n: SimNode) => !hover || n === hover || hoverAdj!.has(n.id)
    const px = 1 / t.k

    ctx.save()
    ctx.translate(t.x, t.y)
    ctx.scale(t.k, t.k)
    ctx.lineCap = 'round'

    // Links: ordinary first, then the hovered node's, then the route on top.
    ctx.strokeStyle = theme.link
    ctx.lineWidth = px
    ctx.globalAlpha = hover ? 0.3 : 0.75
    ctx.beginPath()
    for (const l of this.links) {
      if (highlight.pathEdges.has(l.key)) continue
      if (hover && (l.source === hover || l.target === hover)) continue
      ctx.moveTo(l.source.x, l.source.y)
      ctx.lineTo(l.target.x, l.target.y)
    }
    ctx.stroke()
    if (hover) {
      ctx.strokeStyle = theme.textSecondary
      ctx.lineWidth = 1.5 * px
      ctx.globalAlpha = 0.9
      ctx.beginPath()
      for (const l of this.links) {
        if (l.source !== hover && l.target !== hover) continue
        ctx.moveTo(l.source.x, l.source.y)
        ctx.lineTo(l.target.x, l.target.y)
      }
      ctx.stroke()
    }
    if (highlight.pathEdges.size > 0) {
      ctx.strokeStyle = theme.text
      ctx.lineWidth = Math.max(3 * px, 2.5)
      ctx.globalAlpha = hover ? 0.5 : 1
      ctx.beginPath()
      for (const l of this.links) {
        if (!highlight.pathEdges.has(l.key)) continue
        ctx.moveTo(l.source.x, l.source.y)
        ctx.lineTo(l.target.x, l.target.y)
      }
      ctx.stroke()
    }

    // Nodes, each with a surface-coloured ring so overlapping marks stay separable.
    for (const n of this.nodes) {
      ctx.globalAlpha = lit(n) ? 1 : 0.22
      this.tracePath(n)
      ctx.fillStyle = theme.kinds[n.kind] ?? theme.textSecondary
      ctx.fill()
      ctx.lineWidth = 2 * px
      ctx.strokeStyle = theme.surface
      ctx.stroke()
      const onPath = highlight.pathNodes.has(n.id)
      if (onPath || n.id === highlight.selected) {
        this.tracePath(n, 2.5 * px + (n.id === highlight.selected ? 1.5 : 0))
        ctx.lineWidth = (n.id === highlight.selected ? 2.5 : 2) * px
        ctx.strokeStyle = theme.text
        ctx.stroke()
      }
    }
    ctx.restore()
    ctx.globalAlpha = 1

    this.drawBadge(highlight.a, 'A')
    this.drawBadge(highlight.b, 'B')
    this.drawLabels(lit)
  }

  private drawBadge(id: number | null, letter: string): void {
    const node = id === null ? undefined : this.byId.get(id)
    if (!node) return
    const { ctx, transform: t, theme } = this
    const x = t.applyX(node.x) + node.r * t.k * 0.8 + 6
    const y = t.applyY(node.y) - node.r * t.k * 0.8 - 6
    ctx.beginPath()
    ctx.arc(x, y, 9, 0, Math.PI * 2)
    ctx.fillStyle = theme.text
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = theme.surface
    ctx.stroke()
    ctx.fillStyle = theme.surface
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(letter, x, y + 0.5)
  }

  /** Labels in screen space, most important first, skipping any that would overlap one already drawn. */
  private drawLabels(lit: (n: SimNode) => boolean): void {
    const { ctx, transform: t, theme, highlight, hover } = this
    const rank = (n: SimNode): number => {
      if (n === hover) return 0
      if (
        n.id === highlight.selected ||
        n.id === highlight.a ||
        n.id === highlight.b
      )
        return 1
      if (highlight.pathNodes.has(n.id)) return 2
      if (hover && lit(n)) return 3
      if (n.expanded) return 4
      return 5
    }
    const ordered = this.nodes
      .map((n) => ({ n, rank: rank(n) }))
      .sort((p, q) => p.rank - q.rank || q.n.r - p.n.r)
    const placed: [number, number, number, number][] = []
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    let drawn = 0
    for (const { n, rank: priority } of ordered) {
      if (drawn >= MAX_LABELS) break
      if (hover && !lit(n)) continue
      // When zoomed far out, only label what matters.
      if (priority === 5 && n.r * t.k < 4.5) continue
      const sx = t.applyX(n.x)
      const reach =
        n.r * t.k * (this.opts.shapes[n.kind] === 'diamond' ? 1.18 : 1) + 3
      const cy = t.applyY(n.y)
      if (sx < -80 || sx > this.width + 80 || cy < -40 || cy > this.height + 40)
        continue
      const bold = priority <= 4
      ctx.font = bold ? LABEL_FONT_BOLD : LABEL_FONT
      const text =
        !bold && n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label
      const w = ctx.measureText(text).width
      const boxAt = (top: number): [number, number, number, number] => [
        sx - w / 2 - 2,
        top - 1,
        sx + w / 2 + 2,
        top + 14,
      ]
      const clashes = (box: [number, number, number, number]) =>
        placed.some(
          (p) =>
            box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1],
        )
      // Below the node if there is room, otherwise above it. Endpoints and the selection are always labelled.
      let sy = cy + reach
      let box = boxAt(sy)
      if (clashes(box)) {
        const above = boxAt(cy - reach - 13)
        if (!clashes(above)) {
          sy = cy - reach - 13
          box = above
        } else if (priority > 1) continue
      }
      placed.push(box)
      ctx.lineWidth = 4
      ctx.strokeStyle = theme.surface
      ctx.strokeText(text, sx, sy)
      ctx.fillStyle = bold ? theme.text : theme.textSecondary
      ctx.fillText(text, sx, sy)
      drawn++
    }
  }
}

/** Progress curve of a camera move: quick to get going, slow to arrive. */
function glide(t: number): number {
  const u = Math.pow(t, 0.7)
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
}

function pointOf(
  event: Event,
  canvas: HTMLCanvasElement,
): [number, number] | null {
  const { touches, changedTouches } = event as Partial<TouchEvent>
  const source: Partial<Touch | MouseEvent> =
    touches?.item(0) ?? changedTouches?.item(0) ?? event
  if (source.clientX === undefined || source.clientY === undefined) return null
  const box = canvas.getBoundingClientRect()
  return [source.clientX - box.left, source.clientY - box.top]
}
