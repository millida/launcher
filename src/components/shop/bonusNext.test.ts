import { describe, expect, test } from 'bun:test'
import type { ShopCard, ShopSource } from '../../lib/rubies'
import { bonusNext } from './bonusNext'

const card = (code: string, price: number, rarity: string, more: Partial<ShopCard> = {}, slot = 'WINGS'): [ShopCard, ShopSource] => [
  { item: { code, name: code, slot, rarity, preview: '/p.png' }, price, basePrice: price * 1.25, discountPct: 20, owned: false, leavesAt: '', ...more } as ShopCard,
  'day',
]

describe('what the hero tries on after the daily bonus', () => {
  test('enough rubies: the rarest thing he can pay for, nothing is missing', () => {
    const got = bonusNext([card('A', 100, 'COMMON'), card('B', 900, 'EPIC'), card('C', 5000, 'MYTHIC')], 1000)
    expect([got?.card.item.code, got?.short]).toEqual(['B', 0])
  })
  test('not enough for anything: the nearest one and exactly how much is missing', () => {
    const got = bonusNext([card('A', 500, 'COMMON'), card('B', 900, 'EPIC')], 420)
    expect([got?.card.item.code, got?.short]).toEqual(['A', 80])
  })
  test('own things and things the hero cannot show are not offered', () => {
    expect(bonusNext([card('A', 10, 'EPIC', { owned: true }), card('B', 10, 'EPIC', {}, 'EMOTE')], 1000)).toBeNull()
  })
})
