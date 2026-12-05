import { describe, expect, test } from 'bun:test'
import type { DailyCellState, DailyLadder, LadderStep, Reward } from '../../lib/rubies'
import { daysTo, goalOf, ladderOf, lostRewards, nextStep, stepValue } from './streak'

const item = (code: string, value: number, estimated = false): Reward => ({
  kind: 'ITEM',
  rarity: 'RARE',
  item: { code, name: code, preview: null },
  value,
  estimated,
})

const step = (at: number, freeState: DailyCellState, plusState: DailyCellState = 'locked'): LadderStep => ({
  at,
  free: [item('F' + at, 100 * at)],
  plus: [item('P' + at, 200 * at)],
  freeState,
  plusState,
})

const ladder = (over: Partial<DailyLadder>): DailyLadder => ({
  fire: 5,
  litToday: true,
  best: 5,
  reach: 31,
  final: 31,
  daysLeft: 27,
  steps: [step(1, 'claimed'), step(3, 'ready'), step(7, 'future'), step(31, 'future')],
  burn: null,
  restore: null,
  restoreUsed: false,
  restorePrice: 199,
  diamond: false,
  ...over,
})

describe('календарь v3: огонёк глазами игрока', () => {
  test('до финальной вехи при 5 огоньках сегодня — 26 дней; сегодняшний вход ещё не засчитан — сегодня считается шагом', () => {
    expect(daysTo(ladder({}), 31)).toBe(26)
    expect(daysTo(ladder({ fire: 4, litToday: false }), 31)).toBe(26)
    expect(daysTo(ladder({ fire: 0, litToday: false }), 1)).toBe(0)
    expect(goalOf(ladder({}))).toEqual({ kind: 'ahead', days: 26 })
  })

  test('финал: потерян, ждёт, получен', () => {
    expect(goalOf(ladder({ steps: [step(31, 'missed')] }))).toEqual({ kind: 'lost' })
    expect(goalOf(ladder({ steps: [step(31, 'ready')] }))).toEqual({ kind: 'ready' })
    expect(goalOf(ladder({ steps: [step(31, 'claimed')] }))).toEqual({ kind: 'got' })
  })

  test('ближайшая веха — первая, до которой ещё идти', () => {
    expect(nextStep(ladder({}))?.at).toBe(7)
  })

  test('потеряно: бесплатные вехи, до которых не дойти, PLUS — только у подписчика', () => {
    const l = ladder({ steps: [step(25, 'missed', 'missed'), step(31, 'missed', 'locked')] })
    expect(lostRewards(l, false).map((x) => x.at)).toEqual([25, 31])
    expect(lostRewards(l, true).map((x) => x.at)).toEqual([25, 25, 31])
  })

  test('цена награды: сумма вещей, оценка помечается', () => {
    expect(stepValue([item('A', 700), item('B', 700)])).toEqual({ value: 1400, estimated: false })
    expect(stepValue([item('W', 11_200, true)])).toEqual({ value: 11_200, estimated: true })
    expect(stepValue([{ kind: 'RUBIES', amount: 25 }])).toEqual({ value: 0, estimated: false })
  })
})

describe('ladderOf: огонёк решает ответ службы, не тема сезона', () => {
  test('ladder с вехами — календарь огонька, даже без newyear', () => {
    const l = ladder({})
    expect(ladderOf({ ladder: l })).toBe(l)
    expect(ladderOf({ ladder: ladder({ steps: [] }) })).toBeNull()
    expect(ladderOf({ ladder: null })).toBeNull()
    expect(ladderOf({})).toBeNull()
    expect(ladderOf(null)).toBeNull()
  })
})
