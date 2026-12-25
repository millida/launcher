import { describe, expect, test } from 'bun:test'
import type { CosmeticItem } from '../../lib/gameProfile'
import type { ShopCard, ShopDay } from '../../lib/rubies'
import { bestsellers, dayOffers, liveOffer, shelvesOn } from './shelfPicks'

const card = (code: string, price: number, discountPct: number, more: Partial<ShopCard> = {}): ShopCard => ({ item: { code, name: code, slot: 'HAT', rarity: 'RARE', preview: null }, price, basePrice: price * 2, discountPct, owned: false, leavesAt: '', ...more })
const day = (over: Partial<ShopDay['day']>, night: ShopCard[] = []) => ({ day: { featured: null, deal: null, items: [], forYou: [], refreshAt: '', ...over }, nightMarket: night.length ? { endsAt: '', cards: night } : null }) as unknown as ShopDay
const item = (id: string, sold30d: number, more: Partial<CosmeticItem> = {}) => ({ id, name: id, slot: 'HAT', rarity: 'COMMON', priceRubies: 150, sold30d, ...more }) as CosmeticItem

describe('top shelves of the shop', () => {
  test('daily offers keep discounted items that are not owned, each once and at its best price', () => {
    const list = dayOffers(day({ featured: card('A', 100, 30), items: [card('B', 200, 0), card('C', 300, 20, { owned: true }), card('D', 400, 10)] }, [card('D', 350, 25), card('E', 90, 40)]))
    expect(list.map(([c, s]) => c.item.code + ':' + s)).toEqual(['A:featured', 'D:night', 'E:night'])
  })
  test('an item tried on from the daily offers is bought by its offer, never by the full price', () => {
    const now = day({ items: [card('BUTTERFLY', 490, 30)] })
    expect(liveOffer(now, 'BUTTERFLY', 'day')?.[0].price).toBe(490)
    expect(liveOffer(now, 'BUTTERFLY', 'wardrobe')).toBeNull()
    expect(liveOffer(day({}), 'BUTTERFLY', 'day')).toBeNull()
    expect(liveOffer(null, 'BUTTERFLY', 'day')).toBeNull()
  })
  test('bestsellers follow sales of 30 days and skip owned, subscription, chest-only and colour copies', () => {
    const list = bestsellers([item('A', 5), item('B', 50), item('B~RED', 40, { baseId: 'B' }), item('C', 90, { subShop: 'PLUS' }), item('D', 70, { caseOnly: true }), item('E', 60), item('F', 0), item('G', 30)], new Set(['E']), new Set(['G']), 8)
    expect(list.map((c) => c.id)).toEqual(['B', 'A'])
  })
  test('the control group keeps the old order', () => {
    expect(shelvesOn()).toBe(true)
    expect(shelvesOn({ shelves_v2: 'on' })).toBe(true)
    expect(shelvesOn({ shelves_v2: 'control' })).toBe(false)
    expect(shelvesOn({ gap_buy: 'control' })).toBe(true)
  })
})
