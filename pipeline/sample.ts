/**
 * Writes public/data/sample.json: a tiny hand-written card/tag graph so the app
 * and the tests work before any real data has been fetched.
 *
 * The tags are written from memory in the style of Scryfall Tagger's function
 * tags. They are illustrative, NOT a copy of Tagger data.
 */
import { GraphBuilder } from './lib/builder'

const CARDS: Record<string, string[]> = {
  'Sol Ring': ['mana rock', 'ramp', 'fast mana'],
  'Mana Crypt': ['mana rock', 'ramp', 'fast mana'],
  'Arcane Signet': ['mana rock', 'ramp', 'color fixing'],
  'Fellwar Stone': ['mana rock', 'ramp', 'color fixing'],
  'Llanowar Elves': ['mana dork', 'ramp'],
  'Birds of Paradise': ['mana dork', 'ramp', 'color fixing'],
  'Lotus Cobra': ['mana dork', 'ramp', 'landfall', 'color fixing'],
  'Rampant Growth': ['land ramp', 'ramp'],
  Cultivate: ['land ramp', 'ramp', 'color fixing'],
  "Kodama's Reach": ['land ramp', 'ramp', 'color fixing'],
  'Sakura-Tribe Elder': ['land ramp', 'ramp', 'sacrifice outlet'],
  'Solemn Simulacrum': [
    'land ramp',
    'ramp',
    'card draw',
    'etb trigger',
    'death trigger',
  ],
  'Command Tower': ['color fixing'],
  'Swords to Plowshares': [
    'removal',
    'spot removal',
    'creature removal',
    'exile',
  ],
  'Path to Exile': ['removal', 'spot removal', 'creature removal', 'exile'],
  'Beast Within': [
    'removal',
    'spot removal',
    'permanent removal',
    'token maker',
  ],
  'Chaos Warp': ['removal', 'spot removal', 'permanent removal'],
  'Wrath of God': ['removal', 'board wipe', 'creature removal'],
  'Blasphemous Act': ['removal', 'board wipe', 'creature removal'],
  'Cyclonic Rift': ['removal', 'board wipe', 'bounce'],
  Counterspell: ['counterspell'],
  'Mana Drain': ['counterspell', 'ramp'],
  'Swan Song': ['counterspell', 'token maker'],
  'Rhystic Study': ['card draw', 'tax'],
  'Mystic Remora': ['card draw', 'tax'],
  'Smothering Tithe': ['tax', 'treasure maker', 'ramp', 'token maker'],
  'Dockside Extortionist': [
    'treasure maker',
    'ramp',
    'fast mana',
    'token maker',
    'etb trigger',
  ],
  Brainstorm: ['card draw', 'cantrip', 'topdeck manipulation'],
  Ponder: ['card draw', 'cantrip', 'topdeck manipulation'],
  "Sensei's Divining Top": ['topdeck manipulation'],
  'Demonic Tutor': ['tutor'],
  'Vampiric Tutor': ['tutor', 'topdeck manipulation'],
  'Enlightened Tutor': ['tutor', 'topdeck manipulation'],
  'Eternal Witness': ['recursion', 'etb trigger'],
  Reanimate: ['reanimation', 'recursion'],
  'Animate Dead': ['reanimation', 'recursion'],
  'Lightning Greaves': ['equipment', 'haste enabler', 'protection'],
  'Swiftfoot Boots': ['equipment', 'haste enabler', 'protection'],
  'Heroic Intervention': ['protection'],
  Skullclamp: ['equipment', 'card draw'],
  "Ashnod's Altar": ['sacrifice outlet', 'ramp'],
  'Viscera Seer': ['sacrifice outlet', 'topdeck manipulation'],
  'Blood Artist': ['aristocrat', 'death trigger', 'drain'],
  'Zulaport Cutthroat': ['aristocrat', 'death trigger', 'drain'],
  'Craterhoof Behemoth': ['finisher', 'etb trigger', 'pump'],
  "Thassa's Oracle": ['win condition', 'etb trigger'],
  'Laboratory Maniac': ['win condition'],
  'Doubling Season': ['token doubler', 'counter doubler'],
  'Parallel Lives': ['token doubler'],
  'Avenger of Zendikar': ['token maker', 'landfall', 'etb trigger', 'finisher'],
  'Scute Swarm': ['token maker', 'landfall'],
  'Storm Crow': ['vanilla-ish flyer'],
}

const b = new GraphBuilder(
  {
    id: 'sample',
    title: 'Sample (hand-written)',
    source:
      'Hand-written illustrative data. Not real Scryfall Tagger or EDHREC data.',
    notes: 'Run `pnpm data:tagger` or `pnpm data:edhrec` for the real thing.',
  },
  [
    { id: 'card', label: 'Card', plural: 'Cards' },
    { id: 'tag', label: 'Tag', plural: 'Tags' },
  ],
)

for (const [name, tags] of Object.entries(CARDS)) {
  const card = b.node('card', name.toLowerCase(), name)
  for (const tag of tags)
    b.edge(card, b.node('tag', tag.replace(/ /g, '-'), tag))
}

const out = new URL('../public/data/sample.json', import.meta.url).pathname
b.write(out)
console.log(`wrote ${out}: ${b.nodeCount} nodes, ${b.edgeCount} edges`)
