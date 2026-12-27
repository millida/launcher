import { describe, expect, it } from 'bun:test'
import { readShelves, sortEffects, withBought, withWorn, type EffectCard } from './effectsData'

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

  it('строки о версиях игры и о замене берутся из ответа службы', () => {
    const item = { code: 'FX_KILL_HAMMER', style: 'hammer', name: 'Громовой молот', rarity: 'EPIC', price: 1400, note: 'С 1.15.2', ownedNote: 'Есть — вместо «Молнии»' }
    const read = (it: object) => readShelves({ shelves: [{ kind: 'kill_effect', items: [it] }] })[0].items[0]
    expect(read(item)).toMatchObject({ note: 'С 1.15.2', ownedNote: 'Есть — вместо «Молнии»' })
    expect(read({ ...item, note: 7, ownedNote: '' })).toMatchObject({ note: undefined, ownedNote: undefined })
  })

  it('куплено - своё, и сразу надето, если просили', () => {
    const bought = withBought(readShelves(raw), 'FX_KILL_ANGEL', true)
    expect(bought[0].items[0]).toMatchObject({ owned: true, equipped: true })
    expect(bought[0].equipped).toBe('FX_KILL_ANGEL')
    const off = withWorn(bought, 'kill_effect', null)
    expect(off[0].items[0].equipped).toBe(false)
    expect(off[0].items[0].owned).toBe(true)
  })

  it('витрина: сначала редкие и дорогие, по выбору — дешёвые', () => {
    const card = (code: string, rarity: EffectCard['rarity'], price: number): EffectCard => ({ code, style: code, name: code, rarity, price, plus: true, owned: false, equipped: false, viaPlus: false })
    const items = [card('a', 'COMMON', 150), card('b', 'LEGENDARY', 2800), card('c', 'RARE', 700), card('d', 'COMMON', 150)]
    expect(sortEffects(items, 'rare').map((i) => i.code)).toEqual(['b', 'c', 'a', 'd'])
    expect(sortEffects(items, 'cheap').map((i) => i.code)).toEqual(['a', 'd', 'c', 'b'])
  })

  it('скидка: прежняя цена и процент — только из верного ответа службы, без неё карточка прежняя', () => {
    const read = (it: object) => readShelves({ shelves: [{ kind: 'kill_effect', items: [{ code: 'FX_KILL_STORM', style: 'storm', name: 'Портал и смерч', rarity: 'EPIC', price: 1120, ...it }] }] })[0].items[0]
    const sale = { pct: 20, endsAt: '2027-01-02T21:00:00.000Z' }
    expect(read({ priceWas: 1400, sale })).toMatchObject({ price: 1120, cut: { was: 1400, pct: 20 } })
    for (const wrong of [{}, { priceWas: 1400 }, { sale }, { priceWas: 1120, sale }, { priceWas: '1400', sale }, { priceWas: 1400, sale: { ...sale, pct: 100 } }, { priceWas: 1400, sale: 'да' }]) expect(read(wrong).cut).toBeUndefined()
  })
})
