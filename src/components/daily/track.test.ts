import { describe, expect, test } from 'bun:test'
import { PLUS_PASS } from './chestDrops'
import { demoClaim, demoStatus, demoTrack, demoTrackReward } from './demoTrack'
import { balanceAmount, demoRubyBalance } from '../../lib/balanceAmount'
import { seasonCell, TRACK_DAYS } from './track'

/*
 * PLUS → ни одной вещи (владелец, 25.09.2026). До этого 7/14/21/28-я клетки
 * линии PLUS обещали расцветку сезона навсегда, а карточка PLUS в магазине —
 * «×4 расцветки навсегда». Прогноз клиента — копия SEASON_TRACK службы
 * (rubies.catalog.ts): разойдутся — лента пообещает не то, что придёт.
 */
describe('линия PLUS без вещей', () => {
  const SEVENTH: { day: number; plus: unknown[] }[] = [
    { day: 7, plus: [{ kind: 'SHARDS', amount: 60 }] },
    { day: 14, plus: [{ kind: 'SHARDS', amount: 175 }] },
    { day: 21, plus: [{ kind: 'SHARDS', amount: 60 }] },
    { day: 28, plus: [{ kind: 'SHARDS', amount: 480 }, { kind: 'CHEST', tier: 'LEGEND' }] },
  ]
  for (const { day, plus } of SEVENTH) {
    test('клетка ' + day + ' → осколки вместо расцветки, как у службы', () => {
      expect(seasonCell(day).plus).toEqual(plus as never)
    })
  }

  test('ни в одной клетке прогноза нет вещи', () => {
    const withItem: string[] = []
    for (let n = 1; n <= TRACK_DAYS; n++) {
      const cell = seasonCell(n)
      if (cell.free.some((r) => r.kind === 'ITEM')) withItem.push(n + ':free')
      if (cell.plus.some((r) => r.kind === 'ITEM')) withItem.push(n + ':plus')
    }
    expect(withItem).toEqual([])
  })

  test('карточка PLUS обещает только рубины, сундуки и множитель осколков', () => {
    expect(Object.keys(PLUS_PASS).sort()).toEqual(['chests', 'rubies', 'rubiesCap', 'shardBoost'])
  })
})

test('wallet: zero differs from missing or malformed balance', () => {
  expect(balanceAmount(0)).toBe(0)
  expect(balanceAmount(640)).toBe(640)
  for (const bad of [undefined, null, '0', NaN, Infinity, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(balanceAmount(bad)).toBeNull()
  }
  expect(demoRubyBalance('0', false)).toBe(0)
  expect(demoRubyBalance(null, false)).toBe(2340)
  expect(demoRubyBalance(null, true)).toBe(1_000_000)
  expect(demoRubyBalance('-1', false)).toBe(2340)
})

test('demo track matches #509: free no rubies; paid PLUS gives 2100', () => {
  const cells = demoTrack()
  expect(cells.flatMap((c) => c.free).some((r) => r.kind === 'RUBIES')).toBe(false)
  expect([6, 13, 20, 27].map((n) => cells[n - 1]!.free)).toEqual([97, 110, 110, 110].map((amount) => [{ kind: 'SHARDS', amount }]))
  expect(cells.flatMap((c) => c.plus).reduce((sum, r) => sum + (r.kind === 'RUBIES' ? r.amount : 0), 0)).toBe(PLUS_PASS.rubies)
})

test('demo #511: bonus PLUS previews and grants shards; paid pass opens ruby rewards', () => {
  const bonus = demoStatus({ day: 4, bonusPlus: true })
  expect(bonus.track?.[3]?.plus).toEqual([{ kind: 'SHARDS', amount: 367 }])
  const claim = demoClaim(bonus, 2340, { day: 4, row: 'plus' })
  expect(claim.granted).toEqual([{ kind: 'SHARDS', amount: 367, day: 4, source: 'plus' }])
  expect(claim.balance).toBe(2340)
  const paid = demoStatus({ day: 5, passOwned: true })
  expect(demoClaim(paid, 2340, { day: 4, row: 'plus' }).balance).toBe(2615)
  expect(demoTrackReward({ kind: 'RUBIES', amount: 60 }, 'free', {})).toEqual({ kind: 'SHARDS', amount: 80 })
})
