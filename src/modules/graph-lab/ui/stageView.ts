import { select } from 'd3-selection'
import { zoom, zoomIdentity, zoomTransform } from 'd3-zoom'
import type { D3ZoomEvent, ZoomBehavior } from 'd3-zoom'
import type { Graph } from '../core/graph'
import { lookOf } from '../kinds'
import type { FocusScene, Sector } from '../scene'
import { clear, fmt, h } from './dom'
import { layoutFocus, layoutRoutes } from './layout'
import type { Box, Size } from './layout'

export interface RouteScene {
  a: number
  b: number
  routes: number[][]
  active: number
}

export interface StageHandlers {
  /** A node was chosen, by click or keyboard. */
  onTravel: (v: number) => void
  /** A sector heading was clicked: show the next page of it. */
  onMore: (sector: Sector) => void
}

type Role = 'focus' | 'near' | 'ghost'

/** What a node looks like at one moment of the animation. */
interface Pose {
  x: number
  y: number
  scale: number
  opacity: number
}

interface Actor {
  el: HTMLElement
  role: Role
  box: Box
  now: Pose
  from: Pose
  to: Pose
  /** Start of this node's own movement, as a share of the whole transition. */
  delay: number
  leaving: boolean
}

type LinkStyle =
  'spoke' | 'beside' | 'chord' | 'hint' | 'hint shared' | 'route' | 'route-alt'

interface Wire {
  path: SVGPathElement
  a: number
  b: number
  style: LinkStyle
  /** Heading the link is bundled through. */
  hub: string | null
  leaving: boolean
}

const TRAVEL_MS = 760
/** Room for the name under a card, up to two lines. */
const CAPTION = 28
const SVG = 'http://www.w3.org/2000/svg'
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/**
 * Draws a scene: one node in the middle, everything connected to it around it,
 * and the next steps beyond, faintly. Going from one scene to the next, nodes
 * that appear in both glide to their new place, new ones grow out of the node
 * that was clicked, and the rest fade away.
 *
 * Nodes are HTML, links are SVG, and both live in one "world" that pans and zooms.
 */
export class StageView {
  readonly root: HTMLElement
  private world = h('div', { class: 'world' })
  private wires = document.createElementNS(SVG, 'svg')
  /** Details of the node under the pointer. */
  private preview = h('aside', { class: 'preview', hidden: true })
  private actors = new Map<number, Actor>()
  private links = new Map<string, Wire>()
  private hubs = new Map<string, { el: HTMLElement; box: Box }>()
  private scene: FocusScene | null = null
  private routes: RouteScene | null = null
  private frame = 0
  private startedAt = 0
  private hovered: number | null = null
  private zoom: ZoomBehavior<HTMLElement, unknown>
  private resizer: ResizeObserver
  private text = document.createElement('canvas').getContext('2d')!
  private calm = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(
    private g: Graph,
    private handlers: StageHandlers,
  ) {
    this.wires.classList.add('wires')
    this.world.append(this.wires)
    this.root = h(
      'div',
      { class: 'graph-stage' },
      this.world,
      h(
        'button',
        {
          type: 'button',
          class: 'reset-zoom',
          onClick: () => this.animate(300),
        },
        'Reset zoom',
      ),
      this.preview,
    )
    this.zoom = zoom<HTMLElement, unknown>()
      .scaleExtent([0.5, 4])
      .on('zoom', (event: D3ZoomEvent<HTMLElement, unknown>) => {
        const { x, y, k } = event.transform
        this.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`
        this.root.classList.toggle('zoomed', k !== 1 || x !== 0 || y !== 0)
      })
    select(this.root).call(this.zoom).on('dblclick.zoom', null)
    this.root.addEventListener('pointerleave', () => this.hover(null))
    this.resizer = new ResizeObserver(() => this.redraw())
    this.resizer.observe(this.root)
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.resizer.disconnect()
    this.root.remove()
  }

  get size(): Size {
    return { w: this.root.clientWidth, h: this.root.clientHeight }
  }

  showFocus(scene: FocusScene): void {
    this.scene = scene
    this.routes = null
    this.root.dataset.kind = lookOf(this.g.kindOf(scene.focus).id).cls
    this.root.classList.remove('routing')
    this.drawFocus(TRAVEL_MS)
  }

  showRoutes(scene: RouteScene): void {
    this.routes = scene
    this.scene = null
    this.root.dataset.kind = ''
    this.root.classList.add('routing')
    this.drawRoutes(TRAVEL_MS)
  }

  private redraw(): void {
    if (this.scene) this.drawFocus(0)
    else if (this.routes) this.drawRoutes(0)
  }

  // ---------------------------------------------------------------- scenes
  private drawFocus(duration: number): void {
    const { scene, g, size } = this
    if (!scene || size.w === 0) return
    const small = isSmall(size)
    this.root.classList.toggle('small', small)
    const layout = layoutFocus(scene, size, (kind) => g.kinds[kind].id, {
      focus: this.measure(scene.focus, 'focus', small),
      near: (v) => this.measure(v, 'near', small),
      ghost: (v) => this.measure(v, 'ghost', small),
      hub: (sector) => ({
        w: this.width(this.hubText(sector), '600 11px', 220) + 30,
        h: 22,
      }),
      isPicture: (kind) => lookOf(g.kinds[kind].id).shape === 'card',
    })

    const cast = new Map<number, { role: Role; box: Box }>()
    cast.set(scene.focus, { role: 'focus', box: layout.focus })
    for (const [v, box] of layout.near) cast.set(v, { role: 'near', box })
    for (const [v, box] of layout.ghosts) cast.set(v, { role: 'ghost', box })
    this.recast(cast, scene.focus, duration)

    const wires: Omit<Wire, 'path' | 'leaving'>[] = []
    for (const ghost of scene.ghosts) {
      if (!layout.ghosts.has(ghost.node)) continue
      ghost.from.forEach((u, i) =>
        wires.push({
          a: u,
          b: ghost.node,
          style: i === 0 ? 'hint' : 'hint shared',
          hub: null,
        }),
      )
    }
    for (const [a, b] of scene.chords)
      wires.push({ a, b, style: 'chord', hub: null })
    for (const sector of scene.sectors) {
      const style = sector.group.relation === 'beside' ? 'beside' : 'spoke'
      for (const v of sector.shown)
        wires.push({ a: scene.focus, b: v, style, hub: sector.group.id })
    }
    this.rewire(wires)
    this.placeHubs(scene, layout.hubs)
    this.animate(duration)
  }

  private drawRoutes(duration: number): void {
    const { routes: scene, size } = this
    if (!scene || size.w === 0) return
    const small = isSmall(size)
    const boxes = layoutRoutes(scene.routes, scene.active, size, (v) =>
      this.measure(v, 'near', small),
    )
    const cast = new Map<number, { role: Role; box: Box }>()
    for (const [v, box] of boxes) cast.set(v, { role: 'near', box })
    this.recast(cast, null, duration)

    const chosen = new Set(scene.routes.at(scene.active))
    for (const [v, actor] of this.actors) {
      actor.el.classList.toggle('off-route', !chosen.has(v))
      delete actor.el.dataset.end
      if (v === scene.a) actor.el.dataset.end = 'A'
      else if (v === scene.b) actor.el.dataset.end = 'B'
    }
    const wires = new Map<string, Omit<Wire, 'path' | 'leaving'>>()
    scene.routes.forEach((route, r) => {
      for (let i = 1; i < route.length; i++) {
        const [a, b] = [route[i - 1], route[i]]
        const active = r === scene.active
        if (active || !wires.has(wireKey(a, b)))
          wires.set(wireKey(a, b), {
            a,
            b,
            style: active ? 'route' : 'route-alt',
            hub: null,
          })
      }
    })
    this.rewire([...wires.values()])
    this.placeHubs(null, new Map())
    this.animate(duration)
  }

  // ----------------------------------------------------------------- nodes
  /** Give every node in the new scene an element and a destination; send the others off. */
  private recast(
    cast: Map<number, { role: Role; box: Box }>,
    focus: number | null,
    duration: number,
  ): void {
    this.hover(null)
    // Where the new focus was a moment ago: new nodes come from there, old ones move away from it.
    const origin = focus === null ? undefined : this.actors.get(focus)?.now
    const { w, h: height } = this.size
    const travel = origin
      ? { x: w / 2 - origin.x, y: height / 2 - origin.y }
      : { x: 0, y: 0 }

    for (const [v, actor] of this.actors) {
      if (cast.has(v)) continue
      actor.leaving = true
      actor.el.classList.add('leaving')
      actor.from = { ...actor.now }
      actor.to = {
        x: actor.now.x + travel.x * 0.55,
        y: actor.now.y + travel.y * 0.55,
        scale: actor.now.scale * 0.7,
        opacity: 0,
      }
      actor.delay = 0
    }

    let order = 0
    for (const [v, { role, box }] of cast) {
      const old = this.actors.get(v)
      const to: Pose = { x: box.x, y: box.y, scale: 1, opacity: 1 }
      if (old && old.role === role && !old.leaving) {
        old.box = box
        fit(old.el, box)
        old.from = { ...old.now }
        old.to = to
        old.delay = 0
        old.el.classList.remove('off-route')
        delete old.el.dataset.end
        continue
      }
      const el = this.element(v, role, box)
      // Changing role swaps the element; scaling it to the old size hides the cut.
      const from: Pose = old
        ? {
            x: old.now.x,
            y: old.now.y,
            scale: (old.box.h * old.now.scale) / box.h,
            opacity: Math.max(0.35, old.now.opacity),
          }
        : {
            x: origin?.x ?? w / 2,
            y: origin?.y ?? height / 2,
            scale: 0.2,
            opacity: 0,
          }
      if (old) old.el.remove()
      const delay =
        old || duration === 0
          ? 0
          : role === 'ghost'
            ? 0.3
            : 0.06 + Math.min(0.2, order++ * 0.006)
      this.actors.set(v, {
        el,
        role,
        box,
        now: { ...from },
        from,
        to,
        delay,
        leaving: false,
      })
      this.world.append(el)
    }
  }

  private measure(v: number, role: Role, small: boolean): Size {
    const { g } = this
    const { shape } = lookOf(g.kindOf(v).id)
    const label = g.label[v]
    if (role === 'focus') {
      if (shape === 'card')
        return small ? { w: 100, h: 140 } : { w: 190, h: 265 }
      const text = this.width(
        label,
        `700 ${small ? 16 : 22}px`,
        small ? 150 : 300,
      )
      if (shape === 'hex')
        return {
          w: small ? Math.max(120, text + 56) : Math.max(220, text + 84),
          h: small ? 58 : 92,
        }
      return {
        w: small ? Math.max(84, text + 8) : Math.max(180, text + 20),
        h: small ? 118 : 210,
      }
    }
    if (role === 'near') {
      if (shape === 'card')
        return small
          ? { w: 58, h: 67 + CAPTION }
          : isMedium(this.size)
            ? { w: 72, h: 76 + CAPTION }
            : { w: 84, h: 89 + CAPTION }
      const max = shape === 'hex' ? 92 : 78
      const text = this.width(label, '600 13px', small ? max : 172)
      return shape === 'hex' ? { w: text + 36, h: 30 } : { w: text + 58, h: 36 }
    }
    if (shape === 'card') return { w: 22, h: 31 }
    return {
      w: this.width(label, '500 11px', 104) + (shape === 'hex' ? 22 : 30),
      h: 18,
    }
  }

  /** Width of a line of text, up to the point where it gets cut off. */
  private width(text: string, font: string, max: number): number {
    this.text.font = `${font} ${FONT}`
    return Math.ceil(Math.min(max, this.text.measureText(text).width + 1))
  }

  private element(v: number, role: Role, box: Box): HTMLElement {
    const { g } = this
    const kind = g.kindOf(v)
    const look = lookOf(kind.id)
    const label = g.label[v]
    const count = this.countLine(v)
    const el = h(
      role === 'focus' ? 'div' : 'button',
      {
        class: `node ${role} ${look.shape} ${look.cls}`,
        type: role === 'focus' ? null : 'button',
        // Hints are reachable by clicking on; tabbing through a hundred of them helps nobody.
        tabIndex: role === 'near' ? 0 : -1,
        'aria-label':
          role === 'focus' ? null : `${label}, ${kind.label.toLowerCase()}`,
        onClick: () => {
          if (role !== 'focus') this.handlers.onTravel(v)
        },
        onPointerenter: () => this.hover(v),
        onPointerleave: () => this.hover(null),
        onFocus: () => this.hover(v),
        onBlur: () => this.hover(null),
      },
      look.shape === 'hex' && hexagon(),
      look.shape === 'card' && [
        h(
          'span',
          { class: 'face' },
          h('span', { class: 'placeholder' }, label),
          picture(cardImage(g, v, role === 'focus' ? 'normal' : 'small')),
        ),
        role === 'near' && h('span', { class: 'name' }, label),
      ],
      look.shape === 'bubble' &&
        h(
          'span',
          { class: 'art' },
          picture(cardImage(g, g.cover?.[v] ?? -1, 'art_crop')),
        ),
      look.shape !== 'card' &&
        h(
          'span',
          { class: 'text' },
          h('span', { class: 'name' }, label),
          role === 'focus' && h('span', { class: 'sub' }, count),
        ),
    )
    el.dataset.node = String(v)
    fit(el, box)
    return el
  }

  private countLine(v: number): string {
    const { g } = this
    const kind = g.kindOf(v)
    const cards = g.kinds.findIndex((k) => k.id === 'card')
    let n = 0
    for (const u of g.neighbors(v)) if (g.kind[u] === cards) n++
    return `${kind.label} · ${fmt.format(n)} ${n === 1 ? 'card' : 'cards'}`
  }

  // -------------------------------------------------------------- headings
  private hubText(sector: Sector): string {
    const { group, shown } = sector
    // Rankings are cut off somewhere, so their length means nothing to a reader.
    return group.relation === 'beside' || group.nodes.length === shown.length
      ? group.title
      : `${group.title} ${fmt.format(group.nodes.length)}`
  }

  private placeHubs(scene: FocusScene | null, boxes: Map<string, Box>): void {
    for (const { el } of this.hubs.values()) el.remove()
    this.hubs.clear()
    for (const sector of scene?.sectors ?? []) {
      const { group, shown, start } = sector
      const box = boxes.get(group.id)
      if (!box) continue
      const more = group.nodes.length > shown.length
      const el = h(
        'button',
        {
          type: 'button',
          class: `hub ${lookOf(this.g.kinds[group.kind].id).cls}`,
          disabled: !more,
          title: more
            ? `Showing ${start + 1}–${start + shown.length}. Click for the next ones.`
            : null,
          onClick: () => this.handlers.onMore(sector),
        },
        this.hubText(sector),
        more && h('span', { class: 'more', 'aria-hidden': 'true' }, '›'),
      )
      el.style.transform = `translate(${box.x}px, ${box.y}px) translate(-50%, -50%)`
      this.world.append(el)
      this.hubs.set(group.id, { el, box })
    }
  }

  // ----------------------------------------------------------------- links
  private rewire(wanted: Omit<Wire, 'path' | 'leaving'>[]): void {
    const keep = new Set<string>()
    for (const wire of wanted) {
      const key = wireKey(wire.a, wire.b)
      if (keep.has(key)) continue
      keep.add(key)
      const kind = lookOf(this.g.kindOf(wire.b).id).cls
      const old = this.links.get(key)
      const path = old?.path ?? document.createElementNS(SVG, 'path')
      path.setAttribute('class', `wire ${wire.style} ${kind}`)
      if (old) path.style.removeProperty('opacity')
      else {
        path.style.opacity = '0'
        this.wires.append(path)
        // Next frame, so that the opacity set by the stylesheet fades in.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => path.style.removeProperty('opacity')),
        )
      }
      this.links.set(key, { ...wire, path, leaving: false })
    }
    for (const [key, wire] of this.links) {
      if (keep.has(key)) continue
      wire.leaving = true
      wire.path.style.opacity = '0'
    }
  }

  private draw(wire: Wire): void {
    const a = this.actors.get(wire.a)?.now
    const b = this.actors.get(wire.b)?.now
    if (!a || !b) return
    const { w, h: height } = this.size
    const cx = w / 2
    const cy = height / 2
    const hub = wire.hub === null ? undefined : this.hubs.get(wire.hub)?.box
    let d: string
    if (hub) {
      // Everything in a sector leaves the middle in one bundle and fans out after its heading.
      const mx = hub.x + (b.x - hub.x) * 0.35
      const my = hub.y + (b.y - hub.y) * 0.35
      d = `M${px(a.x)} ${px(a.y)}C${px(hub.x)} ${px(hub.y)} ${px(mx)} ${px(my)} ${px(b.x)} ${px(b.y)}`
    } else {
      const mx = (a.x + b.x) / 2
      const my = (a.y + b.y) / 2
      const bend =
        wire.style === 'chord' ? 0.4 : wire.style === 'hint shared' ? 0.25 : 0
      d = `M${px(a.x)} ${px(a.y)}Q${px(mx + (cx - mx) * bend)} ${px(my + (cy - my) * bend)} ${px(b.x)} ${px(b.y)}`
    }
    wire.path.setAttribute('d', d)
  }

  // ------------------------------------------------------------- animation
  private animate(duration: number): void {
    cancelAnimationFrame(this.frame)
    this.startedAt = performance.now()
    // Panning and zooming are undone along the way: every scene is laid out to fit.
    const { x, y, k } = zoomTransform(this.root)
    const unzoom = (t: number) => {
      if (x === 0 && y === 0 && k === 1) return
      const left = 1 - ease(t)
      this.zoom.transform(
        select(this.root),
        zoomIdentity.translate(x * left, y * left).scale(1 + (k - 1) * left),
      )
    }
    const length = this.calm.matches ? 0 : duration
    this.root.classList.toggle('moving', length > 0)
    const step = (time: number) => {
      const t = length === 0 ? 1 : Math.min(1, (time - this.startedAt) / length)
      this.pose(Math.max(0, t))
      unzoom(Math.max(0, t))
      if (t < 1) this.frame = requestAnimationFrame(step)
      else this.settle()
    }
    if (length === 0) step(this.startedAt)
    else this.frame = requestAnimationFrame(step)
  }

  private pose(t: number): void {
    for (const actor of this.actors.values()) {
      const e = ease(Math.max(0, (t - actor.delay) / (1 - actor.delay)))
      const { from, to, now, el } = actor
      now.x = from.x + (to.x - from.x) * e
      now.y = from.y + (to.y - from.y) * e
      now.scale = from.scale + (to.scale - from.scale) * e
      const opacity = from.opacity + (to.opacity - from.opacity) * e
      if (opacity !== now.opacity || t === 0 || t === 1)
        el.style.setProperty('--fade', opacity.toFixed(3))
      now.opacity = opacity
      el.style.transform = `translate(${px(now.x)}px, ${px(now.y)}px) translate(-50%, -50%) scale(${now.scale.toFixed(3)})`
    }
    for (const wire of this.links.values()) this.draw(wire)
  }

  private settle(): void {
    this.root.classList.remove('moving')
    for (const [v, actor] of this.actors) {
      if (!actor.leaving) continue
      actor.el.remove()
      this.actors.delete(v)
    }
    for (const [key, wire] of this.links) {
      if (!wire.leaving) continue
      wire.path.remove()
      this.links.delete(key)
    }
  }

  // ----------------------------------------------------------------- hover
  /** Bring one node's connections forward and let everything else recede. */
  hover(v: number | null): void {
    if (this.hovered === v) return
    this.hovered = v
    this.root.classList.toggle('hovering', v !== null)
    const lit = new Set<number>()
    if (v !== null) {
      lit.add(v)
      if (this.scene) lit.add(this.scene.focus)
    }
    const ghost = this.scene?.ghosts.find((x) => x.node === v)
    for (const wire of this.links.values()) {
      const touches = v !== null && (wire.a === v || wire.b === v)
      // For a hint, light the whole way: middle, ring node, hint.
      const onTheWay =
        ghost !== undefined &&
        wire.a === this.scene?.focus &&
        ghost.from.includes(wire.b)
      wire.path.classList.toggle('lit', touches || onTheWay)
      if (touches) {
        lit.add(wire.a)
        lit.add(wire.b)
      }
    }
    for (const [u, actor] of this.actors)
      actor.el.classList.toggle('lit', lit.has(u))
    const actor = v === null ? undefined : this.actors.get(v)
    this.preview.hidden = v === null || !actor || actor.role === 'focus'
    if (v !== null && actor && !this.preview.hidden) {
      this.fillPreview(v)
      // Docked on the far side, so that it never covers what it describes.
      const left = actor.now.x > this.size.w / 2
      this.preview.classList.toggle('left', left)
    }
  }

  private fillPreview(v: number): void {
    const { g } = this
    const cover = g.img?.[v] ? v : (g.cover?.[v] ?? -1)
    clear(this.preview)
    this.preview.append(
      h(
        'div',
        { class: `tip-head ${lookOf(g.kindOf(v).id).cls}` },
        h('strong', null, g.label[v]),
        h('span', { class: 'muted' }, this.countOrType(v)),
      ),
    )
    const info = g.info?.[v]
    if (info && g.kindOf(v).id !== 'card')
      this.preview.append(h('p', { class: 'info' }, info))
    // The whole card, so that the artist's name is on screen along with the picture.
    const image = cardImage(g, cover, 'normal')
    const shown = picture(image)
    if (shown) this.preview.append(shown)
  }

  private countOrType(v: number): string {
    const { g } = this
    return (g.kindOf(v).id === 'card' && g.info?.[v]) || this.countLine(v)
  }
}

/** Phone-sized: fewer and smaller nodes. */
export function isSmall(stage: Size): boolean {
  return Math.min(stage.w, stage.h) < 540
}

/** Tablet-sized. */
export function isMedium(stage: Size): boolean {
  return stage.w * stage.h < 600_000
}

export type ImageSize = 'small' | 'normal' | 'art_crop'

/** Scryfall serves every picture at several sizes under otherwise identical addresses. */
export function cardImage(
  g: Graph,
  v: number,
  imageSize: ImageSize,
): string | null {
  if (v < 0) return null
  return g.img?.[v]?.replace('/normal/', `/${imageSize}/`) ?? null
}

function picture(src: string | null): HTMLElement | null {
  if (!src) return null
  return h('img', {
    src,
    alt: '',
    draggable: false,
    decoding: 'async',
    onError: (e: Event) => (e.target as HTMLElement).remove(),
  })
}

/** Outline that stretches with the node while its points keep their angle (see .hex in the stylesheet). */
function hexagon(): HTMLElement {
  return h('span', { class: 'outline' })
}

function fit(el: HTMLElement, box: Size): void {
  el.style.width = `${box.w}px`
  el.style.height = `${box.h}px`
}

function wireKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
}

function px(value: number): string {
  return value.toFixed(1)
}
