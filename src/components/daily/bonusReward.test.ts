import { expect, test } from 'bun:test'
import type { DailyView } from './track'
import { bonusRewards } from './bonusReward'

const day = (free: unknown[], freeState: string, plus: unknown[] = [], plusState = 'locked') => ({ free, plus, freeState, plusState })
const status = (track: unknown[]) => ({ track, claimedToday: false, cycleDay: 1, plus: false, season: { id: 's', day: track.length, endsAt: '2027-01-20T00:00:00Z', nextUnlockAt: '2026-12-27T00:00:00Z' } }) as unknown as DailyView

test('бонус дня: самое ценное первым, осколки из разных дней одной суммой, закрытое PLUS не обещаем', () => {
  const list = bonusRewards(status([day([{ kind: 'SHARDS', amount: 15 }], 'ready'), day([{ kind: 'SHARDS', amount: 25 }], 'ready'), day([{ kind: 'CHEST', tier: 'COMMON' }], 'ready', [{ kind: 'RUBIES', amount: 250 }])]), false)
  expect(list).toEqual([{ kind: 'CHEST', tier: 'COMMON' }, { kind: 'SHARDS', amount: 40 }])
})

test('всё забрано — ни ярлыка, ни полосы', () => {
  expect(bonusRewards(status([day([{ kind: 'SHARDS', amount: 15 }], 'claimed')]), false)).toEqual([])
  expect(bonusRewards(null, true)).toEqual([])
})
