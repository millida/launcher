import { describe, expect, test } from 'bun:test'
import { filterRooms, lobbyTargetKey, newcomers } from './party'

const room = (kind: 'build' | 'version' | 'premium' | 'server', ref: string) => ({ target: { kind, ref } })
const rooms = [room('server', 'pvp.millida.net'), room('server', 'play.other.net'), room('build', 'a'), room('premium', 'b'), room('version', '1.21.1')]
const ours = new Set(['pvp.millida.net'])

describe('party room filter', () => {
  test('all keeps everything', () => expect(filterRooms(rooms, 'all', ours)).toHaveLength(5))
  test('modes are the Millida servers', () => expect(filterRooms(rooms, 'modes', ours)).toEqual([rooms[0]]))
  test('servers are the other servers', () => expect(filterRooms(rooms, 'servers', ours)).toEqual([rooms[1]]))
  test('builds include premium', () => expect(filterRooms(rooms, 'builds', ours)).toEqual([rooms[2], rooms[3]]))
  test('vanilla is the clean versions', () => expect(filterRooms(rooms, 'vanilla', ours)).toEqual([rooms[4]]))
})

describe('party target key and newcomers', () => {
  test('keys: version by number, server by address, premium by slug, builds have none', () => {
    expect(lobbyTargetKey({ kind: 'version', version: '1.21.4' })).toBe('version|1.21.4|')
    expect(lobbyTargetKey({ kind: 'server', ip: 'mcru.me' })).toBe('server|mcru.me|')
    expect(lobbyTargetKey({ kind: 'premium', id: 'x', slug: 'tm' })).toBe('premium|tm|')
    expect(lobbyTargetKey({ kind: 'premium', id: 'x', slug: null })).toBe('premium|x|')
    expect(lobbyTargetKey({ kind: 'build' })).toBeNull()
    expect(lobbyTargetKey(null)).toBeNull()
  })
  test('newcomers: new ids except me; nothing without a previous roster', () => {
    expect(newcomers(['me'], ['me', 'a'], 'me')).toEqual(['a'])
    expect(newcomers(['me', 'a'], ['me', 'a'], 'me')).toEqual([])
    expect(newcomers(null, ['me', 'a'], 'me')).toEqual([])
  })
})
