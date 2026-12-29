import { describe, expect, it } from 'vitest'
import { fold, searchNames } from '../src/modules/graph-lab/core/search'
import { NameIndex } from '../src/modules/home/names'

const index = new NameIndex([
  {
    dataset: 'tagger',
    kind: 'card',
    label: 'Card',
    names: ['Sol Ring', "Y'shtola, Night's Blessed", 'Lim-Dûl the Necromancer'],
    frames: 'A M B',
    keys: {},
    alts: {},
  },
  {
    dataset: 'tagger',
    kind: 'otag',
    label: 'Oracle tag',
    names: ['ramp', 'mana ring', "synergy-urza's", 'sols'],
    frames: 'G A A A',
    counts: [30, 20, 10, 5],
    unit: 'cards',
    keys: { 2: 'synergy-urza-s' },
    alts: { 0: 'Acceleration' },
  },
])
const find = (query: string) =>
  searchNames(index, query).map((i) => index.at(i).label)

describe('search', () => {
  it('ignores accents, apostrophes and case', () => {
    expect(fold('Y’shtola')).toBe('yshtola')
    expect(find('yshtola')).toEqual(["Y'shtola, Night's Blessed"])
    expect(find('Y’SHTOLA')).toEqual(["Y'shtola, Night's Blessed"])
    expect(find('lim-dul')).toEqual(['Lim-Dûl the Necromancer'])
  })

  it('puts the start of a name first, then other names last', () => {
    expect(find('r')[0]).toBe('ramp')
    expect(find('ring')).toEqual(['Sol Ring', 'mana ring'])
    expect(find('accel')).toEqual(['ramp'])
    expect(find('sol')).toEqual(['sols', 'Sol Ring'])
  })

  it('finds nothing for an empty search', () => {
    expect(find('  ')).toEqual([])
    expect(find("'")).toEqual([])
  })

  it('knows where each name leads', () => {
    const [urza] = searchNames(index, 'urzas').map((i) => index.at(i))
    expect(urza).toMatchObject({ key: 'synergy-urza-s', frame: 'A', count: 10 })
    expect(index.at(1).key).toBe('yshtola-nights-blessed')
  })
})
