import { describe, expect, test } from 'bun:test'
import demo from './demoProfile.json'
import { parseFlex, serverName, withCard, wornCodes } from './profileFlex'
import { profileXp, xpForLevel } from './profileLevel'

const flex = (nick: keyof typeof demo) => {
  const d = demo[nick] as { highlights: unknown; skins: unknown; look: unknown }
  return parseFlex(d.highlights, d.skins, { equipped: d.look })
}

describe('profile numbers match millida.net/u', () => {
  test('the level comes from the same table', () => {
    expect(profileXp({ hours: 393, achievements: 15, items: 26, friends: 2 }).xp).toBe(5060)
    expect(xpForLevel(20)).toBe(3000)
    expect(flex('SlavaMine').level.level).toBe(26)
  })
  test('a worn thing finds its colour in the catalog, a colour that is gone becomes the first one', () => {
    const items = [{ id: 'HALO' }, { id: 'W~white', baseId: 'W', variants: [{ name: 'white' }] }, { id: 'W~black', baseId: 'W', variants: [{ name: 'black' }] }]
    expect(wornCodes([{ id: 'HALO', variant: '' }, { id: 'W', variant: 'black' }, { id: 'GONE', variant: '' }], items)).toEqual(['HALO', 'W~black'])
    expect(wornCodes([{ id: 'W', variant: 'pink' }], items)).toEqual(['W~white'])
  })
  test('an old service answer is marked bare, the page fills it from the card', () => {
    expect(parseFlex(null, null).bare).toBe(true)
    expect(parseFlex({ players: 10 }, null).bare).toBe(true)
    expect(flex('SlavaMine').bare).toBeUndefined()
    expect(withCard(null, { showcase: null, stats: null } as never, 12)).toMatchObject({ hours: 12, servers: [] })
    expect(withCard(flex('SlavaMine'), { showcase: null, stats: null } as never, 12).hours).toBe(393)
  })
  test('the record of wins and the seasons on a server come only from the service', () => {
    expect(flex('SlavaMine').kills).toBeNull()
    expect(parseFlex({ kills: { best: 13, beaten: 2 } }, null).kills).toEqual({ best: 13, again: true })
    expect(parseFlex({ kills: { best: 13, beaten: 1 } }, null).kills).toEqual({ best: 13, again: false })
    expect(flex('SlavaMine').servers.every((s) => s.seasons === 0)).toBe(true)
  })

  test('without the service the own page takes servers and the streak from the launcher', () => {
    const card = { showcase: null, stats: null } as never
    const played = [{ key: 'play.elytra.pro', label: '', seconds: 7200 }, { key: 'mc.a.ru', label: 'Анархия', seconds: 36_000 }, { key: 'b.ru', label: 'B', seconds: 60 }]
    const f = withCard(null, card, 0, { servers: played, streak: 4 })
    expect(f.servers.map((s) => [s.name, s.ip, s.hours])).toEqual([['Анархия', 'mc.a.ru', 10], ['play.elytra.pro', 'play.elytra.pro', 2]])
    expect(f.streak).toEqual({ cur: 4, best: 4 })
    expect(withCard(null, card, 0, { servers: [], streak: 0 }).streak).toBeNull()
    expect(withCard(flex('SlavaMine'), card, 0, { servers: played, streak: 4 }).servers[0]!.name).toBe('FunTime')
  })
  test('server names are short', () => {
    expect(serverName('ff.funtime.su')).toBe('funtime.su')
    expect(serverName('ChaosLand — лучший сервер')).toBe('ChaosLand')
  })
})
