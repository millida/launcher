import { beforeEach, describe, expect, test } from 'bun:test'
import { localProfile, parseCard, parseMine, readLocalPick, writeLocalPick } from './profile'

const stored = new Map<string, string>()
;(globalThis as unknown as Record<string, unknown>).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) }
beforeEach(() => stored.clear())

const item = (code: string, rarity = 'COMMON') => ({ code, name: code, rarity: rarity as 'COMMON', previewUrl: null })

describe('profile', () => {
  test('hidden profile keeps the nick and drops the numbers', () => {
    const c = parseCard({ nickname: 'A', locked: true, badges: [{ code: 'PLUS' }], showcase: [{ code: 'X' }], stats: { hours: 5, rareItems: 1 } })
    expect(c).toMatchObject({ nick: 'A', locked: true, tier: null, showcase: null, stats: null })
  })
  test('old stats shape is not a card', () => {
    expect(parseCard({ nickname: 'A', stats: { totalSeconds: 100 } }).stats).toBeNull()
  })
  test('new stats shape', () => {
    expect(parseCard({ nickname: 'A', stats: { hours: 3, friends: 2, items: { owned: 4, total: 9 }, rareItems: 1 } }).stats).toEqual({ hours: 3, friends: 2, owned: 4 })
  })
  test('the plan comes as a badge, the higher one wins', () => {
    expect(parseCard({ badges: [{ code: 'PLUS' }, { code: 'DIAMOND' }] }).tier).toBe('DIAMOND')
    expect(parseCard({ badges: [{ code: 'HOURS_100' }] }).tier).toBeNull()
  })
  test('local profile: an inventory that did not answer is not an empty one, and nothing is pinned by itself', () => {
    const base = { nick: 'Me', hours: 0, friends: 0, tier: null }
    expect(localProfile({ ...base, items: null })).toMatchObject({ items: null, pins: [], card: { local: true, stats: { owned: 0 } } })
    expect(localProfile({ ...base, items: [item('A'), item('B', 'LEGENDARY')] })).toMatchObject({ items: [{ code: 'A' }, { code: 'B' }], pins: [], card: { stats: { owned: 2 } } })
  })
  test('a pick kept on this PC survives a restart; a banner saved by an older version does not come back', () => {
    writeLocalPick(['A', 'B'])
    expect(readLocalPick()).toEqual(['A', 'B'])
    writeLocalPick(null)
    expect(readLocalPick()).toBeNull()
    stored.set('m-profile-local-v1', JSON.stringify({ banner: 'BANNER_2', color: 'pink' }))
    expect(readLocalPick()).toBeNull()
  })
  test('/me/profile available block', () => {
    const m = parseMine({ nickname: 'Me', showcase: [], available: { showcaseItems: [{ code: 'I', name: 'i', rarity: 'RARE', slot: 'HAT', previewUrl: 'u' }] } })
    expect(m.pins).toEqual([])
    expect(parseMine({ showcase: [{ code: 'B' }, { code: 'A' }] }).pins).toEqual(['B', 'A'])
    expect(m.items).toEqual([{ code: 'I', name: 'i', rarity: 'RARE', slot: 'HAT', previewUrl: 'u' }])
  })
})
