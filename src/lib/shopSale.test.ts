import { describe, expect, mock, test } from 'bun:test'
import type { CosmeticItem } from './gameProfile'
import { priceCut, quoteCut, saleOver, setSaleClock, settleSale } from './shopSale'

let served: { items: unknown[] } = { items: [] }
mock.module('../state/accounts', () => ({ getAccount: () => null, lookOwner: () => '' }))
mock.module('./idbCache', () => ({ idbGet: async () => null, idbSet: async () => {} }))
mock.module('./api', () => ({ hasMillidaAccount: () => false, api: async (path: string) => (path === '/rubies/popularity' ? null : served) }))

const { expandCatalog, loadCosmeticCatalog, refreshCosmeticCatalog } = await import('./gameProfile')
const { movedItemPrice } = await import('./rubies')

const END = '2027-01-02T21:00:00.000Z'
const during = Date.parse('2026-12-31T12:00:00Z')
const after = Date.parse(END)
/** Как каталог шлёт вещь за 150 во время скидки (millida-services #632). */
const hat = (over: Partial<CosmeticItem> = {}): CosmeticItem =>
  ({ id: 'BLACK_CAT_HAT', name: 'Шапка', slot: 'HAT', access: 'PURCHASE', priceRubies: 120, priceWas: 150, sale: { pct: 20, endsAt: END }, priceRise: { at: END, pct: 25 }, ...over }) as CosmeticItem

describe('скидка магазина', () => {
  test('идёт: новая цена, прежняя рядом, плашки «Цена +25 %» нет', () => {
    const x = settleSale(hat(), during)
    expect([x.priceRubies, priceCut(x), x.priceRise]).toEqual([120, { was: 150, pct: 20 }, undefined])
  })

  test('кончилась, а каталог прежний: цена вернулась, от скидки ничего не осталось', () => {
    const x = settleSale(hat({ variants: [{ name: 'red', price: 120, priceWas: 150 }, { name: 'gift', price: 0 }] }), after)
    expect(x).toEqual(expect.objectContaining({ priceRubies: 150, variants: [{ name: 'red', price: 150 }, { name: 'gift', price: 0 }] }))
    expect([x.sale, x.priceWas, x.priceRise, priceCut(x)]).toEqual([undefined, undefined, undefined, null])
  })

  test('последняя миллисекунда ещё со скидкой, следующая уже нет', () => {
    expect([saleOver({ pct: 20, endsAt: END }, after - 1), saleOver({ pct: 20, endsAt: END }, after)]).toEqual([false, true])
  })

  test('у каждой расцветки своя прежняя цена; развёрнутый каталог возвращает её так же', () => {
    const list = expandCatalog([settleSale(hat({ id: 'WINGS', variants: [{ name: 'black', price: 120, priceWas: 150 }, { name: 'gold', price: 560, priceWas: 700 }] }), during)])
    expect(list.map((x) => [x.priceRubies, priceCut(x)?.was])).toEqual([[120, 150], [560, 700]])
    expect(list.map((x) => settleSale(x, after).priceRubies)).toEqual([150, 700])
  })

  test('расцветка только из ящика без цены: ни прежней цены, ни метки', () => {
    const [, chest] = expandCatalog([settleSale(hat({ id: 'WINGS', variants: [{ name: 'black', price: 120, priceWas: 150 }, { name: 'void', price: 0 }] }), during)])
    expect([chest!.priceRubies, priceCut(chest)]).toEqual([undefined, null])
  })

  test('вещь без скидки не меняется, а кривые числа скидкой не считаются', () => {
    const plain = hat({ priceWas: undefined, sale: undefined, priceRise: { at: END, pct: 25 }, priceRubies: 150 })
    expect(settleSale(plain, during)).toBe(plain)
    expect(priceCut(settleSale(hat({ priceWas: 100 }), during))).toBeNull()
  })

  test('отказ «цена изменилась» узнаётся и через ядро, и в браузере; другой отказ — нет', () => {
    expect([movedItemPrice(new Error('http 400: Цена вещи изменилась: обновите магазин')), movedItemPrice({ message: 'Цена вещи изменилась: обновите магазин' }), movedItemPrice(new Error('http 400: Цена эффекта изменилась: обновите магазин')), movedItemPrice(new Error('http 402')), movedItemPrice(null)]).toEqual([true, true, true, false, false])
  })

  test('каталог в памяти: в час конца цены возвращаются сами, без нового ответа службы', async () => {
    served = { items: [hat()] }
    let now = during
    setSaleClock(() => now)
    const first = await loadCosmeticCatalog()
    expect([first.sale?.pct, first.items[0]!.priceRubies]).toEqual([20, 120])
    now = after
    const later = await loadCosmeticCatalog()
    expect([later.sale, later.items[0]!.priceRubies, later.items[0]!.priceWas]).toEqual([undefined, 150, undefined])
    setSaleClock(() => Date.now())
  })

  test('цена службы ниже карточки (PLUS, фрагменты): прежняя считается от неё; скидка кончилась — её нет', () => {
    const x = settleSale(hat(), during)
    expect([quoteCut(x, 120)?.was, quoteCut(x, 108)?.was, quoteCut(x, 150)]).toEqual([150, 140, null])
  })


  test('служба скидку не прислала: каталог ровно тот, что приходил раньше', async () => {
    const old = { id: 'WINGS', name: 'Крылья', slot: 'WINGS', access: 'PURCHASE', priceRubies: 150, priceRise: { at: END, pct: 25 }, variants: [{ name: 'black', price: 150 }, { name: 'gold', price: 700 }] } as CosmeticItem
    served = { items: [old] }
    const got = await refreshCosmeticCatalog()
    expect(got.sale).toBeUndefined()
    expect(got.items).toEqual(expandCatalog([old]))
    expect(got.items.some((i) => 'priceWas' in i || 'sale' in i)).toBe(false)
  })
})
