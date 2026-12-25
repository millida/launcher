import { beforeEach, describe, expect, it } from 'bun:test'

const kept = new Map<string, string>()
let reloads = 0
const g = globalThis as unknown as { sessionStorage: unknown; location: unknown; localStorage: unknown }
g.sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
g.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} }
g.location = { reload: () => void reloads++, search: '', hash: '', href: 'http://127.0.0.1/' }

const { reloadOnLostCode } = await import('./Guard')
const LOST = new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1/assets/Settings-abc.js')

beforeEach(() => {
  kept.clear()
  reloads = 0
})

describe('a window whose code files were replaced', () => {
  it('reloads once and does not loop when the file is really gone', () => {
    expect(reloadOnLostCode(LOST, 100_000)).toBe(true)
    expect(reloadOnLostCode(LOST, 110_000)).toBe(false)
    expect(reloads).toBe(1)
    expect(reloadOnLostCode(LOST, 170_000)).toBe(true)
  })

  it('knows the WebKit wording and leaves ordinary failures alone', () => {
    expect(reloadOnLostCode(new TypeError('Importing a module script failed.'), 100_000)).toBe(true)
    expect(reloadOnLostCode(new Error('x is undefined'), 900_000)).toBe(false)
  })
})
