import { describe, expect, test } from 'bun:test'
import type { CaseReward } from '../../lib/rubies'
import { fitOf, heroOf, turnAt } from './filmPlan'

const item = (code: string, more: Partial<CaseReward> = {}): CaseReward => ({ kind: 'item', item: { code, name: code, rarity: 'EPIC', slot: 'HAT' }, ...more }) as CaseReward
const coins = (kind: 'rubies' | 'shards', amount: number): CaseReward => ({ kind, amount }) as CaseReward
const open = (...rewards: CaseReward[]) => ({ opens: [{ rewards, kind: 'item' as const, top: false }] }) as Parameters<typeof heroOf>[0]

describe('что показывает ролик сундука', () => {
  test('одна вещь — герой в ней, рубины и осколки рядом', () => {
    const got = heroOf(open(coins('rubies', 40), item('HAT_1'), coins('shards', 10)))
    expect(got?.hero.r.item?.code).toBe('HAT_1')
    expect(got?.spare.map((r) => r.kind).sort()).toEqual(['rubies', 'shards'])
  })
  test('две строки рубинов — одно число', () => {
    const got = heroOf(open(item('HAT_1'), coins('shards', 40), coins('rubies', 30), coins('shards', 20)))
    expect(got?.spare.map((r) => [r.kind, r.amount]).sort()).toEqual([['rubies', 30], ['shards', 60]])
  })
  test('повтор тоже показывается, осколки за него — при нём', () => {
    const got = heroOf(open(item('HAT_1', { dup: true }), coins('shards', 25)))
    expect([got?.hero.r.dup, got?.hero.back, got?.spare.length]).toEqual([true, 25, 0])
  })
  test('вещей несколько или пачка — на герое самая ценная, остальные рядом', () => {
    const rare = (code: string, rarity: string) => ({ ...item(code), item: { ...item(code).item, rarity } }) as CaseReward
    const two = heroOf(open(rare('B', 'RARE'), rare('A', 'MYTHIC'), coins('shards', 30)))
    expect([two?.hero.r.item?.code, two?.more.map((s) => s.r.item?.code), two?.spare.length]).toEqual(['A', ['B'], 1])
    const one = (open(rare('C', 'RARE')) as { opens: unknown[] }).opens[0]
    const best = (open(rare('D', 'RELIC')) as { opens: unknown[] }).opens[0]
    const pack = heroOf({ opens: [one, best, one] } as Parameters<typeof heroOf>[0])
    expect([pack?.hero.r.item?.code, pack?.more.length]).toEqual(['D', 2])
  })
  test('монеты без вещи и кусок вещи — тоже роликом', () => {
    const poured = heroOf(open(coins('rubies', 40), coins('shards', 5)))
    expect([poured?.hero.r.item, poured?.spare.length]).toEqual([undefined, 1])
    expect(heroOf(open())).toBeNull()
    expect(heroOf(open(item('A', { kind: 'fragments', amount: 3, frag: { have: 3, need: 10, done: false } } as Partial<CaseReward>)))?.hero.r.item?.code).toBe('A')
  })
})

test('крылья показываются спиной и возвращаются лицом, плащ остаётся вполоборота, шапка не крутится', () => {
  expect([turnAt('WINGS', 0), turnAt('WINGS', 1)]).toEqual([0, 0])
  expect(turnAt('WINGS', 2.5)).toBeCloseTo(Math.PI)
  expect(turnAt('WINGS', 9)).toBeCloseTo(Math.PI * 2)
  expect(turnAt('CAPE', 60)).toBeCloseTo(Math.PI * 0.84)
  expect(turnAt('HAT', 60)).toBe(0)
})
test('широкая или высокая вещь отодвигает героя, обычная — нет', () => {
  expect(fitOf(0.9, 1.5)).toBe(1)
  expect(3.66 * fitOf(3.66, 1.8)).toBeLessThanOrEqual(2.21)
  expect(3 * fitOf(1, 3)).toBeLessThanOrEqual(2.06)
})
