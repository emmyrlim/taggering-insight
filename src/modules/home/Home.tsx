import { Link } from '@tanstack/react-router'
import { LabPage } from '#/modules/graph-lab/LabPage'
import { COLOR_NAMES } from '#/modules/graph-lab/colors'
import { TagList } from '#/modules/tagging/TagList'
import { HomeSearch } from './HomeSearch'
import { HOME } from './data'
import type { ByColor } from './data'
import './home.css'

const fmt = new Intl.NumberFormat('en-US')
const { counts } = HOME

interface Row {
  title: string
  source: string
  dataset: string
  kind: string
  tags: ByColor
}

const ROWS: Row[] = [
  {
    title: 'What the cards do',
    source: `${fmt.format(counts.oracleTags)} oracle tags from Scryfall Tagger`,
    dataset: 'tagger',
    kind: 'otag',
    tags: HOME.does,
  },
  {
    title: 'What the art shows',
    source: `${fmt.format(counts.artTags)} art tags from Scryfall Tagger`,
    dataset: 'tagger',
    kind: 'atag',
    tags: HOME.shows,
  },
  {
    title: 'What decks are built around',
    source: `${fmt.format(counts.themes)} Commander themes from EDHREC`,
    dataset: 'edhrec',
    kind: 'tag',
    tags: HOME.builds,
  },
]

export function Home() {
  return (
    <LabPage className="home">
      <main>
        <section className="intro">
          <div>
            <h1>Tag visualizer for Magic: The Gathering cards</h1>
            <p className="lead">
              Put a card or a tag in the middle and see everything around it.
              Click any of those to go there, or measure the distance between
              any two.
            </p>
            <HomeSearch />
            <ul className="ways">
              <li>
                <Link to="/explorer/$dataset" params={{ dataset: 'tagger' }}>
                  Explore cards and tags
                </Link>
                {fmt.format(counts.cards)} cards
              </li>
              <li>
                <Link to="/explorer/$dataset" params={{ dataset: 'edhrec' }}>
                  Explore commanders and themes
                </Link>
                {fmt.format(counts.commanders)} commanders
              </li>
            </ul>
          </div>
          <TagList />
        </section>

        <section className="colors">
          <h2>What belongs to each color</h2>
          <p className="muted">
            The bar is how many of a tag’s cards have that color. Pick one to
            start from it.
          </p>
          {ROWS.map((row) => (
            <ColorRow key={row.title} row={row} />
          ))}
        </section>
      </main>
    </LabPage>
  )
}

function ColorRow({ row }: { row: Row }) {
  return (
    <section className="color-row">
      <header>
        <h3>{row.title}</h3>
        <p className="muted">{row.source}</p>
      </header>
      <div className="columns">
        {Object.entries(row.tags).map(([color, entries]) => (
          <div key={color} data-frame={color === 'C' ? 'A' : color}>
            <h4>
              <i className={`gem ${color}`} aria-hidden="true">
                {color}
              </i>
              {COLOR_NAMES[color]}
            </h4>
            <ul>
              {entries.map(([key, label, share]) => (
                <li key={key}>
                  <Link
                    to="/explorer/$dataset"
                    params={{ dataset: row.dataset }}
                    search={{ sel: `${row.kind}:${key}` }}
                    style={{ '--share': share / 100 } as React.CSSProperties}
                  >
                    <span className="name" title={label}>
                      {label}
                    </span>
                    <span>{share}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
