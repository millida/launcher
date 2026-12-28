import { afterAll, expect, test } from 'bun:test'

// 22.12.2026: показ брал рубины из своего списка, а цены — из живого прайса, и 1 300 рубинов стоили 349 ₽.
const RULES = { packs: { items: [{ code: 'pouch', title: 'Мешочек', rubies: 2500, kopecks: 34900 }, { code: 'bag', title: 'Кошель', rubies: 1375, kopecks: 19900 }] } }
const ITEMS = Array.from({ length: 80 }, (_, i) => ({ id: 'ITEM_' + i, name: 'Вещь ' + i, slot: ['HAT', 'WINGS', 'BACK', 'PET', 'CAPE'][i % 5], priceRubies: [150, 350, 1400, 2800, 4500][i % 5], access: 'PURCHASE', channel: 'SHOP', preview: null }))
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string) =>
  new Response(JSON.stringify(String(url).includes('/rubies/rules') ? RULES : String(url).includes('/cosmetics/catalog') ? { items: ITEMS } : []), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
process.env.DEV = '1'
const mem = new Map<string, string>()
Object.assign(globalThis, {
  window: globalThis,
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  location: { search: '?preview=user', origin: 'http://x' },
})
afterAll(() => void (globalThis.fetch = realFetch))

test('демо: у каждого пакета рубинов цена из прайса — цена этого же пакета', async () => {
  const { demoAnswer } = await import('./demo')
  const shop = (await demoAnswer('/rubies/shop')) as { packs: { code: string; rubies: number; kopecks: number }[] }
  const prices = (await demoAnswer('/pricing')) as { rubies: { code: string; quote: { priceMinor: number } }[] }
  const byCode = new Map(prices.rubies.map((x) => [x.code, x.quote.priceMinor]))
  expect(shop.packs.filter((p) => p.code !== 'starter').map((p) => [p.code, p.rubies])).toEqual([['pouch', 2500], ['bag', 1375]])
  for (const p of shop.packs) expect(byCode.get(p.code)).toBe(p.kopecks)
})
