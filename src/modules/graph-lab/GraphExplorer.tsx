import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { DATASETS, fetchGraph } from './datasets'
import type { DatasetSpec } from './datasets'
import type { Graph } from './core/graph'
import { mountExplorer } from './explorer'
import type { ExplorerSearch } from './explorer'
import './graph-lab.css'

interface GraphExplorerProps {
  dataset: DatasetSpec
  search: ExplorerSearch
  onSearchChange: (next: ExplorerSearch) => void
}

export function GraphExplorer({
  dataset,
  search,
  onSearchChange,
}: GraphExplorerProps) {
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
        <span className="muted topbar-sub">Neighbourhood explorer</span>
        <nav className="segmented" aria-label="Dataset">
          {DATASETS.map((d) =>
            d.id === dataset.id ? (
              <span key={d.id} className="active" aria-current="page">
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
 * Hands an element over to the explorer, which draws on a canvas and manages
 * its own DOM. The page address only seeds it: after that the explorer owns its
 * state and reports changes, so re-renders must not remount it.
 */
function ExplorerStage({
  graph,
  search,
  onSearchChange,
}: {
  graph: Graph
  search: ExplorerSearch
  onSearchChange: (next: ExplorerSearch) => void
}) {
  const stage = useRef<HTMLElement>(null)
  const latest = useRef({ search, onSearchChange })
  useEffect(() => {
    latest.current = { search, onSearchChange }
  })

  useEffect(() => {
    if (!stage.current) return
    return mountExplorer(stage.current, graph, {
      search: latest.current.search,
      onSearchChange: (next) => latest.current.onSearchChange(next),
    })
  }, [graph])

  return <main className="stage" ref={stage} />
}
