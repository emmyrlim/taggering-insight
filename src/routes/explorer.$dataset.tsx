import { createFileRoute, notFound } from '@tanstack/react-router'

import { GraphExplorer } from '#/modules/graph-lab/GraphExplorer'
import { findDataset } from '#/modules/graph-lab/datasets'
import type { ExplorerSearch } from '#/modules/graph-lab/explorer'

export const Route = createFileRoute('/explorer/$dataset')({
  // An imperative drawing and a multi-megabyte dataset: nothing to render on the server.
  ssr: false,
  validateSearch: (search: Record<string, unknown>): ExplorerSearch => {
    const text = (value: unknown) =>
      typeof value === 'string' && value !== '' ? value : undefined
    const hub = Number(search.hub)
    return {
      sel: text(search.sel),
      view: search.view === 'distance' ? 'distance' : undefined,
      a: text(search.a),
      b: text(search.b),
      metric: search.metric === 'specific' ? 'specific' : undefined,
      hub: hub > 0 ? hub : undefined,
    }
  },
  loader: ({ params }) => {
    const dataset = findDataset(params.dataset)
    if (!dataset) throw notFound()
    return { dataset }
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [{ title: `${loaderData.dataset.title} explorer · taggering-insight` }]
      : [],
  }),
  component: Explorer,
})

function Explorer() {
  const { dataset } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <GraphExplorer
      dataset={dataset}
      search={search}
      onSearchChange={(next, replace) =>
        navigate({ search: next, replace, resetScroll: false })
      }
    />
  )
}
