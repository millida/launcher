import { describe, expect, test } from 'bun:test'
import type { Rarity, SetColorwayView } from '../../lib/rubies'
import { apartSum, setKey, wornOf } from './setFit'

const x = (code: string, slot: string, price: number, rarity: Rarity = 'COMMON', owned = true) => ({
  item: { code, name: code, slot, rarity, preview: null },
  price,
  owned,
})
const way = (items: ReturnType<typeof x>[]): SetColorwayView => ({
  name: '',
  color: null,
  items,
  fullPrice: 0,
  price: 0,
  discountPct: 0,
  have: items.length,
})

describe('wornOf: что из набора встаёт на персонажа', () => {
  test('обычный набор надевается целиком', () => {
    const w = way([x('HAT_A', 'HAT', 100), x('WINGS_A', 'WINGS', 200), x('PET_A', 'PET', 150)])
    expect(wornOf({}, w).map((i) => i.code)).toEqual(['HAT_A', 'WINGS_A', 'PET_A'])
  })

  test('«Вся зима» (bundle): по одной вещи на место, самая дорогая, при равной цене — редкая', () => {
    const w = way([
      x('HAT_CHEAP', 'HAT', 100),
      x('HAT_TOP', 'HAT', 300),
      x('WINGS_COMMON', 'WINGS', 200),
      x('WINGS_EPIC', 'WINGS', 200, 'EPIC'),
      x('AURA_A', 'AURA', 50),
    ])
    const got = wornOf({ bundle: true }, w).map((i) => i.code)
    expect(got).toEqual(['HAT_TOP', 'WINGS_EPIC', 'AURA_A'])
    expect(new Set(wornOf({ bundle: true }, w).map((i) => i.slot)).size).toBe(got.length)
  })

  test('два предмета на одно место без пометки bundle — тоже по одному на место', () => {
    const w = way([x('HAT_A', 'HAT', 100), x('HAT_B', 'HAT', 400), x('PET_A', 'PET', 150)])
    expect(wornOf(undefined, w).map((i) => i.code)).toEqual(['HAT_B', 'PET_A'])
  })

  test('костюм закрывает верх и штаны', () => {
    const w = way([x('SUIT', 'FULL_BODY', 500), x('TOP_A', 'TOP', 100), x('PANTS_A', 'PANTS', 100), x('HAT_A', 'HAT', 100), x('HAT_B', 'HAT', 90)])
    expect(wornOf({ bundle: true }, w).map((i) => i.code)).toEqual(['SUIT', 'HAT_A'])
  })

  test('гардероб (ownedFirst): на место встаёт своя вещь, а не дорогая чужая', () => {
    const w = way([x('HAT_MINE', 'HAT', 100), x('HAT_SHOP', 'HAT', 900, 'EPIC', false), x('PET_A', 'PET', 10, 'COMMON', false), x('PET_B', 'PET', 20, 'COMMON', false)])
    expect(wornOf({ bundle: true }, w, { ownedFirst: true }).map((i) => i.code)).toEqual(['HAT_MINE', 'PET_B'])
    expect(wornOf({ bundle: true }, w).map((i) => i.code)).toEqual(['HAT_SHOP', 'PET_B'])
  })
})

test('зачёркнутая цена набора — только недостающие вещи: 1 150 с двумя своими → 850', () => {
  const w = way([x('A', 'HAT', 350, 'COMMON', false), x('B', 'BACK', 150, 'COMMON', false), x('C', 'HEAD', 350, 'COMMON', false), x('D', 'TOP', 150), x('E', 'PANTS', 150)])
  expect(apartSum(w)).toBe(850)
})

describe('setKey: an unfinished payment returns to its own set', () => {
  const key = (id: string, name: string) => setKey({ id } as Parameters<typeof setKey>[0], { name } as Parameters<typeof setKey>[1])

  test('each colorway of a set is a payment of its own', () => {
    expect([key('fire_lord', 'soul'), key('fire_lord', 'gold'), key('cat', '')]).toEqual(['set:fire_lord~soul', 'set:fire_lord~gold', 'set:cat'])
  })
})

test('a helmet and halo compete for one position in set previews', () => {
  const w = way([x('halo', 'HAT', 100), x('helmet', 'HEAD', 200, 'COMMON', false)])
  expect(wornOf({}, w).map((i) => i.slot)).toEqual(['HEAD'])
  const mixed = way([x('halo', 'HAT', 100), x('helmet', 'HEAD', 200), x('suit', 'FULL_BODY', 200), x('top', 'TOP', 100)])
  expect(wornOf({}, mixed).map((i) => i.slot)).toEqual(['HEAD', 'FULL_BODY', 'TOP'])
  expect(wornOf({}, w, { ownedFirst: true }).map((i) => i.slot)).toEqual(['HAT'])
})
