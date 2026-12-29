import { select } from 'd3-selection'
import { zoom, zoomIdentity, zoomTransform } from 'd3-zoom'
import type { D3ZoomEvent, ZoomBehavior } from 'd3-zoom'
import { frameName } from '../colors'
import type { Colors } from '../colors'
import type { Connections } from '../connections'
import type { Graph } from '../core/graph'
import type { Facts } from '../facts'
import { lookOf } from '../kinds'
import type { FocusScene, Sector } from '../scene'
import { fmt, h } from './dom'
import { icon } from './icons'
import { cardImage, cardPicture, picture } from './images'
import { layoutFocus, layoutRoutes } from './layout'
import type { Box, Size } from './layout'
import { middle } from './middle'
import type { MiddleHandlers } from './middle'

export interface RouteScene {
  a: number
  b: number
  routes: number[][]
  active: number
}

export interface StageHandlers extends MiddleHandlers {
  /** A node was chosen, by click or keyboard. */
  onTravel: (v: number) => void
  /** A sector heading was clicked: show the next page of it. */
  onMore: (sector: Sector) => void
  /** The pointer or the keyboard is on a node, or on none any more. */
  onPoint: (v: number | null) => void
}

type Role = 'focus' | 'near' | 'ghost'

/** A node about to go on stage. */
interface Part {
  el: HTMLElement
  role: Role
  size: Size
}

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
  size: Size
  now: Pose
  from: Pose
  to: Pose
  leaving: boolean
}

type LinkStyle =
  'spoke' | 'chord' | 'hint' | 'hint shared' | 'route' | 'route-alt'

interface Wire {
  path: SVGPathElement
  a: number
  b: number
  style: LinkStyle
  /** Heading the link is bundled through. */
  hub: string | null
  /** Thickness; the stylesheet decides if left out. */
  width?: number
  leaving: boolean
}

const TRAVEL_MS = 420
/** How long the pointer rests on a card before it is shown at a readable size. */
const PEEK_MS = 320
const LEAVE_MS = 90
const PEEK: Size = { w: 250, h: 348 }
const SVG = 'http://www.w3.org/2000/svg'
const FONTS = ['800 15px "Alegreya Sans"', '500 15px "Alegreya Sans"']

/**
 * Draws a scene: one node in the middle, everything connected to it around it,
 * and the next steps beyond, faintly. Going from one scene to the next, nodes
 * that appear in both glide to their new place, new ones grow out of the node
 * that was clicked, and the rest fade away.
 *
 * Nodes are HTML, links are SVG, and both live in one "world" that pans and zooms.
 * The stylesheet decides how large a node is; it is measured before it is placed.
 */
export class StageView {
  readonly root: HTMLElement
  private world = h('div', { class: 'world' })
  private wires = document.createElementNS(SVG, 'svg')
  /** The card under the pointer, at a readable size. */
  private peek = h('div', { class: 'peek', hidden: true })
  private peekTimer = 0
  private leaveTimer = 0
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
  private calm = matchMedia('(prefers-reduced-motion: reduce)')

  private g: Graph

  constructor(
    private connections: Connections,
    private facts: Facts,
    private colors: Colors,
    private handlers: StageHandlers,
  ) {
    this.g = connections.g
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
      this.peek,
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
    // Names take a different width once the lettering is in.
    void Promise.all(FONTS.map((font) => document.fonts.load(font))).then(() =>
      this.redraw(),
    )
  }

  destroy(): void {
    clearTimeout(this.peekTimer)
    clearTimeout(this.leaveTimer)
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
    this.root.classList.remove('routing')
    this.drawFocus(TRAVEL_MS)
  }

  showRoutes(scene: RouteScene): void {
    this.routes = scene
    this.scene = null
    this.root.classList.add('routing')
    this.drawRoutes(TRAVEL_MS)
  }

  private redraw(): void {
    if (this.scene) this.drawFocus(0)
    else if (this.routes) this.drawRoutes(0)
  }

  // ---------------------------------------------------------------- scenes
  private drawFocus(duration: number): void {
    const { scene, g, facts, size } = this
    if (!scene || size.w === 0) return
    this.fit()
    const { focus } = scene
    const cast = new Map<number, { role: Role; figure?: string }>()
    cast.set(focus, { role: 'focus' })
    for (const { group, shown } of scene.sectors)
      for (const v of shown)
        cast.set(v, { role: 'near', figure: facts.figure(focus, group, v) })
    for (const { node } of scene.ghosts) cast.set(node, { role: 'ghost' })
    const parts = this.prepare(cast)
    this.makeHubs(scene)

    const room = (v: number, x: number, y: number) => {
      const { w, h: height } = parts.get(v)!.size
      return { w: w + x, h: height + y }
    }
    const layout = layoutFocus(scene, size, (kind) => g.kinds[kind].id, {
      focus: room(focus, 0, 0),
      near: (v) => room(v, 8, 6),
      ghost: (v) => room(v, 2, 2),
      hub: (sector) => {
        const { w, h: height } = this.hubs.get(sector.group.id)!.box
        return { w: w + 4, h: height + 4 }
      },
      isPicture: (kind) => lookOf(g.kinds[kind].id).picture,
    })
    this.recast(
      parts,
      new Map([[focus, layout.focus], ...layout.near, ...layout.ghosts]),
      focus,
    )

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
    for (const { group, shown } of scene.sectors)
      for (const v of shown)
        wires.push({
          a: focus,
          b: v,
          style: 'spoke',
          hub: group.id,
          width: 1 + 5 * facts.share(focus, group, v),
        })
    this.rewire(wires)
    this.placeHubs(layout.hubs)
    this.animate(duration)
  }

  private drawRoutes(duration: number): void {
    const { routes: scene, size } = this
    if (!scene || size.w === 0) return
    this.fit()
    const isPicture = (v: number) => lookOf(this.g.kindOf(v).id).picture
    const parts = this.prepare(
      new Map(
        scene.routes.flat().map((v) => [
          v,
          {
            role: 'near',
            figure: isPicture(v) ? '' : fmt.format(this.connections.cards(v)),
          },
        ]),
      ),
    )
    const boxes = layoutRoutes(scene.routes, scene.active, size, (v) => {
      const { w, h: height } = parts.get(v)!.size
      return { w: w + 8, h: height + 6 }
    })
    this.recast(parts, boxes, null)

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
    this.dropHubs()
    this.animate(duration)
  }

  /** Tells the stylesheet how much room there is. */
  private fit(): void {
    this.root.classList.toggle('small', isSmall(this.size))
    this.root.classList.toggle('medium', isMedium(this.size))
    this.root.classList.toggle('short', this.size.h < 560)
  }

  // ----------------------------------------------------------------- nodes
  /** An element for every node of the next scene, measured. Nodes that keep their role keep their element. */
  private prepare(
    cast: ReadonlyMap<number, { role: Role; figure?: string }>,
  ): Map<number, Part> {
    const parts = new Map<number, Part>()
    for (const [v, { role, figure }] of cast) {
      const old = this.actors.get(v)
      let el: HTMLElement
      if (old && old.role === role && !old.leaving) {
        el = old.el
        const shown = el.querySelector('.figure')
        if (shown) shown.textContent = figure ?? ''
      } else {
        el = this.element(v, role, figure)
        el.style.setProperty('--fade', '0')
        this.world.append(el)
      }
      parts.set(v, { el, role, size: { w: 0, h: 0 } })
    }
    // Read only after everything is in, so that the page is laid out once.
    for (const part of parts.values())
      part.size = { w: part.el.offsetWidth, h: part.el.offsetHeight }
    return parts
  }

  /** Give every node in the new scene its destination; send the others off. */
  private recast(
    parts: Map<number, Part>,
    boxes: ReadonlyMap<number, Box>,
    focus: number | null,
  ): void {
    this.hover(null)
    // Where the new focus was a moment ago: new nodes come from there, old ones move away from it.
    const origin = focus === null ? undefined : this.actors.get(focus)?.now
    const { w, h: height } = this.size
    const travel = origin
      ? { x: w / 2 - origin.x, y: height / 2 - origin.y }
      : { x: 0, y: 0 }

    // Hints that found no room.
    for (const [v, part] of parts) {
      if (boxes.has(v)) continue
      parts.delete(v)
      if (this.actors.get(v)?.el !== part.el) part.el.remove()
    }

    for (const [v, actor] of this.actors) {
      if (parts.has(v)) continue
      actor.leaving = true
      actor.el.classList.add('leaving')
      actor.from = { ...actor.now }
      actor.to = {
        x: actor.now.x + travel.x * 0.4,
        y: actor.now.y + travel.y * 0.4,
        scale: actor.now.scale,
        opacity: 0,
      }
    }

    for (const [v, { el, role, size }] of parts) {
      const old = this.actors.get(v)
      const { x, y } = boxes.get(v)!
      const to: Pose = { x, y, scale: 1, opacity: 1 }
      if (old && old.el === el) {
        old.size = size
        old.from = { ...old.now }
        old.to = to
        el.classList.remove('off-route')
        delete el.dataset.end
        continue
      }
      // Changing role swaps the element; scaling it to the old size hides the cut.
      const from: Pose = old
        ? {
            x: old.now.x,
            y: old.now.y,
            scale: Math.min(1.6, (old.size.h * old.now.scale) / size.h),
            opacity: Math.max(0.35, old.now.opacity),
          }
        : {
            x: origin?.x ?? w / 2,
            y: origin?.y ?? height / 2,
            scale: 0.6,
            opacity: 0,
          }
      if (old) old.el.remove()
      this.actors.set(v, {
        el,
        role,
        size,
        now: { ...from },
        from,
        to,
        leaving: false,
      })
    }
  }

  private element(v: number, role: Role, figure?: string): HTMLElement {
    const { g } = this
    const kind = g.kindOf(v)
    const look = lookOf(kind.id)
    const frame = this.colors.frame(v)
    const shape = `node ${role} ${look.picture ? 'card' : 'tag'}`
    if (role === 'focus') {
      const el = h(
        'div',
        { class: shape },
        middle(v, this.connections, this.facts, this.colors, this.handlers),
      )
      el.dataset.node = String(v)
      el.dataset.frame = frame
      return el
    }
    const name = h('span', { class: 'name' }, g.label[v])
    const number = role === 'near' && h('span', { class: 'figure' }, figure)
    const el = h(
      'button',
      {
        class: shape,
        type: 'button',
        // Hints are reachable by clicking on; tabbing through dozens of them helps nobody.
        tabIndex: role === 'near' ? 0 : -1,
        'aria-label': [g.label[v], kind.label.toLowerCase(), frameName(frame)]
          .filter(Boolean)
          .join(', '),
        onClick: () => this.handlers.onTravel(v),
        onFocus: () => this.hover(v),
        onBlur: () => this.leave(),
        onPointerenter: (e: PointerEvent) => {
          this.hover(v)
          if (e.pointerType === 'mouse') this.showPeek(v)
        },
        onPointerleave: () => this.leave(),
      },
      look.picture
        ? [
            h(
              'span',
              { class: 'face' },
              cardPicture(g, v, role === 'near' ? '86px' : '27px'),
            ),
            role === 'near' && name,
            number,
          ]
        : [icon(look.icon), name, number],
    )
    el.dataset.node = String(v)
    el.dataset.frame = frame
    return el
  }

  // -------------------------------------------------------------- headings
  private dropHubs(): void {
    for (const { el } of this.hubs.values()) el.remove()
    this.hubs.clear()
  }

  private makeHubs(scene: FocusScene): void {
    // Paging with the keyboard replaces the heading that was pressed; keep hold of it.
    const held = [...this.hubs].find(
      ([, { el }]) => el === document.activeElement,
    )?.[0]
    this.dropHubs()
    for (const sector of scene.sectors) {
      const { group, shown, start } = sector
      const more = group.nodes.length > shown.length
      const el = h(
        'button',
        {
          type: 'button',
          class: 'hub',
          disabled: !more,
          title: more
            ? `${start + 1}–${start + shown.length} of ${fmt.format(group.nodes.length)}. Click for the next ones.`
            : null,
          onClick: () => this.handlers.onMore(sector),
        },
        group.title,
        h('span', { class: 'unit' }, this.facts.unit(scene.focus, group)),
        more && h('span', { class: 'more', 'aria-hidden': 'true' }, '›'),
      )
      this.world.append(el)
      this.hubs.set(group.id, { el, box: { x: 0, y: 0, w: 0, h: 0 } })
      if (group.id === held) el.focus({ preventScroll: true })
    }
    for (const { el, box } of this.hubs.values()) {
      box.w = el.offsetWidth
      box.h = el.offsetHeight
    }
  }

  private placeHubs(boxes: ReadonlyMap<string, Box>): void {
    for (const [id, { el, box }] of this.hubs) {
      const { x, y } = boxes.get(id)!
      box.x = x
      box.y = y
      el.style.transform = `translate(${Math.round(x - box.w / 2)}px, ${Math.round(y - box.h / 2)}px)`
    }
  }

  // ----------------------------------------------------------------- links
  private rewire(wanted: Omit<Wire, 'path' | 'leaving'>[]): void {
    const keep = new Set<string>()
    for (const wire of wanted) {
      const key = wireKey(wire.a, wire.b)
      if (keep.has(key)) continue
      keep.add(key)
      const frame = this.colors.frame(wire.b)
      const old = this.links.get(key)
      const path = old?.path ?? document.createElementNS(SVG, 'path')
      path.setAttribute('class', `wire ${wire.style}`)
      // A line has room for one colour: two are drawn in gold, like the plates of such cards.
      path.dataset.frame = frame.length > 1 ? 'M' : frame
      path.style.strokeWidth = wire.width ? wire.width.toFixed(1) : ''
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
        wire.style === 'chord' ? 0.4 : wire.style === 'hint shared' ? 0.2 : 0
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
    const e = ease(t)
    for (const { from, to, now, el, size } of this.actors.values()) {
      now.x = from.x + (to.x - from.x) * e
      now.y = from.y + (to.y - from.y) * e
      now.scale = from.scale + (to.scale - from.scale) * e
      const opacity = from.opacity + (to.opacity - from.opacity) * e
      if (opacity !== now.opacity || t === 0 || t === 1)
        el.style.setProperty('--fade', opacity.toFixed(3))
      now.opacity = opacity
      const x = now.x - size.w / 2
      const y = now.y - size.h / 2
      // Whole pixels at rest, or the lettering comes out blurred.
      el.style.transform =
        t === 1
          ? `translate(${Math.round(x)}px, ${Math.round(y)}px)`
          : `translate(${px(x)}px, ${px(y)}px) scale(${now.scale.toFixed(3)})`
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
  /**
   * Light up one node's connections. Pointing at something must never move or
   * resize anything, nor touch what it is not connected to: either one flickers
   * as the pointer crosses the stage.
   */
  hover(v: number | null): void {
    clearTimeout(this.leaveTimer)
    if (this.hovered === v) return
    this.hovered = v
    this.hidePeek()
    this.handlers.onPoint(v)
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
  }

  /** The pointer left a node. Waits a moment, so that crossing the gap to the next one is a single change. */
  leave(): void {
    clearTimeout(this.leaveTimer)
    this.leaveTimer = window.setTimeout(() => this.hover(null), LEAVE_MS)
  }

  /** Show the card under the pointer next to itself; an art tag shows the card it is best seen on. */
  private showPeek(v: number): void {
    const { g } = this
    const card = g.img?.[v] ? v : g.kindOf(v).id === 'atag' ? g.cover?.[v] : -1
    const image = picture(cardImage(g, card ?? -1, 'normal'))
    if (!image) return
    this.peekTimer = window.setTimeout(() => {
      const el = this.actors.get(v)?.el
      if (!el) return
      const { w, h: height } = this.size
      const stage = this.root.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      const right = box.right - stage.left + 10
      const left = box.left - stage.left - PEEK.w - 10
      const x = right + PEEK.w + 6 < w ? right : left
      const y = box.top - stage.top + box.height / 2 - PEEK.h / 2
      this.peek.style.left = `${Math.max(6, x)}px`
      this.peek.style.top = `${Math.max(6, Math.min(height - PEEK.h - 6, y))}px`
      this.peek.replaceChildren(image)
      this.peek.hidden = false
    }, PEEK_MS)
  }

  private hidePeek(): void {
    clearTimeout(this.peekTimer)
    this.peek.hidden = true
  }
}

/** Phone-sized: fewer and smaller nodes. */
export function isSmall(stage: Size): boolean {
  return stage.w < 700 || stage.h < 440
}

/** Tablet-sized. */
export function isMedium(stage: Size): boolean {
  return stage.w < 1080 || stage.h < 660
}

function wireKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`
}

/** Quick to start, slow to arrive. */
function ease(t: number): number {
  return 1 - (1 - t) ** 3
}

function px(value: number): string {
  return value.toFixed(1)
}
