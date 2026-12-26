import { describe, expect, it } from 'bun:test'
import { behindClaim, claimedIn, type DailyView } from './track'
import type { DailyCellState } from '../../lib/rubies'

const season = (free: DailyCellState[], extra: Partial<DailyView> = {}): DailyView =>
  ({
    claimedToday: false,
    cycleDay: free.length,
    cycle: [],
    plus: false,
    season: { id: 'ny26', day: free.length, endsAt: '2027-01-01T00:00:00Z', nextUnlockAt: '2026-12-25T21:00:00Z', cells: 31 },
    track: free.map((freeState, i) => ({ day: i + 1, free: [{ kind: 'SHARDS', amount: 5 }], plus: [], freeState, plusState: 'locked' })),
    ...extra,
  }) as unknown as DailyView

const today = (claimedToday: boolean, cycleDay = 3): DailyView => ({ claimedToday, cycleDay, cycle: [], plus: false }) as unknown as DailyView

describe('a claimed cell is not offered twice', () => {
  it('a status kept from before the claim is behind the one on screen', () => {
    expect(behindClaim(season(['claimed', 'claimed']), season(['claimed', 'ready']))).toBe(true)
  })

  it('the next day, another season and an equal status are not behind', () => {
    const shown = season(['claimed', 'claimed'])
    expect(behindClaim(shown, season(['claimed', 'claimed', 'ready'])), 'a new cell must open').toBe(false)
    expect(behindClaim(shown, season(['claimed', 'claimed']))).toBe(false)
    const next = season(['ready'], { season: { id: 'jan27', day: 1, endsAt: '', nextUnlockAt: '' } })
    expect(behindClaim(shown, next), 'a new season starts from its first cell').toBe(false)
    expect(behindClaim(null, shown)).toBe(false)
  })

  it('the old service without a season is compared by its day', () => {
    expect(behindClaim(today(true), today(false))).toBe(true)
    expect(behindClaim(today(true, 3), today(false, 4)), 'the next day is claimable').toBe(false)
  })
})

describe('what a refused claim means', () => {
  it('the asked cell is already claimed: the player has the reward', () => {
    const status = season(['claimed', 'claimed', 'ready'])
    expect(claimedIn(status, { day: 2, row: 'free' })).toBe(true)
    expect(claimedIn(status, { day: 3, row: 'free' }), 'the cell is still waiting, the refusal is real').toBe(false)
    expect(claimedIn(status, { day: 2, row: 'plus' }), 'a locked PLUS cell was not claimed').toBe(false)
  })

  it('«everything» is claimed when nothing is left', () => {
    expect(claimedIn(season(['claimed', 'claimed']), 'all')).toBe(true)
    expect(claimedIn(season(['claimed', 'ready']), 'all')).toBe(false)
    expect(claimedIn(null, 'all'), 'no status proves nothing').toBe(false)
  })
})
