import { Link } from '@tanstack/react-router'
import type { ReactNode, RefObject } from 'react'
import { DATASETS } from './datasets'
import '@fontsource/alegreya-sans/500.css'
import '@fontsource/alegreya-sans/800.css'
import '@fontsource-variable/newsreader/wght.css'
import '@fontsource-variable/newsreader/wght-italic.css'
import './graph-lab.css'

interface LabPageProps {
  className?: string
  /** Id of the dataset on screen, if any. */
  dataset?: string
  /** An empty strip of the top bar, for a page that fills it itself. */
  tools?: RefObject<HTMLDivElement | null>
  children: ReactNode
}

/** What every page has in common: the top bar, the lettering and colours, and the small print. */
export function LabPage({
  className = '',
  dataset,
  tools,
  children,
}: LabPageProps) {
  // A page without tools has a title of its own.
  const Site = tools ? 'h1' : 'p'
  return (
    <div className={`graph-lab ${className}`}>
      <header className="topbar">
        <Site className="site">
          <Link to="/">taggering-insight</Link>
        </Site>
        {tools && <div className="bar-tools" ref={tools} />}
        <nav className="datasets" aria-label="Dataset">
          {DATASETS.map((d) =>
            d.id === dataset ? (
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

      {children}

      <footer className="legal muted">
        Data from Scryfall, Scryfall Tagger and EDHREC. Unofficial Fan Content
        permitted under the Fan Content Policy. Not approved/endorsed by
        Wizards. Portions of the materials used are property of Wizards of the
        Coast. ©Wizards of the Coast LLC.
      </footer>
    </div>
  )
}
