import { describe, expect, test } from 'bun:test'
import type { DailyStatus, Rules } from '../../lib/rubies'
import { topUpOf, FRAGMENTS_NEED } from './chestDrops'
import { demoRowTotals, newYearCells, newYearNext, NEWYEAR_DAYS } from './demoNewYear'
import { demoClaim, demoStatus } from './demoTrack'
import { chestCount, nextSeasonOf, paidTrackGrants, plusPassOf, publicTotals, seasonTotalsOf } from './plusPass'
import { isNewYear, longTrack, milestonesOf, nextResetAt, passCols, SEASON_MAX_DAYS, seasonDays, TRACK_DAYS } from './track'

const cells = newYearCells()
const status = (o: { day?: number; plus?: boolean; diamond?: boolean } = {}): DailyStatus => demoStatus({ ...o, newyear: cells })

describe('New Year season: 31 cells', () => {
  test('the strip takes its length from the service, an ordinary season keeps 28', () => {
    expect(longTrack(status()).length).toBe(NEWYEAR_DAYS)
    expect(longTrack(demoStatus({})).length).toBe(TRACK_DAYS)
    expect(seasonDays(null)).toBe(TRACK_DAYS)
    expect(seasonDays({ ...status(), season: { ...status().season!, cells: undefined } })).toBe(NEWYEAR_DAYS)
  })

  test('a short New Year answer is not filled with the ordinary season', () => {
    const s = status()
    const cols = longTrack({ ...s, track: s.track!.slice(0, 10) })
    expect(cols.length).toBe(NEWYEAR_DAYS)
    expect(cols.slice(10).every((c) => !c.free.length && !c.plus.length)).toBe(true)
  })

  test('big cells are the ones where an item is assembled', () => {
    expect([...milestonesOf(longTrack(status()))]).toEqual([7, 10, 17, 20, 31])
    expect([...milestonesOf(longTrack(demoStatus({})))]).toEqual([7, 14, 21, 28])
  })

  test('the public demo carries placeholders, and the announced totals add up', () => {
    const rewards = cells.flatMap((c) => [...c.free, ...c.plus])
    expect(rewards.every((r) => r.kind !== 'FRAGMENTS' || r.item?.code.startsWith('demo-'))).toBe(true)
    const next = newYearNext()!.next!
    expect({ rubies: next.free.rubies, chests: next.free.chests }).toEqual(demoRowTotals(cells.flatMap((c) => c.free)))
    expect({ rubies: next.plus.rubies, chests: next.plus.chests }).toEqual(demoRowTotals(cells.flatMap((c) => c.plus)))
  })

  test('each item is assembled exactly once and exactly at its need', () => {
    for (const r of cells.flatMap((c) => [...c.free, ...c.plus])) {
      if (r.kind !== 'FRAGMENTS') continue
      expect(r.need).toBe(FRAGMENTS_NEED[r.rarity!])
      expect(!!r.assembles).toBe(r.total === r.need)
    }
  })

  test('the PLUS tile counts the sent row', () => {
    const plus = demoRowTotals(cells.flatMap((c) => c.plus))
    const tile = plusPassOf(status())
    expect([tile.count, tile.days]).toEqual([chestCount(plus), NEWYEAR_DAYS])
    for (const [tier, n] of Object.entries(plus.chests)) expect(tile.chests[tier as keyof typeof tile.chests]).toBe(n)
    expect(plusPassOf(null).days).toBe(TRACK_DAYS)
  })

  test('the last fragment reports the item as assembled', () => {
    const res = demoClaim(status({ day: 7 }), 0, { day: 7, row: 'free' })
    expect(res.granted?.some((g) => g.kind === 'FRAGMENTS' && g.unlocked)).toBe(true)
  })
})

describe('cell states come from the service', () => {
  const withPlusState = (plus: boolean, plusState?: 'locked' | 'ready' | 'future' | 'missed' | 'claimed') => {
    const s = status({ day: 3, plus })
    return { ...s, track: s.track!.map((d) => ({ ...d, plusState })) }
  }
  const first = (sent: Parameters<typeof withPlusState>[1], own: boolean) => passCols(withPlusState(own, sent), own)[0]!.plusState
  test('a locked cell never turns into Claim, even when the launcher believes PLUS is active', () => {
    expect(passCols(withPlusState(false, 'locked'), true)[0]!.plusState).toBe('locked')
  })
  test('what was sent is shown as is', () => {
    for (const s of ['locked', 'ready', 'missed', 'claimed'] as const) expect(first(s, true)).toBe(s)
    expect(first('claimed', false)).toBe('claimed')
  })
  test('a day that already passed is missed, a day ahead stays future', () => {
    const cols = passCols(withPlusState(true, 'future'), true)
    expect([cols[0]!.plusState, cols[2]!.plusState, cols[3]!.plusState]).toEqual(['missed', 'missed', 'future'])
  })
  test('only a missing field is guessed', () => {
    expect(first(undefined, false)).toBe('locked')
    expect(passCols(withPlusState(true), true).slice(0, 4).map((c) => c.plusState)).toEqual(['ready', 'ready', 'ready', 'future'])
  })
  test('Diamond has both rows open at once, with both final items', () => {
    const cols = passCols(status({ day: 3, diamond: true }), true)
    const open = (s: string) => s === 'ready' || s === 'claimed'
    expect(cols.every((c) => open(c.plusState) && open(c.freeState))).toBe(true)
    const res = demoClaim(status({ day: 3, diamond: true }), 0, 'all')
    const built = res.granted?.flatMap((g) => (g.kind === 'FRAGMENTS' && g.unlocked && g.exclusive ? [g.item?.code] : []))
    expect(built?.length).toBe(2)
  })
})

describe('PLUS screen numbers follow the running season', () => {
  test('signed in: the sent season', () => {
    const s = seasonTotalsOf(status())
    const free = demoRowTotals(cells.flatMap((c) => c.free))
    const plus = demoRowTotals(cells.flatMap((c) => c.plus))
    expect([s.days, chestCount(s.free), chestCount(s.plus), s.free.rubies, s.plus.rubies]).toEqual([31, chestCount(free), chestCount(plus), free.rubies, plus.rubies])
  })
  test('signed out: public totals, and without them the ordinary season', () => {
    const pub = { cells: 31, free: { rubies: 100, chests: { COMMON: 2, RARE: 2 } }, plus: { rubies: 500, chests: { RARE: 2, EPIC: 2 } } }
    expect([seasonTotalsOf(null, pub).days, chestCount(seasonTotalsOf(null, pub).free)]).toEqual([31, 4])
    expect([seasonTotalsOf(null).days, chestCount(seasonTotalsOf(null).free)]).toEqual([28, 6])
  })
  test('the offer counts shards from the season cells: the row totals carry none', () => {
    const track = [{ free: [{ kind: 'SHARDS', amount: 15 }], plus: [{ kind: 'RUBIES', amount: 250 }] }, { free: [], plus: [{ kind: 'SHARDS', amount: 60 }] }, { plus: [{ kind: 'SHARDS', amount: 25 }, { kind: 'CHEST' }] }]
    const pub = { cells: 31, free: { rubies: 0, chests: {} }, plus: { rubies: 1995, chests: { RARE: 5, EPIC: 6 } }, track }
    const totals = publicTotals(pub)!
    expect([totals.plus.shards, totals.free.shards, totals.plus.rubies, chestCount(totals.plus)]).toEqual([85, 15, 1995, 11])
    expect(publicTotals(undefined)).toBeNull()
    expect(publicTotals({ ...pub, cells: 0 })).toBeNull()
  })
  test('paid rubies, shards and fragments remain separate', () => {
    const totals = seasonTotalsOf(null)
    expect(totals.guess, 'без ответа службы это догадка: рядом с ценой её не показывают').toBe(true)
    expect(totals.free.rubies).toBe(0)
    expect(totals.plus.rubies).toBe(2100)
    expect(totals.plus.shards).toBe(895)
    expect(paidTrackGrants(totals, 'PLUS').fragments).toBe(48)
    const publicTotals = { cells: 28, free: { rubies: 0, shards: 100, chests: {} }, plus: { rubies: 500, shards: 80, chests: {} } }
    expect(seasonTotalsOf(null, publicTotals).plus).toMatchObject({ rubies: 500, shards: 80 })
    expect(seasonTotalsOf(null, publicTotals).guess).toBeUndefined()
  })
  test('the offers list only their tier exclusives and no duplicate assemblies', () => {
    const totals = seasonTotalsOf(status())
    const plus = paidTrackGrants(totals, 'PLUS').items.map((i) => i.code)
    const diamond = paidTrackGrants(totals, 'DIAMOND').items.map((i) => i.code)
    expect(plus).toContain('MILLIDA_GLACIAL_WINGS')
    expect(plus).not.toContain('AURORA_BOREALIS')
    expect(diamond).toContain('AURORA_BOREALIS')
    expect(diamond).not.toContain('MILLIDA_GLACIAL_WINGS')
    expect(new Set(plus).size).toBe(plus.length)
  })
  test('broken public totals fall back to the ordinary season', () => {
    const broken = [
      { cells: 31, free: { rubies: 100 }, plus: { rubies: 500, chests: {} } },
      { cells: 31, free: { rubies: 100, chests: {} } },
      { cells: 1e9, free: { rubies: 100, chests: {} }, plus: { rubies: 500, chests: {} } },
    ] as unknown as Parameters<typeof seasonTotalsOf>[1][]
    for (const pub of broken) expect(seasonTotalsOf(null, pub).days).toBe(TRACK_DAYS)
  })
  test('a huge cell count from the service is capped', () => {
    const huge = { ...status(), season: { ...status().season!, cells: 1e9 } }
    expect(seasonDays(huge)).toBe(SEASON_MAX_DAYS)
    expect(longTrack(huge).length).toBe(SEASON_MAX_DAYS)
  })
})

describe('the season shown before it starts', () => {
  const next = { theme: 'newyear', startsAt: '2026-11-30T21:00:00.000Z', cells: 31, free: { rubies: 100, chests: {} }, plus: { rubies: 500, chests: {} } }
  const rules = (n: unknown) => ({ season: { cells: 28, free: { rubies: 0, chests: {} }, plus: { rubies: 0, chests: {} }, next: n } }) as unknown as Rules
  const before = Date.parse('2026-11-28T12:00:00Z')
  test('shown until the start, gone after it and without the field', () => {
    expect(nextSeasonOf(rules(next), before)?.cells).toBe(31)
    expect(nextSeasonOf(rules(next), Date.parse(next.startsAt))).toBe(null)
    // Клетки следующего сезона берём, только если они все на месте: по ним рисуется батл-пас до его начала.
    const track = Array.from({ length: next.cells }, () => ({ free: [], plus: [] }))
    expect(nextSeasonOf(rules({ ...next, track }), before)?.track).toHaveLength(next.cells)
    expect(nextSeasonOf(rules({ ...next, track: track.slice(1) }), before)?.track).toBeUndefined()
    expect(nextSeasonOf(rules(undefined), before)).toBe(null)
    expect(nextSeasonOf(null, before)).toBe(null)
    expect(nextSeasonOf(rules({ ...next, startsAt: 'soon' }), before)).toBe(null)
  })
  test('an answer with missing or broken fields is not shown', () => {
    for (const broken of [
      { ...next, free: undefined },
      { ...next, plus: { chests: {} } },
      { ...next, free: { rubies: 100 } },
      { ...next, plus: { rubies: '500', chests: {} } },
      { ...next, cells: 1e9 },
      { ...next, cells: undefined },
    ]) {
      expect(nextSeasonOf(rules(broken), before)).toBe(null)
    }
    const items = nextSeasonOf(rules({ ...next, free: { ...next.free, items: [{ code: 'hat', name: 'Hat', preview: null }, null, { name: 'no code' }] } }), before)
    expect(items?.free.items?.map((i) => i.code)).toEqual(['hat'])
  })
  test('does not turn the winter scene on ahead of time', () => {
    expect(isNewYear(demoStatus({}))).toBe(false)
  })
})

describe('day boundary is midnight in Moscow', () => {
  test('without a time from the service the next cell opens at 21:00 UTC', () => {
    expect(new Date(nextResetAt(null, Date.parse('2026-12-05T20:59:00Z'))).toISOString()).toBe('2026-12-05T21:00:00.000Z')
    expect(new Date(nextResetAt(null, Date.parse('2026-12-05T21:01:00Z'))).toISOString()).toBe('2026-12-06T21:00:00.000Z')
  })
})

describe('buying the missing fragments', () => {
  test('final items are not for sale even when the service sends no price', () => {
    expect(topUpOf({ have: 60, buyable: false }, 'EPIC')).toBe(0)
    expect(topUpOf({ have: 60 }, 'EPIC')).toBeGreaterThan(0)
    expect(topUpOf({ have: 60, topUp: 200 }, 'EPIC')).toBe(200)
  })
})
