import type { Graph } from './core/graph'
import { PathFinder } from './core/paths'
import type { Metric, PathOptions, PathResult } from './core/paths'
import { Similarity, jaccard, sharedNeighbors } from './core/similarity'
import { add, clear, fmt, h } from './ui/dom'
import { ForceView, edgeKey } from './ui/forceView'
import type { Shape, ViewNode } from './ui/forceView'
import { createSearchBox } from './ui/search'

/**
 * What the page address remembers. Nodes are written `<kind>:<key>`, e.g.
 * `tag:mana-rock`. Anything left out is at its default.
 */
export interface ExplorerSearch {
  sel?: string
  a?: string
  b?: string
  metric?: 'specific'
  hub?: number
}

export interface ExplorerContext {
  search: ExplorerSearch
  onSearchChange: (next: ExplorerSearch) => void
}

/** Colour and shape follow the kind of thing, in every dataset. */
const KIND_STYLE: Record<string, { cls: string; shape: Shape }> = {
  card: { cls: 'kind-card', shape: 'circle' },
  tag: { cls: 'kind-tag', shape: 'diamond' },
  commander: { cls: 'kind-commander', shape: 'square' },
}
const FALLBACK_STYLE = [KIND_STYLE.card, KIND_STYLE.tag, KIND_STYLE.commander]

const HUB_LIMITS = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10]
const ROUTES_SHOWN = 6

/**
 * Neighbourhood explorer: start from any node, grow the graph outward by
 * expanding nodes, and measure the distance between any two nodes.
 */
export function mountExplorer(
  root: HTMLElement,
  g: Graph,
  ctx: ExplorerContext,
): () => void {
  const finder = new PathFinder(g)
  const similarity = new Similarity(g)
  const style = g.kinds.map(
    (k, i) => KIND_STYLE[k.id] ?? FALLBACK_STYLE[i % FALLBACK_STYLE.length],
  )
  const kindClass = (kind: number) => style[kind].cls
  let maxDegreeInGraph = 0
  for (let v = 0; v < g.n; v++)
    maxDegreeInGraph = Math.max(maxDegreeInGraph, g.degree(v))

  // ------------------------------------------------------------------ state
  /** Nodes on screen. `expanded` nodes have had their neighbours pulled in. */
  const visible = new Map<number, { expanded: boolean }>()
  let selected: number | null = null
  let a: number | null = null
  let b: number | null = null
  let metric: Metric = 'hops'
  let maxDegree = Infinity
  const allowKinds = g.kinds.map(() => true)
  let expandBy = 40
  let result: PathResult | null = null
  let activeRoute = 0
  let neighborFilter = ''
  /** True while the only thing on screen is the node the explorer opened on by itself. */
  let pristine = false

  const pathOptions = (): PathOptions => ({
    metric,
    maxDegree,
    allowKinds,
    k: ROUTES_SHOWN,
  })

  // -------------------------------------------------------------------- dom
  const canvas = h('canvas', { class: 'graph-canvas' })
  const tooltip = h('div', { class: 'tooltip', hidden: true })
  const legend = h('div', { class: 'legend' })
  const emptyHint = h(
    'div',
    { class: 'empty-hint' },
    'Search for a card or tag to start.',
  )
  const distanceBox = h('section', { class: 'panel-section' })
  const selectionBox = h('section', { class: 'panel-section' })
  const expandSelect = h(
    'select',
    {
      'aria-label': 'How many neighbours to add per expansion',
      onChange: () => {
        expandBy = Number(expandSelect.value)
      },
    },
    [20, 40, 80, 160, 400].map((n) =>
      h(
        'option',
        { value: String(n), selected: n === expandBy },
        `${n} per expand`,
      ),
    ),
  )

  root.append(
    h(
      'div',
      { class: 'explorer viz-root' },
      h(
        'aside',
        { class: 'panel' },
        h(
          'section',
          { class: 'panel-section' },
          createSearchBox(g, {
            placeholder: `Find a ${listOf(g.kinds.map((k) => k.label.toLowerCase()))}…`,
            kindClass,
            onPick: focus,
          }),
          h('p', { class: 'muted small' }, datasetSummary()),
        ),
        distanceBox,
        selectionBox,
        h('p', { class: 'muted small attribution' }, g.meta.source),
      ),
      h(
        'div',
        { class: 'canvas-wrap' },
        canvas,
        legend,
        h(
          'div',
          { class: 'canvas-tools' },
          expandSelect,
          h('button', { type: 'button', onClick: () => view.refit() }, 'Fit'),
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                visible.clear()
                selected = null
                for (const v of [a, b])
                  if (v !== null) visible.set(v, { expanded: false })
                showRoutes()
                render({ refit: true })
              },
            },
            'Clear',
          ),
        ),
        h(
          'div',
          { class: 'canvas-hint muted small' },
          'Click a node to travel to it · double-click to expand · drag to move · scroll to zoom',
        ),
        emptyHint,
        tooltip,
      ),
    ),
  )

  // The view measures its parent, so it is created once the canvas is in the page.
  const view = new ForceView(canvas, {
    shapes: style.map((s) => s.shape),
    colorVars: style.map((s) => `--${s.cls}`),
    onHover: showTooltip,
    onClick: (id) => {
      pristine = false
      selected = id
      neighborFilter = ''
      render()
      // Travel to whatever was clicked; a click on empty space leaves the camera alone.
      if (id !== null) view.centerOn(id)
    },
    onDblClick: (id) => {
      pristine = false
      expand(id)
      selected = id
      render()
      view.centerOn(id)
    },
  })

  // ---------------------------------------------------------------- actions
  function datasetSummary(): string {
    const parts = g.kinds.map(
      (k, i) => `${fmt.format(g.kindCounts[i])} ${k.plural.toLowerCase()}`,
    )
    return `${parts.join(', ')}, ${fmt.format(g.m)} links`
  }

  /** Neighbours of v, strongest link first where the dataset has link strengths, otherwise most popular first. */
  function rankedNeighbors(v: number): number[] {
    const nb = g.neighbors(v)
    const { weights } = g
    if (!weights)
      return Array.from(nb).sort((x, y) => g.pop[y] - g.pop[x] || x - y)
    const start = g.offsets[v]
    return Array.from(nb.keys())
      .sort(
        (i, j) =>
          weights[start + j] - weights[start + i] ||
          g.pop[nb[j]] - g.pop[nb[i]],
      )
      .map((i) => nb[i])
  }

  function linkStrength(v: number, u: number): number | null {
    if (!g.weights) return null
    const nb = g.neighbors(v)
    let lo = 0
    let hi = nb.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (nb[mid] === u) return g.weights[g.offsets[v] + mid]
      if (nb[mid] < u) lo = mid + 1
      else hi = mid - 1
    }
    return null
  }

  /** Pull in up to `expandBy` more neighbours of v, most popular first. */
  function expand(v: number): void {
    const state = visible.get(v) ?? { expanded: false }
    state.expanded = true
    visible.set(v, state)
    let added = 0
    for (const u of rankedNeighbors(v)) {
      if (added >= expandBy) break
      if (visible.has(u)) continue
      visible.set(u, { expanded: false })
      added++
    }
  }

  function focus(v: number): void {
    pristine = false
    expand(v)
    selected = v
    neighborFilter = ''
    render({ refit: true })
  }

  function reveal(v: number): void {
    pristine = false
    if (!visible.has(v)) visible.set(v, { expanded: false })
    selected = v
    neighborFilter = ''
    render()
    view.centerOn(v)
  }

  function remove(v: number): void {
    visible.delete(v)
    if (selected === v) selected = null
    // Drop leaves that were only there because of v.
    for (const [u, state] of [...visible]) {
      if (state.expanded || u === a || u === b || u === selected) continue
      let linked = false
      for (const w of g.neighbors(u)) {
        if (visible.has(w)) {
          linked = true
          break
        }
      }
      if (!linked) visible.delete(u)
    }
    showRoutes()
    render()
  }

  function setEndpoint(which: 'a' | 'b', v: number | null): void {
    // Measuring straight away: the auto-opened starting node would only be clutter.
    if (pristine && v !== null) {
      visible.clear()
      selected = null
    }
    pristine = false
    if (which === 'a') a = v
    else b = v
    if (v !== null && !visible.has(v)) visible.set(v, { expanded: false })
    measure()
    render({ refit: v !== null })
  }

  function measure(): void {
    activeRoute = 0
    result = a !== null && b !== null ? finder.find(a, b, pathOptions()) : null
    // "Fewest hops" lists only routes of the minimum length; longer detours are noise there.
    if (result && metric === 'hops')
      result.paths = result.paths.filter((p) => p.hops === result!.hops)
    showRoutes()
  }

  /** Make sure every node on the listed routes is on screen. */
  function showRoutes(): void {
    if (!result) return
    for (const path of result.paths) {
      for (const v of path.nodes)
        if (!visible.has(v)) visible.set(v, { expanded: false })
    }
  }

  // -------------------------------------------------------------- rendering
  function render(opts: { refit?: boolean } = {}): void {
    syncView(opts.refit)
    renderDistance()
    renderSelection()
    renderLegend()
    emptyHint.hidden = visible.size > 0
    writeSearch()
  }

  function syncView(refit?: boolean): void {
    const nodes: ViewNode[] = []
    const links: [number, number][] = []
    for (const [v, state] of visible) {
      nodes.push({
        id: v,
        kind: g.kind[v],
        label: g.label[v],
        r: 3.5 + 1.05 * Math.log2(1 + g.degree(v)),
        expanded: state.expanded,
        anchor: v === a || v === b,
      })
      // Every real link between two visible nodes is drawn, not just the ones that were clicked through.
      const nb = g.neighbors(v)
      if (nb.length < visible.size) {
        for (const u of nb) if (u > v && visible.has(u)) links.push([v, u])
      } else {
        for (const u of visible.keys())
          if (u > v && g.hasEdge(v, u)) links.push([v, u])
      }
    }
    view.setData(nodes, links, { refit })

    const pathNodes = new Set<number>()
    const pathEdges = new Set<string>()
    const route = result?.paths[activeRoute]
    if (route) {
      route.nodes.forEach((v, i) => {
        pathNodes.add(v)
        if (i > 0) pathEdges.add(edgeKey(route.nodes[i - 1], v))
      })
    }
    view.setHighlight({ selected, a, b, pathNodes, pathEdges })
  }

  function chip(v: number, onClick?: () => void): HTMLElement {
    return h(
      onClick ? 'button' : 'span',
      {
        class: 'chip',
        type: onClick ? 'button' : null,
        onClick,
        title: `${g.kindOf(v).label} · ${fmt.format(g.degree(v))} links`,
      },
      h('span', { class: `swatch ${kindClass(g.kind[v])}` }),
      g.label[v],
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
          kindClass,
          onPick: (picked) => setEndpoint(which, picked),
        }),
      )
    }
    return h(
      'div',
      { class: 'endpoint' },
      badge,
      chip(v, () => reveal(v)),
      h(
        'button',
        {
          type: 'button',
          class: 'icon',
          'aria-label': `Clear ${which.toUpperCase()}`,
          onClick: () => setEndpoint(which, null),
        },
        '×',
      ),
    )
  }

  function renderDistance(): void {
    clear(distanceBox)
    const hubSelect = h(
      'select',
      {
        'aria-label': 'Hub limit',
        onChange: () => {
          maxDegree =
            hubSelect.value === 'inf' ? Infinity : Number(hubSelect.value)
          measure()
          render()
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
            render()
          },
        }),
        label,
      )

    add(
      distanceBox,
      h('h2', null, 'Distance'),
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
                  render()
                },
              }),
              k.plural.toLowerCase(),
            ),
          ),
        ),
    )

    if (a === null || b === null) {
      distanceBox.append(
        h(
          'p',
          { class: 'muted small' },
          'Pick two nodes (cards, tags, or one of each) to measure how far apart they are.',
        ),
      )
      return
    }
    if (!result || result.paths.length === 0) {
      distanceBox.append(
        h(
          'p',
          { class: 'result-empty' },
          'No route between these two under the current settings.',
        ),
      )
      return
    }

    const best = result.paths[0]
    const facts: (HTMLElement | false)[] = [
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
    distanceBox.append(h('div', { class: 'stats' }, facts))

    if (g.kind[a] === g.kind[b] && a !== b) {
      const shared = sharedNeighbors(g, a, b).length
      distanceBox.append(
        h(
          'p',
          { class: 'small' },
          `${fmt.format(shared)} shared ${shared === 1 ? 'link' : 'links'} · overlap ${(jaccard(g, a, b) * 100).toFixed(1)}% · similarity ${similarity.between(a, b).toFixed(2)}`,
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
              render()
            },
            onKeydown: (e: KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                activeRoute = i
                render()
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
    distanceBox.append(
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

  function renderSelection(): void {
    clear(selectionBox)
    if (selected === null) {
      selectionBox.append(
        h('h2', null, 'Selected'),
        h(
          'p',
          { class: 'muted small' },
          'Click a node to see what it links to.',
        ),
      )
      return
    }
    const v = selected
    const kind = g.kindOf(v)
    const state = visible.get(v)
    const degree = g.degree(v)
    const neighbors = rankedNeighbors(v)
    const hiddenCount = neighbors.reduce(
      (count, u) => count + (visible.has(u) ? 0 : 1),
      0,
    )
    const img = g.img?.[v]
    const url = g.url?.[v]
    const info = g.info?.[v]

    selectionBox.append(
      h('h2', null, 'Selected'),
      h(
        'div',
        { class: 'selected-head' },
        img &&
          h('img', {
            class: 'card-img',
            src: img,
            alt: '',
            loading: 'lazy',
            onError: (e: Event) => (e.target as HTMLElement).remove(),
          }),
        h(
          'div',
          null,
          h(
            'div',
            { class: 'selected-title' },
            h('span', { class: `swatch ${kindClass(g.kind[v])}` }),
            g.label[v],
          ),
          h(
            'div',
            { class: 'muted small' },
            `${kind.label} · ${fmt.format(degree)} ${degree === 1 ? 'link' : 'links'}`,
          ),
          info && h('div', { class: 'small info' }, info),
          url &&
            h(
              'a',
              {
                class: 'small',
                href: url,
                target: '_blank',
                rel: 'noopener noreferrer',
              },
              'Open source page ↗',
            ),
        ),
      ),
      h(
        'div',
        { class: 'row wrap' },
        h(
          'button',
          {
            type: 'button',
            disabled: hiddenCount === 0,
            onClick: () => {
              expand(v)
              render()
              view.centerOn(v)
            },
          },
          hiddenCount === 0
            ? 'Fully expanded'
            : state?.expanded
              ? `Show ${Math.min(expandBy, hiddenCount)} more`
              : 'Expand',
        ),
        h(
          'button',
          { type: 'button', onClick: () => setEndpoint('a', v) },
          'Set as A',
        ),
        h(
          'button',
          { type: 'button', onClick: () => setEndpoint('b', v) },
          'Set as B',
        ),
        h('button', { type: 'button', onClick: () => remove(v) }, 'Hide'),
      ),
    )

    // Links
    const filterInput = h('input', {
      type: 'search',
      class: 'filter',
      placeholder: 'Filter links…',
      value: neighborFilter,
      'aria-label': 'Filter links',
      onInput: () => {
        neighborFilter = filterInput.value
        fillLinks()
      },
    })
    const linkList = h('ul', { class: 'links' })
    const linkNote = h('p', { class: 'muted small' })
    const strengthCell = (from: number, to: number) => {
      const w = linkStrength(from, to)
      return (
        w !== null &&
        h(
          'span',
          {
            class: 'num strength',
            title: `Link strength: ${g.meta.weightLabel ?? 'weight'}`,
          },
          `${Math.round(w * 100)}%`,
        )
      )
    }
    const fillLinks = () => {
      clear(linkList)
      const q = neighborFilter.trim().toLowerCase()
      const matches = q
        ? neighbors.filter((u) => g.label[u].toLowerCase().includes(q))
        : neighbors
      for (const u of matches.slice(0, 200)) {
        linkList.append(
          h(
            'li',
            null,
            h(
              'button',
              {
                type: 'button',
                class: `link-row${visible.has(u) ? '' : ' off'}`,
                onClick: () => reveal(u),
                title: visible.has(u) ? 'Select' : 'Add to the graph',
              },
              h('span', { class: `swatch ${kindClass(g.kind[u])}` }),
              h('span', { class: 'link-label' }, g.label[u]),
              strengthCell(v, u),
              h(
                'span',
                { class: 'muted num', title: 'Links this node has in total' },
                fmt.format(g.degree(u)),
              ),
            ),
          ),
        )
      }
      linkNote.textContent =
        matches.length > 200
          ? `Showing 200 of ${fmt.format(matches.length)}. Filter to narrow down.`
          : matches.length === 0
            ? 'Nothing matches.'
            : ''
      linkNote.hidden = linkNote.textContent === ''
    }
    fillLinks()
    add(
      selectionBox,
      h(
        'h3',
        null,
        `Links (${fmt.format(degree)})`,
        hiddenCount > 0 &&
          h(
            'span',
            { class: 'muted small' },
            ` · ${fmt.format(degree - hiddenCount)} on screen`,
          ),
      ),
      h(
        'p',
        { class: 'muted small' },
        g.weights
          ? `Strongest first (${g.meta.weightLabel ?? 'link strength'}); the grey number is how many links that node has.`
          : 'Most popular first; the number is how many links that node has.',
      ),
      degree > 12 && filterInput,
      linkList,
      linkNote,
    )

    // Most similar nodes of the same kind
    const hits = similarity
      .similar(v, 60)
      .filter((hit) => g.kind[hit.node] === g.kind[v])
      .slice(0, 8)
    if (hits.length > 0) {
      selectionBox.append(
        h(
          'h3',
          {
            title:
              'Ranked by shared links, with rare links counting for more than common ones.',
          },
          `Most similar ${kind.plural.toLowerCase()}`,
        ),
        h(
          'ul',
          { class: 'links' },
          hits.map((hit) =>
            h(
              'li',
              null,
              h(
                'button',
                {
                  type: 'button',
                  class: `link-row${visible.has(hit.node) ? '' : ' off'}`,
                  onClick: () => reveal(hit.node),
                },
                h('span', { class: `swatch ${kindClass(g.kind[hit.node])}` }),
                h('span', { class: 'link-label' }, g.label[hit.node]),
                h(
                  'span',
                  { class: 'muted num' },
                  `${hit.shared} shared · ${hit.score.toFixed(2)}`,
                ),
              ),
            ),
          ),
        ),
      )
    }

    selectionBox.append(renderReach(v))
  }

  /** How much of the graph sits at each hop distance from v. */
  function renderReach(v: number): HTMLElement {
    const dist = finder.hopDistances(v, pathOptions())
    const rows: number[][] = []
    let unreachable = 0
    for (let u = 0; u < g.n; u++) {
      const d = dist[u]
      if (d <= 0) {
        if (d < 0) unreachable++
        continue
      }
      while (rows.length < d) rows.push(g.kinds.map(() => 0))
      rows[d - 1][g.kind[u]]++
    }
    const table = h(
      'table',
      { class: 'reach' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, 'Hops'),
          g.kinds.map((k) => h('th', null, k.plural)),
        ),
      ),
      h(
        'tbody',
        null,
        rows.map((row, i) =>
          h(
            'tr',
            null,
            h('th', null, String(i + 1)),
            row.map((count, k) =>
              h(
                'td',
                null,
                count > 0 &&
                  h('span', {
                    class: `bar ${kindClass(k)}`,
                    style: `width:${Math.max(2, (count / g.kindCounts[k]) * 100)}%`,
                  }),
                h(
                  'span',
                  { class: 'num' },
                  count > 0 ? fmt.format(count) : '·',
                ),
              ),
            ),
          ),
        ),
      ),
    )
    return h(
      'div',
      null,
      h(
        'h3',
        {
          title:
            'How many nodes sit at each distance from this one, under the current pass-through settings.',
        },
        'Reach',
      ),
      table,
      unreachable > 0 &&
        h(
          'p',
          { class: 'muted small' },
          `${fmt.format(unreachable)} not reachable.`,
        ),
    )
  }

  function renderLegend(): void {
    clear(legend)
    const counts = g.kinds.map(() => 0)
    for (const v of visible.keys()) counts[g.kind[v]]++
    g.kinds.forEach((k, i) => {
      legend.append(
        h(
          'span',
          { class: 'legend-item' },
          h('span', { class: `swatch ${kindClass(i)}` }),
          h('span', null, k.plural),
          h('span', { class: 'muted' }, `${fmt.format(counts[i])} shown`),
        ),
      )
    })
  }

  function showTooltip(
    id: number | null,
    clientX: number,
    clientY: number,
  ): void {
    if (id === null) {
      tooltip.hidden = true
      return
    }
    if (tooltip.dataset.node !== String(id)) {
      tooltip.dataset.node = String(id)
      clear(tooltip)
      const img = g.img?.[id]
      const info = g.info?.[id]
      add(
        tooltip,
        img &&
          h('img', {
            src: img,
            alt: '',
            onError: (e: Event) => (e.target as HTMLElement).remove(),
          }),
        h(
          'div',
          null,
          h('strong', null, g.label[id]),
          h(
            'div',
            { class: 'muted' },
            `${g.kindOf(id).label} · ${fmt.format(g.degree(id))} links`,
          ),
          info && h('div', { class: 'info' }, info),
        ),
      )
    }
    tooltip.hidden = false
    const wrap = canvas.parentElement!.getBoundingClientRect()
    const x = clientX - wrap.left + 14
    const y = clientY - wrap.top + 14
    tooltip.style.left = `${Math.min(x, wrap.width - tooltip.offsetWidth - 8)}px`
    tooltip.style.top = `${Math.min(y, wrap.height - tooltip.offsetHeight - 8)}px`
  }

  // -------------------------------------------------------------- url state
  const ref = (v: number) => `${g.kindOf(v).id}:${g.key[v]}`
  const deref = (value: string | undefined): number | null => {
    if (!value) return null
    const at = value.indexOf(':')
    return g.byKey(value.slice(0, at), value.slice(at + 1)) ?? null
  }

  function writeSearch(): void {
    const next: ExplorerSearch = {}
    if (selected !== null) next.sel = ref(selected)
    if (a !== null) next.a = ref(a)
    if (b !== null) next.b = ref(b)
    if (metric === 'specific') next.metric = metric
    if (maxDegree !== Infinity) next.hub = maxDegree
    ctx.onSearchChange(next)
  }

  // ------------------------------------------------------------------ start
  a = deref(ctx.search.a)
  b = deref(ctx.search.b)
  metric = ctx.search.metric ?? 'hops'
  maxDegree = ctx.search.hub ?? Infinity
  for (const v of [a, b]) if (v !== null) visible.set(v, { expanded: false })
  measure()
  const start = deref(ctx.search.sel)
  if (start !== null) {
    expand(start)
    selected = start
  } else if (a === null && b === null) {
    // Nothing asked for: open on the dataset's nominated node, or the most popular node of the first kind.
    let top = deref(g.meta.start) ?? -1
    if (top < 0) {
      for (let v = 0; v < g.n; v++)
        if (g.kind[v] === 0 && (top < 0 || g.pop[v] > g.pop[top])) top = v
    }
    if (top >= 0) {
      expand(top)
      selected = top
      pristine = true
    }
  }
  render({ refit: true })

  // Handle for tests and for poking at the graph from the browser console.
  ;(window as unknown as Record<string, unknown>).__lab = {
    graph: g,
    finder,
    similarity,
    view,
  }

  return () => {
    view.destroy()
    clear(root)
  }
}

/** "card or tag", "card, theme or commander" */
function listOf(words: string[]): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`
}

function formatCount(n: number): string {
  return n < 1e6 ? fmt.format(n) : n.toExponential(1)
}
