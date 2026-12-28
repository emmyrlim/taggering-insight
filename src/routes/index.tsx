import { createFileRoute } from '@tanstack/react-router'

import { ExperimentList } from '#/modules/graph-lab/ExperimentList'
import { TagList } from '#/modules/tagging/TagList'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">taggering-insight</h1>
      <p className="mt-2 text-lg">tag visualizer for magic the gathering cards</p>
      <ExperimentList />
      <div className="mt-8">
        <TagList />
      </div>
    </div>
  )
}
