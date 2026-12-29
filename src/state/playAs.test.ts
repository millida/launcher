import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import type { Account } from './accounts'
import { ownsNick, playAsNick, players } from './playAs'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } })
const { launchAuthKind } = await import('./accounts')

/** Как ядро считает UUID офлайн-ника (engine/game/mcmeta.rs). */
const offlineUuid = (nick: string) => {
  const h = createHash('md5').update('OfflinePlayer:' + nick).digest()
  h[6] = (h[6]! & 0x0f) | 0x30
  h[8] = (h[8]! & 0x3f) | 0x80
  return h.toString('hex')
}
/** С каким UUID стартует игра: сессия Millida называет UUID профиля, без неё — UUID строки, а нет и его — по нику. */
const uuidInGame = (acc: Account | null, session: { name: string; uuid: string } | null) => {
  if (launchAuthKind(acc, !!session, false, session?.name ?? '') === 'millida') return session!.uuid
  return (acc?.kind === 'offline' && acc.uuid) || offlineUuid(acc?.nick ?? '')
}
const id = () => 'new'
const OLD = { name: 'nikaron4ik', uuid: 'c6d9db59f6fc4b81a447cd6b60936a6f' }
const FRESH = { name: 'Kai', uuid: offlineUuid('Kai') }
const row = (kind: string, nick: string, more: Partial<Account> = {}): Account => ({ id: kind + nick, nick, kind, ...more })
const at = (r: { list: Account[]; active: string }) => r.list.find((a) => a.id === r.active)!

describe('who played as the Millida account keeps playing as the same person', () => {
  for (const [what, p] of [['an old profile with its own uuid', OLD], ['a new profile', FRESH]] as const)
    test(what, () => {
      const was = [row('millida', 'site-login')]
      const before = uuidInGame(was[0]!, p)
      const r = playAsNick(was, was[0]!.id, p, id)!
      expect(at(r)).toMatchObject({ kind: 'offline', nick: p.name })
      expect(uuidInGame(at(r), p), 'signed in').toBe(before)
      expect(uuidInGame(at(r), null), 'signed out of Millida later').toBe(before)
      expect(players(r.list).map((a) => a.nick)).toEqual([p.name])
      expect(r.list.some((a) => a.kind === 'millida'), 'the sign-in stays for friends, the balance and the things').toBe(true)
    })

  test('an offline nick of the same name is taken, not doubled', () => {
    const was = [row('millida', 'nikaron4ik'), row('offline', 'nikaron4ik')]
    const r = playAsNick(was, was[0]!.id, OLD, id)!
    expect(players(r.list)).toHaveLength(1)
    expect([r.active, uuidInGame(at(r), OLD)]).toEqual([was[1]!.id, OLD.uuid])
  })

  test('another spelling is another player and is left alone', () => {
    const was = [row('millida', 'nikaron4ik'), row('offline', 'Nikaron4ik')]
    const r = playAsNick(was, was[0]!.id, OLD, id)!
    expect(r.list.find((a) => a.id === was[1]!.id)).toEqual(was[1]!)
    expect(uuidInGame(at(r), OLD)).toBe(OLD.uuid)
  })

  test('the name changed on Millida: the nick follows, the player is the same', () => {
    const first = playAsNick([row('millida', 'x')], 'millidax', OLD, id)!
    const now = { ...OLD, name: 'NewName' }
    const r = playAsNick(first.list, first.active, now, id)!
    expect([at(r).nick, uuidInGame(at(r), now), players(r.list).length]).toEqual(['NewName', OLD.uuid, 1])
  })

  test('nothing changes for a licence, for a nick of one\'s own and on the second run', () => {
    for (const a of [row('microsoft', 'Kirpich'), row('offline', 'other')]) expect(playAsNick([row('millida', 'x'), a], a.id, OLD, id)).toBeNull()
    const r = playAsNick([row('millida', 'x')], 'millidax', OLD, id)!
    expect(playAsNick(r.list, r.active, OLD, id)).toBeNull()
    expect(playAsNick([row('millida', 'x')], 'millidax', { name: '', uuid: '' }, id), 'the profile is not known yet').toBeNull()
  })

  test('somebody else signed in on this computer: the first player keeps the uuid', () => {
    const first = playAsNick([row('millida', 'x')], 'millidax', OLD, id)!
    expect(uuidInGame(at(first), FRESH)).toBe(OLD.uuid)
  })
})

test('only the nick of the signed-in player has the player\'s own face', () => {
  expect([ownsNick(row('offline', 'Kai'), true, 'Kai'), ownsNick(row('offline', 'kai'), true, 'Kai'), ownsNick(row('offline', 'Kai'), false, 'Kai'), ownsNick(row('microsoft', 'Kai'), true, 'Kai')]).toEqual([true, false, false, false])
})
