import { describe, expect, it } from 'bun:test'
import { hasPlayedOnce } from './playedOnce'

const storage = (items: Record<string, string>) => {
  const keys = Object.keys(items)
  return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => items[k] ?? null }
}

describe('hasPlayedOnce', () => {
  it('a newcomer who never pressed Play does not get the calendar', () => {
    expect(hasPlayedOnce(storage({ 'm-ram-Survival': '4096', 'm-nycal-auto': '20261217' }))).toBe(false)
  })
  it('one launched build is enough', () => {
    expect(hasPlayedOnce(storage({ 'm-ram-Survival': '4096', 'm-last-Survival': String(Date.now()) }))).toBe(true)
  })
  it('a broken mark is not a game', () => {
    expect(hasPlayedOnce(storage({ 'm-last-Survival': 'NaN' }))).toBe(false)
  })
})
