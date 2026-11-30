import { describe, expect, it } from 'bun:test'
import { readShelves, withBought, withWorn } from './effectsData'

const raw = {
  shelves: [
    {
      kind: 'kill_effect',
      title: 'Убийство',
      equipped: null,
      items: [
        { code: 'FX_KILL_ANGEL', style: 'angel', name: 'Ангел', rarity: 'LEGENDARY', price: 2800, plus: true, owned: false, equipped: false },
        { code: 'BAD', style: 'x', name: 'x', rarity: 'COMMON', price: 0, owned: false, equipped: false },
      ],
    },
    { kind: 'unknown', items: [] },
    { kind: 'aura', title: 'Аура', items: [] },
  ],
}

describe('effectsData', () => {
  it('читает витрину и отбрасывает кривое и пустое', () => {
    const shelves = readShelves(raw)
    expect(shelves).toHaveLength(1)
    expect(shelves[0].items.map((i) => i.code)).toEqual(['FX_KILL_ANGEL'])
    expect(shelves[0].items[0].plus).toBe(true)
    expect(readShelves(null)).toEqual([])
  })

  it('куплено - своё, и сразу надето, если просили', () => {
    const bought = withBought(readShelves(raw), 'FX_KILL_ANGEL', true)
    expect(bought[0].items[0]).toMatchObject({ owned: true, equipped: true })
    expect(bought[0].equipped).toBe('FX_KILL_ANGEL')
    const off = withWorn(bought, 'kill_effect', null)
    expect(off[0].items[0].equipped).toBe(false)
    expect(off[0].items[0].owned).toBe(true)
  })
})
