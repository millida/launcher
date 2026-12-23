import { describe, expect, test } from 'bun:test'
import type { FragmentCard, Rarity } from '../../lib/rubies'
import { almostDone, isAlmost, rememberTopUpReturn, RETURN_TTL_MS, takeTopUpReturn, useTopUpReturn, wayOf } from './almostDone'

const card = (code: string, have: number, need: number, extra: Partial<FragmentCard> = {}, rarity: Rarity = 'COMMON'): FragmentCard => ({
  item: { code, name: code, slot: 'HAT', rarity, preview: null },
  have,
  need,
  topUp: 10,
  ...extra,
})

describe('which started items the «Почти собрано» block offers', () => {
  const cases: { have: number; need: number; want: boolean; why: string }[] = [
    { have: 14, need: 15, want: true, why: 'one fragment short is offered whatever the share' },
    { have: 349, need: 350, want: true, why: 'one fragment short of a relic is offered as well' },
    { have: 12, need: 15, want: true, why: 'exactly 80 % is close enough' },
    { have: 11, need: 15, want: false, why: 'below 80 % with more than one missing is not almost done' },
    { have: 96, need: 120, want: true, why: '80 % of a legendary cape counts' },
    { have: 15, need: 15, want: false, why: 'a complete item is already granted, nothing to buy' },
    { have: 0, need: 1, want: false, why: 'an item never started is not shown even when one fragment is missing' },
  ]
  for (const c of cases) test(c.why, () => expect(isAlmost(c), c.why).toBe(c.want))
})

describe('how a started item is completed', () => {
  test('a quoted price from the service is the purchase', () => {
    expect(wayOf(card('HAT', 14, 15, { topUp: 120 })), 'the button must carry the server quote, not a formula').toEqual({ kind: 'buy', price: 120 })
  })
  test('a season final is never promised for rubies', () => {
    expect(wayOf(card('NY26_FROST_CLOAK', 340, 350, { buyable: false }, 'RELIC'))?.kind, 'the service refuses to sell it, so the block explains the calendar').toBe('season')
  })
  test('a calendar item from the catalog is a season item too', () => {
    expect(wayOf(card('NY26_GARLAND', 39, 40), { calendar: { tier: 'free', day: 14 } })?.kind).toBe('season')
  })
  test('a case exclusive points to its case', () => {
    expect(wayOf(card('DRAGON~purple', 101, 120), { caseOnly: true, caseCode: 'pets' }), 'the service refuses case exclusives, so the block leads to the case').toEqual({ kind: 'chest', chest: 'pets' })
  })
  test('a shop relic without catalog data still drops only from the mythic case', () => {
    expect(wayOf(card('SOME_RELIC', 349, 350, {}, 'RELIC'))?.kind).toBe('chest')
  })
  test('an event relic in the catalog is not taken for a case item', () => {
    expect(wayOf(card('EVENT_RELIC', 349, 350, { topUp: 40 }, 'RELIC'), { channel: 'EVENT' })).toEqual({ kind: 'buy', price: 40 })
  })
  test('an old service without a price offers nothing', () => {
    expect(wayOf(card('HAT', 14, 15, { topUp: undefined })), 'no quote means no promise of a price').toBeNull()
  })
})

describe('order and size of the block', () => {
  test('closest first, items not close enough and without a way are dropped, at most four', () => {
    const list = [
      card('A', 12, 15),
      card('B', 14, 15),
      card('C', 349, 350),
      card('D', 5, 15),
      card('E', 13, 15),
      card('F', 99, 120),
      card('G', 14, 15, { topUp: 0 }),
    ]
    expect(almostDone(list).map((x) => x.card.item.code), 'the nearest item must lead, the block stays small').toEqual(['C', 'B', 'E', 'F'])
  })
  test('missing fragments are counted for the label', () => {
    expect(almostDone([card('B', 14, 15)])[0]?.missing).toBe(1)
  })
  test('nothing almost done gives an empty block, which the shop hides', () => {
    expect(almostDone([card('D', 5, 15)])).toEqual([])
  })
})

describe('coming back to the item after buying rubies', () => {
  test('returns once the balance covers the price, then forgets it', () => {
    rememberTopUpReturn({ code: 'HAT', name: 'Hat', price: 120, from: 'shop' }, 1000)
    expect(takeTopUpReturn(100, 2000), 'not enough yet: keep waiting').toBeNull()
    expect(takeTopUpReturn(150, 3000)?.code, 'enough: lead back to the item').toBe('HAT')
    expect(takeTopUpReturn(150, 4000), 'a second balance update must not lead back again').toBeNull()
  })
  test('an old request is dropped instead of jumping later', () => {
    rememberTopUpReturn({ code: 'HAT', name: 'Hat', price: 120, from: 'wardrobe' }, 1000)
    expect(takeTopUpReturn(500, 1000 + RETURN_TTL_MS + 1)).toBeNull()
    expect(useTopUpReturn.getState().ret).toBeNull()
  })
})
