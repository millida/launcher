import { describe, expect, mock, test } from 'bun:test'
import type { CosmeticItem } from './gameProfile'
import type { ShopCard, ShopDay } from './rubies'
import { cardCut, priceCut, quoteCut, saleOver, setSaleClock, settleCase, settleSale } from './shopSale'

let served: { items: unknown[] } = { items: [] }
mock.module('../state/accounts', () => ({ getAccount: () => null, lookOwner: () => '' }))
mock.module('./idbCache', () => ({ idbGet: async () => null, idbSet: async () => {} }))
mock.module('./api', () => ({ invalidateSharedGet: () => {}, hasMillidaAccount: () => false, api: async (path: string) => (path === '/rubies/popularity' ? null : served) }))

const { catalogNow, expandCatalog, loadCosmeticCatalog } = await import('./gameProfile')
const { movedItemPrice } = await import('./rubies')
const { entriesOf } = await import('../components/shop/catalogEntries')
const { itemCard } = await import('../components/shop/shelfPicks')
const { offerBases } = await import('../components/shop/showcase')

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

  test('сундук: в час конца возвращается прежняя цена и за один, и за десять', () => {
    expect(settleCase({ id: 'a', price: 800, priceWas: 1000, multi: { count: 10, price: 7200, priceWas: 9000 } })).toEqual({ id: 'a', price: 1000, multi: { count: 10, price: 9000 } } as never)
    const own = { id: 'b', price: 700, multi: null }
    expect(settleCase(own)).toBe(own)
  })

  test('отказ «цена изменилась» узнаётся и через ядро, и в браузере; другой отказ — нет', () => {
    expect([movedItemPrice(new Error('http 400: Цена вещи изменилась: обновите магазин')), movedItemPrice({ message: 'Цена эффекта изменилась: обновите магазин' }), movedItemPrice(new Error('http 402')), movedItemPrice(null)]).toEqual([true, true, false, false])
  })

  test('каталог в памяти: в час конца цены возвращаются сами, без нового ответа службы', async () => {
    served = { items: [hat()] }
    let now = during
    setSaleClock(() => now)
    const first = await loadCosmeticCatalog()
    expect([first.sale?.pct, first.items[0]!.priceRubies]).toEqual([20, 120])
    now = after
    expect([catalogNow()?.sale, catalogNow()?.items[0]!.priceRubies]).toEqual([undefined, 150])
    expect((await loadCosmeticCatalog()).items[0]!.priceRubies).toBe(150)
    setSaleClock(() => Date.now())
  })

  test('карточки: на сетке и на полке одна прежняя цена и один процент', () => {
    const x = settleSale(hat({ texture: 't', model: 'm', channel: 'SHOP' }), during)
    const [card] = entriesOf([x], { items: [] } as never, new Set())
    expect([card!.price, card!.cut]).toEqual([120, { was: 150, pct: 20 }])
    const [owned] = entriesOf([x], { items: [x.id] }, new Set())
    expect(owned?.owned).toBe(true)
    expect(owned?.cut).toBeUndefined()
    const shelf = itemCard(x)
    expect([shelf.price, shelf.basePrice, shelf.discountPct]).toEqual([120, 150, 20])
  })

  test('начатая вещь: прежняя цена — за те же недостающие фрагменты, а не за целую вещь', () => {
    // 700 со скидкой 20 % — 560, собрано 28 из 40: служба просит 360 вместо 450.
    expect(cardCut({ price: 360, basePrice: 700, discountPct: 20, fragments: { have: 28 } })).toEqual({ was: 450, pct: 20 })
    expect(cardCut({ price: 560, basePrice: 700, discountPct: 20 })).toEqual({ was: 700, pct: 20 })
    expect(cardCut({ price: 450, basePrice: 700, discountPct: 0, fragments: { have: 28 } })).toBeNull()
  })

  test('цена службы ниже карточки (PLUS, фрагменты): прежняя считается от неё; скидка кончилась — её нет', () => {
    const x = settleSale(hat(), during)
    expect([quoteCut(x, 120)?.was, quoteCut(x, 108)?.was, quoteCut(x, 150)]).toEqual([150, 140, null])
  })

  test('скидка на весь магазин не делает вещи «предложением дня»: ходовой цвет на карточках остаётся', () => {
    const day = { day: { featured: null, deal: null, items: [], forYou: [] }, nightMarket: null } as unknown as ShopDay
    expect(offerBases(day).size).toBe(0)
    const own = { item: { code: 'CROWN' }, price: 120, basePrice: 150, discountPct: 20, owned: false } as ShopCard
    expect([...offerBases({ ...day, day: { ...day.day, items: [own] } })]).toEqual(['CROWN'])
  })
})
