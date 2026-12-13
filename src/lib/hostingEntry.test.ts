import { describe, expect, test } from 'bun:test'
import { friendsTileMode, hostCreatePayload } from './hostingEntry'

const arms = { host_banner: 'b', host_friends_tile: 'a' } as const

describe('hostingEntry', () => {
  test('payload with fresh entry', () => {
    const p = hostCreatePayload({ src: 'hub_banner', at: 1000 }, 61_000, { ...arms })
    expect(p).toEqual({ src: 'hub_banner', ab_host_banner: 'b', ab_host_friends_tile: 'a', sec: 60 })
  })
  test('stale or missing entry gives empty src', () => {
    expect(hostCreatePayload({ src: 'x', at: 0 }, 31 * 60_000, { ...arms }).src).toBe('')
    expect(hostCreatePayload(null, 5, { ...arms }).src).toBe('')
  })
  test('tile mode', () => {
    expect(friendsTileMode('b', 0)).toBe('host')
    expect(friendsTileMode('b', 2)).toBe('default')
    expect(friendsTileMode('b', null)).toBe('default')
    expect(friendsTileMode('a', 0)).toBe('default')
  })
})
