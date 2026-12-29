import { Colors } from './colors'
import { Connections } from './connections'
import type { Group } from './connections'
import type { Graph } from './core/graph'
import { PathFinder } from './core/paths'
import type { Metric, PathOptions, PathResult } from './core/paths'
import { Similarity, jaccard, sharedNeighbors } from './core/similarity'
import { Facts } from './facts'
import type { Phrase } from './facts'
import { lookOf } from './kinds'
import { buildScene } from './scene'
import type { Budget } from './scene'
import { add, clear, fmt, h } from './ui/dom'
import { icon } from './ui/icons'
import { createSearchBox } from './ui/search'
import { StageView, isMedium, isSmall } from './ui/stageView'

/**
 * What the page address remembers. Nodes are written `<kind>:<key>`, e.g.
 * `otag:mana-rock`. Anything left out is at its default.
 */
export interface ExplorerSearch {
  /** The node in the middle. */
  sel?: string
  view?: 'distance'
  a?: string
  b?: string
  metric?: 'specific'
  hub?: number
}

export interface ExplorerContext {
  /** Where the search and the buttons go: a strip of the page's top bar. */
  bar: HTMLElement
  search: ExplorerSearch
  /** `replace` is false when the change is a step the Back button should undo. */
  onSearchChange: (next: ExplorerSearch, replace: boolean) => void
  /** Go to the previous page address. */
  onBack: () => void
  /** Whether that would still be in here. */
  canGoBack: () => boolean
}

export interface ExplorerHandle {
  /** Follow the page address after a Back, a Forward or an edited link. */
  sync: (search: ExplorerSearch) => void
  destroy: () => void
}

const HUB_LIMITS = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10]
const ROUTES_SHOWN = 6
const TRAIL_LENGTH = 6
const LIST_SHORT = 6
const LIST_LONG = 200

/**
 * The explorer: one node in the middle with everything connected to it around
 * it. Clicking any of those puts it in the middle instead. A sentence above says
 * what is under the pointer. A second view measures the distance between two
 * nodes and lays the routes out side by side.
 */
export function mountExplorer(
  root: HTMLElement,
  g: Graph,
  ctx: ExplorerContext,
): ExplorerHandle {
  const connections = new Connections(g)
  const finder = new PathFinder(g)
  const facts = new Facts(connections)
  const colors = new Colors(connections)
  /** Marks a node in a list: its kind by the icon, its colour by the frame around it. */
  const swatch = (v: number) => {
    const el = h('span', { class: 'swatch' }, icon(lookOf(g.kindOf(v).id).icon))
    el.dataset.frame = colors.frame(v)
    return el
  }
  let maxDegreeInGraph = 0
  for (let v = 0; v < g.n; v++)
    maxDegreeInGraph = Math.max(maxDegreeInGraph, g.degree(v))

  // ------------------------------------------------------------------ state
  let focus = startNode()
  let mode: 'explore' | 'distance' = 'explore'
  /** Where we have been, oldest first; the last entry is the focus. */
  let trail: number[] = []
  /** First node shown of each group around the focus, once paged through. */
  let starts = new Map<string, number>()
  /** Whether the side panel lists everything connected to the focus. */
  let listing = false
  /** Groups listed in full there. */
  let opened = new Set<string>()
  let a: number | null = null
  let b: number | null = null
  let metric: Metric = 'hops'
  let maxDegree = Infinity
  /** Kinds a route may pass through. Two pictures that both have a window in them say little about two cards. */
  const allowKinds = g.kinds.map((k) => k.id !== 'atag')
  let result: PathResult | null = null
  let activeRoute = 0

  // -------------------------------------------------------------------- dom
  const view = new StageView(connections, facts, colors, {
    onTravel: travel,
    onMore: ({ group, start, shown }) => {
      const next = start + shown.length
      starts.set(group.id, next < group.nodes.length ? next : 0)
      drawStage()
    },
    onPoint: say,
    onLists: () => {
      listing = !listing
      render('none')
    },
    onMeasure: () => {
      a = focus
      if (b === focus) b = null
      mode = 'distance'
      measure()
      render('push')
    },
  })
  const trailBox = h('nav', {
    class: 'trail',
    'aria-label': 'Where you have been',
  })
  const notice = h('p', { class: 'stage-notice', hidden: true })
  const sentence = h('p', { class: 'say', 'aria-live': 'polite' })
  const sheet = h('aside', { class: 'sheet' })
  const layout = h(
    'div',
    { class: 'explorer' },
    sheet,
    h('div', { class: 'stage-wrap' }, view.root, trailBox, notice),
  )
  const barButton = (label: string, onClick: () => void) =>
    h('button', { type: 'button', onClick }, label)
  const distance = barButton('Distance', () => {
    mode = mode === 'distance' ? 'explore' : 'distance'
    render('push')
  })
  const back = barButton('Back', ctx.onBack)
  ctx.bar.append(
    icon('search'),
    createSearchBox(g, {
      placeholder: `Search for ${listOf(g.kinds.map((k) => k.plural.toLowerCase()))}…`,
      swatch,
      onPick: travel,
    }),
    distance,
    back,
    barButton('Random', () => travel(randomNode())),
  )
  root.append(h('div', { class: 'strip' }, sentence, legend()), layout)

  // ---------------------------------------------------------------- actions
  /** Put v in the middle. */
  function travel(v: number): void {
    mode = 'explore'
    if (v !== focus) {
      starts = new Map()
      opened = new Set()
    }
    focus = v
    render('push')
  }

  function setEndpoint(which: 'a' | 'b', v: number | null): void {
    if (which === 'a') a = v
    else b = v
    measure()
    render('replace')
  }

  function measure(): void {
    activeRoute = 0
    const options: PathOptions = {
      metric,
      maxDegree,
      allowKinds,
      k: ROUTES_SHOWN,
    }
    result = a !== null && b !== null ? finder.find(a, b, options) : null
    // "Fewest hops" lists only routes of the minimum length; longer detours are noise there.
    if (result && metric === 'hops')
      result.paths = result.paths.filter((p) => p.hops === result!.hops)
  }

  /** The dataset's nominated node, or the most popular one. */
  function startNode(): number {
    const nominated = deref(g.meta.start)
    if (nominated !== null) return nominated
    let top = 0
    for (let v = 1; v < g.n; v++) if (g.pop[v] > g.pop[top]) top = v
    return top
  }

  /** Somewhere with enough around it to be worth a visit. */
  function randomNode(): number {
    let v = focus
    for (let i = 0; i < 40; i++) {
      v = Math.floor(Math.random() * g.n)
      if (v !== focus && g.degree(v) > 3 && connections.of(v).length > 2) break
    }
    return v
  }

  // -------------------------------------------------------------- rendering
  function render(history: 'push' | 'replace' | 'none'): void {
    // Going back along the trail shortens it again.
    const at = trail.lastIndexOf(focus)
    trail = at >= 0 ? trail.slice(0, at + 1) : [...trail, focus]
    renderSheet()
    drawStage()
    renderTrail()
    say(null)
    back.disabled = !ctx.canGoBack()
    distance.setAttribute('aria-pressed', String(mode === 'distance'))
    if (history !== 'none') writeSearch(history === 'replace')
  }

  /** Put a node into words, or whatever is in the middle when the pointer is on nothing. */
  function say(v: number | null): void {
    let phrase: Phrase
    if (mode === 'explore')
      phrase = v === null ? facts.describe(focus) : facts.relate(focus, v)
    else if (v !== null) phrase = facts.describe(v)
    else if (a === null || b === null)
      phrase = ['Pick any two things to see how far apart they are']
    else if (!result || result.paths.length === 0)
      phrase = [
        { strong: g.label[a] },
        ' and ',
        { strong: g.label[b] },
        ' are not connected',
      ]
    else
      phrase = [
        { strong: g.label[a] },
        ' and ',
        { strong: g.label[b] },
        ' are ',
        { strong: `${result.hops} ${result.hops === 1 ? 'hop' : 'hops'}` },
        ' apart',
      ]
    clear(sentence)
    add(
      sentence,
      phrase.map((part) =>
        typeof part === 'string' ? part : h('b', null, part.strong),
      ),
    )
  }

  function renderSheet(): void {
    const open = mode === 'distance' || listing
    layout.classList.toggle('with-sheet', open)
    sheet.hidden = !open
    clear(sheet)
    if (!open) return
    sheet.append(
      h(
        'header',
        { class: 'sheet-head' },
        h('h2', null, mode === 'distance' ? 'Distance' : g.label[focus]),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-button',
            'aria-label': 'Close',
            onClick: () => {
              const measuring = mode === 'distance'
              mode = 'explore'
              listing = false
              render(measuring ? 'push' : 'none')
            },
          },
          '×',
        ),
      ),
    )
    if (mode === 'distance') renderDistance()
    else renderLists()
    sheet.append(h('p', { class: 'muted small source' }, g.meta.source))
  }

  /** How much fits around the focus without crowding. */
  function budget(): Budget {
    const { h: height } = view.size
    if (isSmall(view.size)) {
      if (height < 380) return { cards: 1, tags: 1, family: 1, ghosts: 0 }
      if (height < 560) return { cards: 2, tags: 1, family: 1, ghosts: 0 }
      return { cards: 3, tags: 2, family: 1, ghosts: 0 }
    }
    if (isMedium(view.size))
      return { cards: height < 660 ? 4 : 5, tags: 4, family: 2, ghosts: 1 }
    return { cards: 7, tags: 5, family: 3, ghosts: 2 }
  }

  function drawStage(): void {
    notice.hidden = true
    if (mode === 'explore') {
      const cameFrom = trail.at(trail.lastIndexOf(focus) - 1)
      view.showFocus(
        buildScene(
          connections,
          focus,
          budget(),
          starts,
          trail.length > 1 ? (cameFrom ?? null) : null,
        ),
      )
      return
    }
    if (a !== null && b !== null && result && result.paths.length > 0) {
      view.showRoutes({
        a,
        b,
        routes: result.paths.map((p) => p.nodes),
        active: activeRoute,
      })
      return
    }
    view.showRoutes({
      a: a ?? -1,
      b: b ?? -1,
      routes: [a, b].filter((v) => v !== null).map((v) => [v]),
      active: 0,
    })
    notice.hidden = false
    notice.textContent =
      a === null || b === null
        ? 'Pick a start and an end.'
        : 'No route between these two under the current settings.'
  }

  function renderTrail(): void {
    clear(trailBox)
    const steps = mode === 'explore' ? trail.slice(-TRAIL_LENGTH) : []
    trailBox.hidden = steps.length < 2
    steps.forEach((v, i) => {
      if (i > 0)
        trailBox.append(
          h('span', { class: 'arrow', 'aria-hidden': 'true' }, '›'),
        )
      trailBox.append(
        i === steps.length - 1
          ? h('span', { class: 'here' }, g.label[v])
          : h(
              'button',
              { type: 'button', onClick: () => travel(v) },
              g.label[v],
            ),
      )
    })
  }

  /** What the marks on the page mean. */
  function legend(): HTMLElement {
    const marks = g.kinds.filter((k) => !lookOf(k.id).picture)
    const sample = (frame: string) => {
      const el = h('i', { class: 'sample' })
      el.dataset.frame = frame
      return el
    }
    return h(
      'p',
      { class: 'key' },
      marks.length > 1 &&
        marks.map((k) =>
          h('span', null, icon(lookOf(k.id).icon), k.label.toLowerCase()),
        ),
      g.identity !== null &&
        h(
          'span',
          null,
          ['U', 'R', 'M'].map(sample),
          'main colour of its cards',
        ),
      h(
        'span',
        { class: 'weights' },
        [1, 2.5, 4].map((width) =>
          h('i', { style: `border-width: ${width}px` }),
        ),
        g.weights ? 'stronger link' : 'more in common',
      ),
    )
  }

  function chip(v: number, onClick?: () => void): HTMLElement {
    return h(
      onClick ? 'button' : 'span',
      { class: 'chip', type: onClick ? 'button' : null, onClick },
      swatch(v),
      h('span', { class: 'name' }, g.label[v]),
    )
  }

  // ------------------------------------------------------------- side panel
  function renderLists(): void {
    const alt = g.alt?.[focus]
    if (alt)
      sheet.append(h('p', { class: 'muted small' }, `Also called ${alt}`))
    sheet.append(...connections.of(focus).map(renderGroup))
  }

  /** One group as a list: the first few, or all of it with a filter. */
  function renderGroup(group: Group): HTMLElement {
    const section = h('section', { class: 'group' })
    const fill = () => {
      clear(section)
      const open = opened.has(group.id)
      const list = h('ul', { class: 'links' })
      const note = h('p', { class: 'muted small' })
      const show = (query: string) => {
        const q = query.trim().toLowerCase()
        const matches = q
          ? group.nodes.filter((u) => g.label[u].toLowerCase().includes(q))
          : group.nodes
        const shown = matches.slice(0, open ? LIST_LONG : LIST_SHORT)
        clear(list)
        for (const u of shown) list.append(h('li', null, linkRow(group, u)))
        note.hidden = !open || matches.length <= shown.length
        note.textContent = `First ${fmt.format(shown.length)} of ${fmt.format(matches.length)}. Filter to find the rest.`
      }
      show('')
      const hidden = group.nodes.length - LIST_SHORT
      add(
        section,
        h(
          'h3',
          null,
          group.title,
          h('span', { class: 'muted' }, facts.unit(focus, group)),
        ),
        open &&
          group.nodes.length > 20 &&
          h('input', {
            type: 'search',
            class: 'filter',
            placeholder: 'Filter…',
            'aria-label': `Filter ${group.title}`,
            onInput: (e: Event) => show((e.target as HTMLInputElement).value),
          }),
        list,
        note,
        hidden > 0 &&
          h(
            'button',
            {
              type: 'button',
              class: 'quiet',
              onClick: () => {
                if (open) opened.delete(group.id)
                else opened.add(group.id)
                fill()
              },
            },
            open ? 'Show fewer' : `Show ${fmt.format(hidden)} more`,
          ),
      )
    }
    fill()
    return section
  }

  function linkRow(group: Group, u: number): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'link-row',
        onClick: () => travel(u),
        onPointerenter: () => view.hover(u),
        onPointerleave: () => view.leave(),
      },
      swatch(u),
      h('span', { class: 'link-label' }, g.label[u]),
      h('span', { class: 'muted' }, facts.figure(focus, group, u)),
    )
  }

  function endpointSlot(which: 'a' | 'b'): HTMLElement {
    const v = which === 'a' ? a : b
    const badge = h('span', { class: 'badge' }, which.toUpperCase())
    if (v === null) {
      return h(
        'div',
        { class: 'endpoint' },
        badge,
        createSearchBox(g, {
          placeholder: which === 'a' ? 'From…' : 'To…',
          swatch,
          onPick: (picked) => setEndpoint(which, picked),
        }),
      )
    }
    return h(
      'div',
      { class: 'endpoint' },
      badge,
      chip(v, () => travel(v)),
      h(
        'button',
        {
          type: 'button',
          class: 'icon-button',
          'aria-label': `Clear ${which.toUpperCase()}`,
          onClick: () => setEndpoint(which, null),
        },
        '×',
      ),
    )
  }

  function renderDistance(): void {
    const hubSelect = h(
      'select',
      {
        'aria-label': 'Hub limit',
        onChange: () => {
          maxDegree =
            hubSelect.value === 'inf' ? Infinity : Number(hubSelect.value)
          measure()
          render('replace')
        },
      },
      h(
        'option',
        { value: 'inf', selected: maxDegree === Infinity },
        'anything',
      ),
      HUB_LIMITS.filter((n) => n < maxDegreeInGraph).map((n) =>
        h(
          'option',
          { value: String(n), selected: maxDegree === n },
          `at most ${fmt.format(n)} links`,
        ),
      ),
    )
    const metricRadio = (value: Metric, label: string, hint: string) =>
      h(
        'label',
        { class: 'radio', title: hint },
        h('input', {
          type: 'radio',
          name: 'metric',
          checked: metric === value,
          onChange: () => {
            metric = value
            measure()
            render('replace')
          },
        }),
        label,
      )

    add(
      sheet,
      endpointSlot('a'),
      endpointSlot('b'),
      h(
        'div',
        { class: 'row' },
        metricRadio(
          'hops',
          'Fewest hops',
          'Fewest links between the two. Ties go to the more specific route.',
        ),
        metricRadio(
          'specific',
          'Most specific',
          'Passing through a node with d links costs log2(d) bits, so routes through rare connections are shorter than routes through hubs.',
        ),
      ),
      h(
        'label',
        { class: 'row' },
        h('span', { class: 'muted' }, 'Pass through'),
        hubSelect,
      ),
      g.kinds.length > 2 &&
        h(
          'div',
          { class: 'row wrap' },
          h('span', { class: 'muted' }, 'via'),
          g.kinds.map((k, i) =>
            h(
              'label',
              { class: 'radio' },
              h('input', {
                type: 'checkbox',
                checked: allowKinds[i],
                onChange: (e: Event) => {
                  allowKinds[i] = (e.target as HTMLInputElement).checked
                  measure()
                  render('replace')
                },
              }),
              k.plural.toLowerCase(),
            ),
          ),
        ),
    )

    if (a === null || b === null) {
      sheet.append(
        h(
          'p',
          { class: 'muted small' },
          'Pick any two things, cards or tags, to see how far apart they are and what connects them.',
        ),
      )
      return
    }
    if (!result || result.paths.length === 0) {
      sheet.append(
        h(
          'p',
          { class: 'result-empty' },
          'No route between these two under the current settings.',
        ),
      )
      return
    }

    const best = result.paths[0]
    const stats: (HTMLElement | false)[] = [
      h(
        'div',
        { class: 'stat' },
        h('strong', null, String(result.hops)),
        h('span', null, result.hops === 1 ? 'hop' : 'hops'),
      ),
      h(
        'div',
        { class: 'stat' },
        h('strong', null, formatCount(result.shortestCount)),
        h(
          'span',
          null,
          result.shortestCount === 1 ? 'shortest route' : 'shortest routes',
        ),
      ),
      h(
        'div',
        {
          class: 'stat',
          title:
            'Cost of the best route. Passing through a node with d links costs log2(d) bits.',
        },
        h('strong', null, best.bits.toFixed(1)),
        h('span', null, 'bits'),
      ),
    ]
    sheet.append(h('div', { class: 'stats' }, stats))

    if (g.kind[a] === g.kind[b] && a !== b) {
      // Only what a route may pass through, so that this agrees with the distance.
      const counts = (kind: number) => allowKinds[kind]
      const shared = sharedNeighbors(g, a, b, counts).length
      sheet.append(
        h(
          'p',
          { class: 'small' },
          `${fmt.format(shared)} shared ${shared === 1 ? 'link' : 'links'} · overlap ${(jaccard(g, a, b, counts) * 100).toFixed(1)}% · similarity ${new Similarity(g, counts).between(a, b).toFixed(2)}`,
        ),
      )
    }

    const list = h('ol', { class: 'routes' })
    result.paths.forEach((path, i) => {
      const steps: (HTMLElement | string)[] = []
      path.nodes.forEach((v, j) => {
        if (j > 0)
          steps.push(h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'))
        steps.push(chip(v))
      })
      list.append(
        h(
          'li',
          {
            class: `route${i === activeRoute ? ' active' : ''}`,
            tabIndex: 0,
            onClick: () => {
              activeRoute = i
              render('replace')
            },
            onKeydown: (e: KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                activeRoute = i
                render('replace')
              }
            },
          },
          h('div', { class: 'route-steps' }, steps),
          h(
            'div',
            { class: 'muted small' },
            `${path.hops} hops · ${path.bits.toFixed(1)} bits`,
          ),
        ),
      )
    })
    const more = metric === 'hops' && result.shortestCount > result.paths.length
    sheet.append(
      h(
        'h3',
        null,
        metric === 'hops' ? 'Shortest routes' : 'Most specific routes',
      ),
      list,
      h(
        'p',
        { class: 'muted small' },
        more
          ? `The ${result.paths.length} most specific of ${formatCount(result.shortestCount)} shortest routes.`
          : metric === 'hops'
            ? 'Most specific first.'
            : 'Lowest total bits first; these may take more hops than the shortest route.',
      ),
    )
  }

  // -------------------------------------------------------------- url state
  function ref(v: number): string {
    return `${g.kindOf(v).id}:${g.key[v]}`
  }

  function deref(value: string | undefined): number | null {
    if (!value) return null
    const at = value.indexOf(':')
    const [kind, key] = [value.slice(0, at), value.slice(at + 1)]
    // `tag:` is how oracle tags were written before art tags were added.
    return (
      g.byKey(kind, key) ??
      (kind === 'tag' ? g.byKey('otag', key) : undefined) ??
      null
    )
  }

  /** Addresses we asked for and have not seen come back yet; those are not news. */
  const pending: string[] = []

  function currentSearch(): ExplorerSearch {
    const next: ExplorerSearch = { sel: ref(focus) }
    if (mode === 'distance') next.view = 'distance'
    if (a !== null) next.a = ref(a)
    if (b !== null) next.b = ref(b)
    if (metric === 'specific') next.metric = metric
    if (maxDegree !== Infinity) next.hub = maxDegree
    return next
  }

  function writeSearch(replace: boolean): void {
    const next = currentSearch()
    pending.push(fingerprint(next))
    ctx.onSearchChange(next, replace)
  }

  function readSearch(search: ExplorerSearch): void {
    const next = deref(search.sel) ?? startNode()
    if (next !== focus) {
      starts = new Map()
      opened = new Set()
    }
    focus = next
    a = deref(search.a)
    b = deref(search.b)
    metric = search.metric ?? 'hops'
    maxDegree = search.hub ?? Infinity
    const measuring = a !== null && b !== null && !search.sel
    mode = search.view ?? (measuring ? 'distance' : 'explore')
    measure()
  }

  // ------------------------------------------------------------------ start
  readSearch(ctx.search)
  render('replace')

  return {
    sync: (search) => {
      // By now the address has changed, whoever changed it.
      back.disabled = !ctx.canGoBack()
      const print = fingerprint(search)
      const known = pending.indexOf(print)
      if (known >= 0) {
        pending.splice(0, known + 1)
        return
      }
      if (print === fingerprint(currentSearch())) return
      readSearch(search)
      render('none')
    },
    destroy: () => {
      view.destroy()
      clear(root)
      clear(ctx.bar)
    },
  }
}

function fingerprint(s: ExplorerSearch): string {
  return JSON.stringify([s.sel, s.view, s.a, s.b, s.metric, s.hub])
}

/** "cards and tags", "cards, themes and commanders" */
function listOf(words: string[]): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

function formatCount(n: number): string {
  return n < 1e6 ? fmt.format(n) : n.toExponential(1)
}
