import { useQuery } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { DATASETS, fetchGraph } from './datasets'
import type { DatasetSpec } from './datasets'
import type { Graph } from './core/graph'
import { mountExplorer } from './explorer'
import type { ExplorerHandle, ExplorerSearch } from './explorer'
import '@fontsource/alegreya-sans/500.css'
import '@fontsource/alegreya-sans/800.css'
import '@fontsource-variable/newsreader/wght.css'
import '@fontsource-variable/newsreader/wght-italic.css'
import './graph-lab.css'

interface GraphExplorerProps {
  dataset: DatasetSpec
  search: ExplorerSearch
  onSearchChange: (next: ExplorerSearch, replace: boolean) => void
}

export function GraphExplorer({
  dataset,
  search,
  onSearchChange,
}: GraphExplorerProps) {
  const bar = useRef<HTMLDivElement>(null)
  const {
    data: graph,
    error,
    isPending,
  } = useQuery({
    queryKey: ['graph', dataset.id],
    queryFn: () => fetchGraph(dataset),
    // A dataset is a static file and a large object: load it once and keep it as it is.
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  })

  return (
    <div className="graph-lab">
      <header className="topbar">
        <h1>
          <Link to="/">taggering-insight</Link>
        </h1>
        <div className="bar-tools" ref={bar} />
        <nav className="datasets" aria-label="Dataset">
          {DATASETS.map((d) =>
            d.id === dataset.id ? (
              <span key={d.id} aria-current="page">
                {d.title}
              </span>
            ) : (
              <Link
                key={d.id}
                to="/explorer/$dataset"
                params={{ dataset: d.id }}
                title={d.blurb}
              >
                {d.title}
              </Link>
            ),
          )}
        </nav>
      </header>

      {graph ? (
        <ExplorerStage
          key={dataset.id}
          bar={bar}
          graph={graph}
          search={search}
          onSearchChange={onSearchChange}
        />
      ) : (
        <main className="stage">
          <div className="notice">
            {isPending ? (
              `Loading ${dataset.title}…`
            ) : (
              <>
                <h2>Could not load the {dataset.title} data</h2>
                <p>{error.message}</p>
                <p>If the file is missing, build it from the project folder:</p>
                <pre>{dataset.build}</pre>
              </>
            )}
          </div>
        </main>
      )}

      <footer className="legal muted">
        Data from Scryfall, Scryfall Tagger and EDHREC. Unofficial Fan Content
        permitted under the Fan Content Policy. Not approved/endorsed by
        Wizards. Portions of the materials used are property of Wizards of the
        Coast. ©Wizards of the Coast LLC.
      </footer>
    </div>
  )
}

/**
 * Hands an element over to the explorer, which manages its own DOM. The explorer
 * owns its state and reports changes to the page address; the address is passed
 * back in so that Back and Forward work. Re-renders must not remount it.
 */
function ExplorerStage({
  bar,
  graph,
  search,
  onSearchChange,
}: {
  bar: RefObject<HTMLDivElement | null>
  graph: Graph
  search: ExplorerSearch
  onSearchChange: (next: ExplorerSearch, replace: boolean) => void
}) {
  const stage = useRef<HTMLElement>(null)
  const explorer = useRef<ExplorerHandle>(null)
  const { history } = useRouter()
  const latest = useRef({ search, onSearchChange })
  useEffect(() => {
    latest.current = { search, onSearchChange }
  })

  useEffect(() => {
    if (!stage.current || !bar.current) return
    const handle = mountExplorer(stage.current, graph, {
      bar: bar.current,
      search: latest.current.search,
      onSearchChange: (next, replace) =>
        latest.current.onSearchChange(next, replace),
      onBack: () => history.back(),
      canGoBack: () => history.canGoBack(),
    })
    explorer.current = handle
    return () => {
      explorer.current = null
      handle.destroy()
    }
  }, [bar, graph, history])

  useEffect(() => {
    explorer.current?.sync(search)
  }, [search])

  return <main className="stage" ref={stage} />
}
