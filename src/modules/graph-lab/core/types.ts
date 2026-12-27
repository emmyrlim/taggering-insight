/**
 * On-disk graph format shared by every dataset and every experiment.
 *
 * Columnar so it stays compact for ~10^5 nodes / ~10^6 edges and loads straight
 * into typed arrays. All graphs are undirected.
 */
export interface KindSpec {
  /** Stable id, e.g. "card", "tag", "commander". */
  id: string
  /** Singular display name. */
  label: string
  /** Plural display name. */
  plural: string
}

export interface GraphMeta {
  id: string
  title: string
  /** Where the data came from (shown in the UI as attribution). */
  source: string
  builtAt: string
  notes?: string
  /** Node to open on, as "<kind id>:<key>". Defaults to the most popular node of the first kind. */
  start?: string
  /** What an edge strength means in this dataset, e.g. "synergy". */
  weightLabel?: string
}

export interface GraphFile {
  meta: GraphMeta
  kinds: KindSpec[]
  nodes: {
    /** Index into `kinds`. */
    kind: number[]
    label: string[]
    /** Stable id within its kind (oracle id, slug, ...). */
    key: string[]
    /** Popularity: higher is more prominent. Used to rank capped neighbour lists. Defaults to degree. */
    pop?: number[]
    /** Other names the node is known by; searched alongside the label. */
    alt?: (string | null)[]
    /** One-line description (type line, tag description, ...). */
    info?: (string | null)[]
    /** Image URL. */
    img?: (string | null)[]
    /** External link. */
    url?: (string | null)[]
  }
  edges: {
    src: number[]
    dst: number[]
    /** Optional strength; higher is stronger. Ranks which neighbours are shown first; the distance metrics ignore it. */
    w?: number[]
  }
}
