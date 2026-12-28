import { Link } from '@tanstack/react-router'
import { DATASETS } from './datasets'

export function ExperimentList() {
  return (
    <section className="mt-8">
      <h2 className="text-2xl font-semibold">Graph explorer</h2>
      <p className="mt-1 max-w-prose">
        Put a card or a tag in the middle and see everything around it. Click
        any of those to go there, or measure the distance between any two.
      </p>
      <ul className="mt-4 grid max-w-4xl gap-4 sm:grid-cols-3">
        {DATASETS.map((d) => (
          <li key={d.id}>
            <Link
              to="/explorer/$dataset"
              params={{ dataset: d.id }}
              className="block h-full rounded-lg border border-gray-300 p-4 hover:bg-gray-100"
            >
              <span className="font-semibold">{d.title}</span>
              <span className="mt-1 block text-sm text-gray-600">
                {d.blurb}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
