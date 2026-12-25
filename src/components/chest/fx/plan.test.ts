import { describe, expect, test } from 'bun:test'
import type { CaseOpenView, CaseReward, Rarity } from '../../../lib/rubies'
import { RARITY_ORDER } from '../../shop/rarity'
import { THEMES } from '../../daily/chestThemes'
import { batchBeats, batchOf, fragPieces, gemCount, HAND, hitColors, isBatch, knockColors, msToItem, planOf, rowOf, showOrder, stageRarity } from './plan'

const last = <T,>(list: readonly T[]): T => list[list.length - 1]!

const item = (rarity: Rarity, more: Partial<CaseReward> = {}): CaseReward => ({ kind: 'item', item: { code: rarity, name: rarity, slot: 'HAT', rarity, preview: null }, ...more })
/** Самый долгий из сундуков, что открываются сами: у каждого своё появление. */
const full = (r: CaseReward) => Math.max(...[undefined, ...THEMES.filter((t) => !HAND.has(t))].map((theme) => msToItem(planOf(r, { first: true, theme }))))

describe('сценарий открытия', () => {
  test('обычная вещь — не дольше полутора секунд от нажатия', () => {
    expect(full(item('COMMON'))).toBeLessThanOrEqual(1500)
    expect(full(item('UNCOMMON'))).toBeLessThanOrEqual(1500)
    expect(full({ kind: 'rubies', amount: 50 })).toBeLessThanOrEqual(1500)
  })
  test('чем реже вещь, тем дольше ожидание, больше кубиков и тяжелее стоп-кадр', () => {
    const plans = RARITY_ORDER.map((r) => planOf(item(r), { first: true }))
    for (let i = 1; i < plans.length; i++) {
      expect(msToItem(plans[i]!)).toBeGreaterThan(msToItem(plans[i - 1]!))
      expect(plans[i]!.cubes).toBeGreaterThan(plans[i - 1]!.cubes)
      expect(plans[i]!.stop).toBeGreaterThanOrEqual(plans[i - 1]!.stop)
    }
    expect(msToItem(last(plans))).toBeLessThan(5500)
  })
  test('толчки поднимаются по лестнице и последний называет редкость', () => {
    expect(knockColors('LEGENDARY', 3)).toEqual(['RARE', 'EPIC', 'LEGENDARY'])
    for (const r of RARITY_ORDER) {
      const knocks = planOf(item(r)).knocks
      if (knocks.length) expect(last(knocks).rarity).toBe(r)
    }
  })
  test('повтор короче, но удар и стоп-кадр те же', () => {
    const a = planOf(item('LEGENDARY'), { first: true })
    const b = planOf(item('LEGENDARY'), { first: true, repeat: true })
    expect(msToItem(b)).toBeLessThan(msToItem(a) * 0.75)
    expect(b.stop).toBe(a.stop)
    expect(b.cubes).toBe(a.cubes)
  })
  test('повтор вещи и недособранный фрагмент не обещают легенду', () => {
    expect(stageRarity(item('MYTHIC', { dup: true }))).toBe('RARE')
    expect(stageRarity(item('LEGENDARY', { kind: 'fragments', frag: { have: 2, need: 10 } }))).toBe('UNCOMMON')
    expect(stageRarity(item('LEGENDARY', { kind: 'fragments', frag: { have: 10, need: 10, done: true } }))).toBe('EPIC')
  })
})

describe('сундук, который разбивает игрок', () => {
  const hand = (rarity: Rarity, more = {}) => planOf(item(rarity), { first: true, theme: 'mythic', ...more })
  test('три удара; четвёртый — только у легендарной и выше', () => {
    expect(RARITY_ORDER.map((r) => hand(r).knocks.length)).toEqual([3, 3, 3, 3, 4, 4, 4])
    expect(hand('RELIC', { short: true }).knocks).toHaveLength(1)
  })
  test('цвет удара никогда не обещает больше, чем внутри, и на последнем называет редкость', () => {
    for (const r of RARITY_ORDER)
      for (const luck of [0, 0.2, 0.39, 0.4, 0.6, 0.73, 0.99]) {
        const ranks = hitColors(r, r === 'COMMON' ? 3 : 4, luck).map((x) => RARITY_ORDER.indexOf(x))
        expect(last(ranks)).toBe(RARITY_ORDER.indexOf(r))
        ranks.forEach((k, i) => i && expect(k).toBeGreaterThanOrEqual(ranks[i - 1]!))
      }
    // До последнего удара он занижает — иначе ждать нечего.
    expect(hitColors('MYTHIC', 4, 0.5)[2]).not.toBe('MYTHIC')
    expect(hitColors('MYTHIC', 4, 0.9)[2]).toBe('EPIC')
  })
  test('обычная вещь — меньше секунды после последнего удара, Реликвия — событие', () => {
    const after = (r: Rarity) => {
      const p = hand(r)
      return msToItem(p) - p.arrive - p.knocks.slice(0, -1).reduce((a, k) => a + k.ms, 0)
    }
    expect(after('COMMON')).toBeLessThan(1000)
    expect(after('RELIC')).toBeGreaterThan(2500)
    expect(after('RELIC')).toBeLessThan(4200)
  })
  test('героя ждёт только мифическая и Реликвия, и только главной наградой', () => {
    expect(RARITY_ORDER.filter((r) => hand(r).worn)).toEqual(['MYTHIC', 'RELIC'])
    expect(hand('MYTHIC', { short: true }).worn).toBe(false)
    expect(planOf(item('MYTHIC', { dup: true }), { theme: 'mythic' }).worn).toBe(false)
    expect(planOf(item('MYTHIC'), { theme: 'flame' }).hand).toBe(false)
  })
})

describe('порядок показа', () => {
  test('валюта, фрагменты, вещи от обычной к редкой; место в ответе сохраняется', () => {
    const list = [item('EPIC'), item('RARE', { kind: 'fragments', frag: { have: 1, need: 3 } }), item('COMMON'), { kind: 'rubies', amount: 50 } as CaseReward]
    expect(showOrder(list).map((s) => s.at)).toEqual([3, 1, 2, 0])
  })
  test('осколки за повтор приходят той же сценой, чужие осколки остаются сами собой', () => {
    const pair = showOrder([item('EPIC', { dup: true, amount: 120 }), { kind: 'shards', amount: 120 }])
    expect(pair).toHaveLength(1)
    expect(pair[0]!.back).toBe(120)
    const bare = showOrder([item('EPIC', { dup: true }), { kind: 'shards', amount: 80 }])
    expect(bare.map((s) => s.back)).toEqual([80])
    const other = showOrder([item('EPIC', { dup: true, amount: 120 }), { kind: 'shards', amount: 40 }])
    expect(other).toHaveLength(2)
  })
  test('×10: по клетке на ящик, лучшая — последней', () => {
    const open = (r: CaseReward): CaseOpenView => ({ kind: 'item', top: false, rewards: [r] })
    const opens = ['RARE', 'MYTHIC', 'COMMON', 'EPIC', 'COMMON', 'RARE', 'COMMON', 'COMMON', 'RARE', 'UNCOMMON'].map((r) => open(item(r as Rarity)))
    expect(isBatch(opens)).toBe(true)
    expect(isBatch(opens.slice(0, 3))).toBe(false)
    const cells = batchOf(opens)
    expect(cells).toHaveLength(10)
    expect(last(cells).r.item!.rarity).toBe('MYTHIC')
    const beats = batchBeats(cells.map((c) => c.r.item?.rarity))
    expect(beats.every((b, i) => !i || b > beats[i - 1]!)).toBe(true)
    expect(last(batchBeats(cells.map((c) => c.r.item?.rarity), true))).toBeLessThan(last(beats))
    expect(batchOf([])).toEqual([])
  })
})

describe('итог', () => {
  const rubies: CaseReward = { kind: 'rubies', amount: 60 }
  const shards: CaseReward = { kind: 'shards', amount: 240 }
  const row = (list: CaseReward[]) => {
    const shown = showOrder(list)
    return rowOf(shown).map((p) => ({ ...p, kind: shown[p.i]!.r.kind }))
  }
  test('вещь посередине и крупнее, валюта по бокам одного размера', () => {
    const got = row([item('EPIC'), rubies, shards])
    expect(got.map((p) => p.kind)).toEqual(['rubies', 'item', 'shards'])
    expect(got.map((p) => p.main)).toEqual([false, true, false])
    expect(got[0]!.size).toBe(got[2]!.size)
    expect(got[1]!.size).toBeGreaterThan(got[0]!.size * 1.8)
    expect(got[0]!.x).toBeCloseTo(-got[2]!.x)
    expect(got[1]!.x).toBeCloseTo(0)
  })
  test('соседи не перекрываются, длинный ряд входит в окно', () => {
    for (const list of [[rubies, shards], [item('RARE'), rubies], [item('EPIC'), item('RARE'), item('COMMON', { kind: 'fragments', frag: { have: 1, need: 3 } }), rubies, shards]]) {
      const got = row(list)
      expect(got).toHaveLength(list.length)
      got.forEach((p, i) => i && expect(p.x - p.w / 2).toBeCloseTo(got[i - 1]!.x + got[i - 1]!.w / 2))
      const edge = last(got)
      expect(edge.x + edge.w / 2).toBeLessThanOrEqual(37.01)
      expect(-got[0]!.x + got[0]!.w / 2).toBeCloseTo(edge.x + edge.w / 2)
    }
    expect(row([rubies, shards]).every((p) => !p.main)).toBe(true)
  })
})

test('счётчики сцены не растут без предела', () => {
  expect(fragPieces(0)).toBe(1)
  expect(fragPieces(50)).toBe(8)
  expect(gemCount(0)).toBe(6)
  expect(gemCount(100000)).toBe(26)
})
