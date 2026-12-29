import { useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { LabPage } from './LabPage'
import { fetchGraph } from './datasets'
import type { DatasetSpec } from './datasets'
import type { Graph } from './core/graph'
import { mountExplorer } from './explorer'
import type { ExplorerHandle, ExplorerSearch } from './explorer'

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
    <LabPage dataset={dataset.id} tools={bar}>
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
    </LabPage>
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
