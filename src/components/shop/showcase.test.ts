import { describe, expect, mock, test } from 'bun:test'
import type { CosmeticItem } from '../../lib/gameProfile'
import type { ShopCard, ShopDay } from '../../lib/rubies'
import LIST from './shop-showcase.json'

mock.module('../../state/accounts', () => ({ getAccount: () => null, lookOwner: () => '' }))
mock.module('../../lib/api', () => ({ api: async () => null, hasMillidaAccount: () => false }))

const { expandCatalog } = await import('../../lib/gameProfile')
const { collectionMembers } = await import('./collectionData')
const { entriesOf } = await import('./catalogEntries')
const { bestsellers, itemCard } = await import('./shelfPicks')
const { faceFirst, offerBases } = await import('./showcase')

const hue = (name: string) => ({ name, color: '000000', price: 150, preview: name + '.png', texture: name + '.png' })
const hat = { id: 'SANTA_HAT', name: 'Шапка Санты', slot: 'HAT', rarity: 'COMMON', priceRubies: 150, sold30d: 900, model: 'm', texture: 't', access: 'PURCHASE', variants: ['green', 'black', 'red'].map(hue) }
const other = { ...hat, id: 'FEZ', name: 'Феска', sold30d: 5, variants: ['plum', 'red'].map(hue) }
const plain = { ...hat, id: 'CROWN', name: 'Корона', sold30d: 50, variants: undefined }
const catalog = expandCatalog([other, hat, plain] as unknown as CosmeticItem[])
const ids = (l: { id: string }[]) => l.map((x) => x.id)
const nobody = new Set<string>()
const deal = (code: string, over: Partial<ShopCard> = {}) => ({ day: { featured: null, deal: { item: { code }, price: 100, basePrice: 150, discountPct: 30, owned: false, ...over }, items: [], forYou: [], refreshAt: '' }, nightMarket: null }) as unknown as ShopDay

describe('цвет вещи на витрине', () => {
  test('карточка, окно и покупка — в ходовом цвете, у прочих вещей в первом', () => {
    const list = entriesOf(catalog, { items: [] }, nobody)
    expect(ids(list)).toEqual(['FEZ~plum', 'SANTA_HAT~red', 'CROWN'])
    expect(list[1]).toMatchObject({ base: 'SANTA_HAT', price: 150, owned: false, preview: 'red.png' })
    expect(itemCard(list[1]!.item!).item).toMatchObject({ code: 'SANTA_HAT~red', preview: 'red.png' })
  })
  test('порядок вещей и цветов в самом каталоге прежний', () => {
    const was = ids(catalog)
    expect(ids(faceFirst(catalog, nobody))).toEqual(['FEZ~plum', 'FEZ~red', 'SANTA_HAT~red', 'SANTA_HAT~green', 'SANTA_HAT~black', 'CROWN'])
    expect(ids(catalog)).toEqual(was)
    expect(was.slice(2, 5)).toEqual(['SANTA_HAT~green', 'SANTA_HAT~black', 'SANTA_HAT~red'])
  })
  test('«Мои вещи»: купленная красная — красная, подаренная зелёная — зелёная', () => {
    for (const own of ['SANTA_HAT~red', 'SANTA_HAT~green', 'SANTA_HAT~black']) {
      expect(entriesOf(catalog, { items: [own] }, nobody).find((e) => e.owned)).toMatchObject({ id: own })
    }
    expect(entriesOf(catalog, { items: ['FEZ~red'] }, nobody).find((e) => e.owned)!.id).toBe('FEZ~red')
  })
  test('два своих цвета — две карточки в «Моих вещах», последний первым; в магазине вещь одна', () => {
    const items = ['SANTA_HAT~green', 'SANTA_HAT~red', 'CROWN']
    const list = entriesOf(catalog, { items, since: { 'SANTA_HAT~green': 100, 'SANTA_HAT~red': 300, CROWN: 200 } }, nobody)
    expect(ids(list.filter((e) => e.owned).sort((a, b) => b.got - a.got))).toEqual(['SANTA_HAT~red', 'CROWN', 'SANTA_HAT~green'])
    expect(ids(list.filter((e) => !e.also))).toEqual(['FEZ~plum', 'SANTA_HAT~red', 'CROWN'])
    // Служба дат ещё не шлёт — порядок каталога.
    expect(ids(entriesOf(catalog, { items }, nobody).filter((e) => e.owned))).toEqual(['SANTA_HAT~green', 'SANTA_HAT~red', 'CROWN'])
  })
  test('на вещи скидка дня — остаётся основной цвет', () => {
    for (const code of ['SANTA_HAT', 'SANTA_HAT~green']) {
      expect(ids(entriesOf(catalog, { items: [] }, offerBases(deal(code))))).toContain('SANTA_HAT~green')
    }
    expect(offerBases(deal('SANTA_HAT', { discountPct: 0 })).size).toBe(0)
    expect(offerBases(null).size).toBe(0)
  })
  test('полка «Чаще всего берут» и коллекции — в том же цвете', () => {
    expect(ids(bestsellers(faceFirst(catalog, nobody), nobody, nobody, 9))).toEqual(['SANTA_HAT~red', 'CROWN', 'FEZ~plum'])
    const set = { id: 'w', title: '', description: '', items: ['CROWN', 'SANTA_HAT'], to: null, order: 0 } as unknown as Parameters<typeof collectionMembers>[0]
    expect(ids(collectionMembers(set, faceFirst(catalog, nobody)))).toEqual(['CROWN', 'SANTA_HAT~red'])
  })
  test('цвета из списка нет в каталоге — первый', () => {
    expect(ids(entriesOf(expandCatalog([{ ...hat, variants: ['green', 'black'].map(hue) }] as unknown as CosmeticItem[]), { items: [] }, nobody))).toEqual(['SANTA_HAT~green'])
    expect(Object.keys(LIST).length).toBe(9)
  })
})
