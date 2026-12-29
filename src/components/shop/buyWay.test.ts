import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buyWay } from './buyWay'
import { CAT_OF } from './wardrobeLayout'
import { withSales } from '../../lib/catalogSales'

const src = (file: string) => readFileSync(join(import.meta.dir, file), 'utf8')

describe('everything with a price can be bought', () => {
  test('each kind of goods has its own way', () => {
    expect(buyWay({ price: 150, owned: false, item: {} })).toBe('item')
    expect(buyWay({ price: 700, owned: false, fx: { kind: 'kill_effect' } })).toBe('effect')
    expect(buyWay({ price: 700, owned: false, fx: { kind: 'streak_banner' } })).toBe('effect')
    expect(buyWay({ price: 0, owned: false, item: {}, chest: 'mythic' })).toBe('chest')
    expect(buyWay({ price: 1400, owned: false, item: {}, locked: true })).toBe('sub')
    expect(buyWay({ price: 150, owned: true, item: {} })).toBeNull()
    expect(buyWay({ price: 0, owned: false, fx: {} })).toBeNull()
  })
  test('the grid and the panel under the hero go through it', () => {
    const grid = src('ItemsCatalog.tsx')
    expect(grid.match(/buyWay\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(grid).toContain('acts.onBuyFx(')
    expect(grid).toContain('acts.onBuy(')
  })
  test('every slot the service sells has a place in the grid', () => {
    const sold = ['HAT', 'BACK', 'HEAD', 'EMOTE', 'FULL_BODY', 'PET', 'WINGS', 'FACE', 'EFFECT', 'TOP', 'EARS', 'PANTS', 'SHOES', 'ARMS', 'CAPE', 'ACCESSORY', 'WAIST', 'SHOULDERS', 'SKIRT']
    expect(sold.filter((slot) => !CAT_OF[slot])).toEqual([])
  })
  test('sales come from their own answer of the service', () => {
    const got = withSales({ items: [{ id: 'A' }, { id: 'B', sold30d: 5 }, { id: 'C' }] as { id: string; sold30d?: number }[] }, { days: 30, counts: { A: 12, B: 99 } })
    expect(got.items.map((i) => i.sold30d)).toEqual([12, 5, undefined])
    expect(withSales({ items: [{ id: 'A' }] as { id: string; sold30d?: number }[] }, null).items[0]!.sold30d).toBeUndefined()
  })
  test('the shop hands every way to the service', () => {
    const kit = src('ShopKit.tsx')
    for (const call of ['buyShopCard(', 'buyEffect(', 'buySet(', 'setOpening(', 'buyPack(', 'showPlus(']) expect(kit, call).toContain(call)
    expect(kit).toContain('onBuyFx: doBuyFx')
  })
})
