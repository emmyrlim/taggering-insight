import type { Graph } from '../core/graph'
import { fold, searchNames } from '../core/search'
import type { Searchable } from '../core/search'
import { clear, fmt, h } from './dom'

export interface SearchBoxOptions {
  placeholder: string
  /** Marker for a node. */
  swatch: (v: number) => HTMLElement
  onPick: (v: number) => void
}

/** Text input with a keyboard-navigable result list. */
export function createSearchBox(g: Graph, opts: SearchBoxOptions): HTMLElement {
  const index: Searchable = {
    names: g.label.map(fold),
    alts: g.alt?.map((alt) => alt && fold(alt)),
    weight: g.pop,
  }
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
          opts.swatch(v),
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
    results = searchNames(index, input.value)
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
