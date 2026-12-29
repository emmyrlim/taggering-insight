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
    /** Place in EDHREC's list of most played cards, 1 being the most played. Stops after the last node that has one. */
    rank?: (number | null)[]
    /** Colour identity of a card, one bit per colour in the order W U B R G (see colors.ts). Stops like `rank`. */
    identity?: (number | null)[]
    /** Other names the node is known by; searched alongside the label. */
    alt?: (string | null)[]
    /** One-line description (type line, tag description, ...). */
    info?: (string | null)[]
    /** Image URL. */
    img?: (string | null)[]
    /** External link. */
    url?: (string | null)[]
    /** Index of the card whose picture stands for this node (-1: none). */
    cover?: number[]
  }
  edges: {
    src: number[]
    dst: number[]
    /** Optional strength; higher is stronger. Ranks which neighbours are shown first; the distance metrics ignore it. */
    w?: number[]
    /**
     * Compact form for large unweighted graphs, added to src/dst: each entry is
     * [node, first neighbour, gap to the next neighbour, gap, ...], ascending.
     */
    lists?: number[][]
  }
  /**
   * Parent links between tags (`mana rock` sits under `mana producer`). A tag's
   * links are passed on to every tag above it when the graph is loaded, so they
   * are only stored once, on the most specific tag.
   */
  tree?: { child: number[]; parent: number[] }
}
