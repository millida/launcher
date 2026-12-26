import { afterEach, describe, expect, it } from 'bun:test'

const kept = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
} as unknown as Storage

const { spareSkin } = await import('./spareSkin')

const KEY = 'm-spare-skin'
const PNG = 'data:image/png;base64,AAAA'

afterEach(() => localStorage.removeItem(KEY))

describe('spare skin of the lobby hero', () => {
  it('is the stock skin when nothing was kept', () => {
    expect(spareSkin('Steve_01')).toEqual({ url: '/skins/heroes/010.png', slim: true })
  })

  it('is the last good skin of the same player', () => {
    localStorage.setItem(KEY, JSON.stringify({ nick: 'Steve_01', slim: true, url: PNG }))
    expect(spareSkin('Steve_01')).toEqual({ url: PNG, slim: true })
    expect(spareSkin('Other').url, 'the skin of another account must not appear on this one').toBe('/skins/heroes/010.png')
  })

  it('survives a broken record', () => {
    localStorage.setItem(KEY, '{')
    expect(spareSkin('Steve_01').url).toBe('/skins/heroes/010.png')
    localStorage.setItem(KEY, JSON.stringify({ nick: 'Steve_01', url: 'https://example.com/a.png' }))
    expect(spareSkin('Steve_01').url, 'a remote address is what just failed').toBe('/skins/heroes/010.png')
  })
})
