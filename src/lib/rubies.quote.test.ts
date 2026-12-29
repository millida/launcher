import { describe, expect, mock, test } from 'bun:test'

const asked: string[] = []
const card = (code: string, price: number, more: object = {}) => ({ item: { code }, price, basePrice: 270, discountPct: 0, owned: false, leavesAt: '2999-01-01T00:00:00Z', ...more })
let shop: unknown = null
mock.module('./api', () => ({
  invalidateSharedGet: () => {},
  api: async (path: string) => {
    asked.push(path)
    if (path === '/rubies/shop') {
      if (!shop) throw new Error('503')
      return shop
    }
    const codes = decodeURIComponent(path.split('codes=')[1] ?? '').split(',')
    const gone = (c: string) => c === 'GONE' || c === 'OWNED' || c === 'CAL'
    return {
      prices: Object.fromEntries(codes.map((c) => [c, gone(c) ? null : c === 'ZERO' ? 0 : 270])),
      why: Object.fromEntries(codes.filter(gone).map((c) => [c, c === 'OWNED' ? 'owned' : c === 'CAL' ? 'calendar' : 'off'])),
    }
  },
}))

const { quoteWardrobe, quoteWardrobeWhy } = await import('./rubies')
const { cheapest, quoteFitting, shelfOffers } = await import('./shelfPrice')

describe('quoteWardrobe', () => {
  test('the price is the number the service quoted, in batches it accepts', async () => {
    asked.length = 0
    const many = Array.from({ length: 41 }, (_, i) => 'CAPE~c' + i)
    const got = await quoteWardrobe(['CAPE~red', 'CAPE~red', 'GONE', 'ZERO', ...many])
    expect(asked.length, 'the service takes at most 40 codes at once').toBe(2)
    expect(asked.every((p) => p.startsWith('/rubies/shop/quote?source=wardrobe&codes=')), 'always the wardrobe source').toBe(true)
    expect(got.get('CAPE~red'), 'the quoted number goes into expect as is').toBe(270)
    expect(got.get('GONE'), 'null: not on sale or already bought, nothing to offer').toBeNull()
    expect(got.get('ZERO'), 'a zero price is a data fault, never sold').toBeNull()
    expect(got.size, 'a repeated code is asked once').toBe(44)
  })

  test('a code with a tilde reaches the query encoded', async () => {
    asked.length = 0
    await quoteWardrobe(['A B~x'])
    expect(asked[0]).toBe('/rubies/shop/quote?source=wardrobe&codes=A%20B~x')
  })

  test('a refused code comes back with its reason', async () => {
    const got = await quoteWardrobeWhy(['OWNED', 'CAL', 'GONE', 'CAPE~red'])
    expect([...got.why.entries()]).toEqual([['OWNED', 'owned'], ['CAL', 'calendar'], ['GONE', 'off']])
    expect(got.prices.get('CAL')).toBeNull()
    expect(got.why.has('CAPE~red'), 'a sellable code has no reason').toBe(false)
  })
})

describe('an item of the day bought from the fitting room', () => {
  const day = (over: object = {}) => ({ day: { featured: null, deal: null, items: [], forYou: [], refreshAt: '', ...over }, nightMarket: null })

  test('costs what its card in the shop says, and is bought from that shelf', async () => {
    shop = day({ items: [card('CAPE~red', 190)] })
    const got = await quoteFitting(['CAPE~red', 'CAPE~blue', 'OWNED'])
    expect(got.get('CAPE~red')).toEqual({ price: 190, source: 'day' })
    expect(got.get('CAPE~blue'), 'another colorway has no discount').toEqual({ price: 270, source: 'wardrobe' })
    expect(got.get('OWNED'), 'not for sale stays not for sale').toBeNull()
  })

  test('the shop did not answer: the wardrobe price stays and the purchase goes on', async () => {
    shop = null
    expect((await quoteFitting(['CAPE~red'])).get('CAPE~red')).toEqual({ price: 270, source: 'wardrobe' })
  })

  test('the cheapest shelf wins; a card that left, is owned or has no price does not count', () => {
    const now = Date.parse('2026-12-25T18:00:00Z')
    const shelves = shelfOffers(
      {
        ...day({ featured: card('A', 200), items: [card('A', 150), card('B', 90, { leavesAt: '2026-12-25T17:00:00Z' }), card('C', 90, { owned: true }), card('D', 0)] }),
        nightMarket: { endsAt: '', cards: [card('A', 120)] },
      } as never,
      now,
    )
    expect([...shelves]).toEqual([['A', { price: 120, source: 'night' }]])
  })

  test('a shelf that is not cheaper than the wardrobe does not change the source', () => {
    const shelves = new Map([['A', { price: 300, source: 'forYou' as const }]])
    expect(cheapest(shelves, 'A', 270)).toEqual({ price: 270, source: 'wardrobe' })
    expect(cheapest(shelves, 'A', null)).toBeNull()
  })
})
