import type { Graph } from '../core/graph'
import { clear, fmt, h } from './dom'

/** Substring search over node labels. Exact > prefix > word-prefix > anywhere, then by popularity. */
export function searchNodes(
  g: Graph,
  lower: string[],
  query: string,
  limit = 12,
): number[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: { v: number; rank: number }[] = []
  for (let v = 0; v < g.n; v++) {
    const at = lower[v].indexOf(q)
    if (at < 0) {
      // Fall back to alternative names (e.g. tag aliases), ranked below any label match.
      const alt = g.alt?.[v]
      if (alt && alt.toLowerCase().includes(q)) hits.push({ v, rank: 4 })
      continue
    }
    let rank = 3
    if (at === 0) rank = lower[v].length === q.length ? 0 : 1
    else if (/[\s\-,/]/.test(lower[v][at - 1])) rank = 2
    hits.push({ v, rank })
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      g.pop[b.v] - g.pop[a.v] ||
      lower[a.v].length - lower[b.v].length,
  )
  return hits.slice(0, limit).map((x) => x.v)
}

export interface SearchBoxOptions {
  placeholder: string
  /** Marker for a kind of node. */
  swatch: (kind: number) => HTMLElement
  onPick: (v: number) => void
}

/** Text input with a keyboard-navigable result list. */
export function createSearchBox(g: Graph, opts: SearchBoxOptions): HTMLElement {
  const lower = g.label.map((s) => s.toLowerCase())
  let results: number[] = []
  let active = 0

  const list = h('ul', {
    class: 'search-results',
    role: 'listbox',
    hidden: true,
  })
  const input = h('input', {
    class: 'search-input',
    type: 'search',
    placeholder: opts.placeholder,
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': opts.placeholder,
  })

  const pick = (v: number) => {
    input.value = ''
    results = []
    render()
    opts.onPick(v)
  }

  const render = () => {
    clear(list)
    list.hidden = results.length === 0
    results.forEach((v, i) => {
      list.append(
        h(
          'li',
          {
            class: `search-result${i === active ? ' active' : ''}`,
            role: 'option',
            'aria-selected': i === active ? 'true' : 'false',
            onMousedown: (e: Event) => {
              e.preventDefault()
              pick(v)
            },
          },
          opts.swatch(g.kind[v]),
          h('span', { class: 'search-label' }, g.label[v]),
          h(
            'span',
            { class: 'muted' },
            `${g.kindOf(v).label} · ${fmt.format(g.degree(v))}`,
          ),
        ),
      )
    })
  }

  input.addEventListener('input', () => {
    results = searchNodes(g, lower, input.value)
    active = 0
    render()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (results.length === 0) return
      e.preventDefault()
      active =
        (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) %
        results.length
      render()
    } else if (e.key === 'Enter') {
      if (active < results.length) pick(results[active])
    } else if (e.key === 'Escape') {
      results = []
      render()
    }
  })
  input.addEventListener('blur', () => {
    results = []
    render()
  })

  return h('div', { class: 'search' }, input, list)
}
