import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { searchNames } from '#/modules/graph-lab/core/search'
import { lookOf } from '#/modules/graph-lab/kinds'
import { Icon } from '#/modules/graph-lab/ui/Icon'
import { fetchNames } from './names'
import type { Name } from './names'

const LIST = 'home-results'
const fmt = new Intl.NumberFormat('en-US')

/** Finds any card, tag, theme or commander and opens the explorer on it. */
export function HomeSearch() {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  /** The names are only fetched once somebody is about to use them. */
  const [wanted, setWanted] = useState(false)
  const { data: index, isError } = useQuery({
    queryKey: ['names'],
    queryFn: fetchNames,
    enabled: wanted,
    retry: 1,
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  })

  // The page is usable before React is: pick up what was typed until then.
  useEffect(() => {
    const el = input.current
    if (!el || (document.activeElement !== el && !el.value)) return
    setWanted(true)
    setOpen(true)
    setQuery(el.value)
  }, [])

  const results = useMemo(
    () => (index ? searchNames(index, query, 10).map((i) => index.at(i)) : []),
    [index, query],
  )
  const showing = open && query.trim() !== ''

  const pick = ({ group, key }: Name) => {
    setOpen(false)
    void navigate({
      to: '/explorer/$dataset',
      params: { dataset: group.dataset },
      search: { sel: `${group.kind}:${key}` },
    })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false)
    if (!showing || results.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((active + step + results.length) % results.length)
    } else if (e.key === 'Enter') pick(results[active])
  }

  const message = isError
    ? 'The list of names could not be loaded. The buttons below still work.'
    : index
      ? `Nothing found for “${query.trim()}”.`
      : 'Loading the names…'

  return (
    <div className="search">
      <Icon name="search" />
      <input
        ref={input}
        className="search-input"
        type="search"
        placeholder="Search for a card, tag or commander"
        aria-label="Search for a card, tag or commander"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showing}
        aria-controls={LIST}
        aria-autocomplete="list"
        aria-activedescendant={
          showing && results.length > 0 ? `${LIST}-${active}` : undefined
        }
        onPointerEnter={() => setWanted(true)}
        onFocus={() => {
          setWanted(true)
          setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
      />
      <ul
        id={LIST}
        className="search-results"
        role="listbox"
        aria-label="Results"
        hidden={!showing || results.length === 0}
        // Keep the focus, and with it the list, in the field.
        onMouseDown={(e) => e.preventDefault()}
      >
        {results.map((name, i) => (
          <li
            key={`${name.group.kind}:${name.key}`}
            id={`${LIST}-${i}`}
            className={`search-result${i === active ? ' active' : ''}`}
            role="option"
            aria-selected={i === active}
            // One row is lit, whether by the pointer or the arrow keys.
            onPointerMove={() => setActive(i)}
            onClick={() => pick(name)}
          >
            <span className="swatch" data-frame={name.frame}>
              <Icon name={lookOf(name.group.kind).icon} />
            </span>
            <span className="search-label">{name.label}</span>
            <span className="muted">
              {name.group.label}
              {name.count !== undefined && (
                <span className="count">
                  {' '}
                  · {fmt.format(name.count)} {name.group.unit}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p
        className="search-results search-message"
        role="status"
        hidden={!showing || results.length > 0}
      >
        {message}
      </p>
    </div>
  )
}
