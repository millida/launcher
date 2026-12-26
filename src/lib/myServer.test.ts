import { describe, expect, it } from 'bun:test'
import { clock, endsSoon, pickMyServer, serverKind, wakePercent } from './myServer'

const s = (id: string, status: string, more = {}) => ({ id, status, ...more })

describe('свой сервер: что показать', () => {
  it('незнакомый и пустой статус — спит, а не работает', () => {
    expect(serverKind('SLEEPING')).toBe('sleep')
    expect(serverKind('')).toBe('sleep')
    expect(serverKind('STOPPED')).toBe('sleep')
    expect(serverKind('SUSPENDED')).toBe('off')
  })

  it('первым идёт сервер, где играют, потом работающий, потом последний по времени', () => {
    const a = s('a', 'SLEEPING', { lastSeenAt: '2026-12-25T10:00:00Z' })
    const b = s('b', 'RUNNING', { playersOnline: 0 })
    const c = s('c', 'RUNNING', { playersOnline: 2 })
    const d = s('d', 'SLEEPING', { lastSeenAt: '2026-12-26T10:00:00Z' })
    expect(pickMyServer([a, b, c, d])?.id).toBe('c')
    expect(pickMyServer([a, b, d])?.id).toBe('b')
    expect(pickMyServer([a, d])?.id).toBe('d')
    expect(pickMyServer([])).toBeNull()
  })

  it('о конце срока говорим только платному и только за три дня', () => {
    const now = Date.parse('2026-12-26T00:00:00Z')
    const paid = { planPriceKopecks: 34900 }
    expect(endsSoon(s('a', 'RUNNING', { ...paid, expiresAt: '2026-12-27T12:00:00Z' }), now)).toBe(2)
    expect(endsSoon(s('a', 'RUNNING', { ...paid, expiresAt: '2027-01-20T00:00:00Z' }), now)).toBeNull()
    expect(endsSoon(s('a', 'SUSPENDED', { ...paid, expiresAt: '2026-12-20T00:00:00Z' }), now)).toBe(0)
    expect(endsSoon(s('a', 'RUNNING', { expiresAt: '2026-12-27T00:00:00Z' }), now)).toBeNull()
  })

  it('полоса пробуждения растёт и не доходит до конца сама', () => {
    expect(wakePercent(0)).toBe(0)
    expect(wakePercent(30_000)).toBeGreaterThan(wakePercent(10_000))
    expect(wakePercent(3_600_000)).toBe(95)
    expect(clock(64_900)).toBe('1:04')
  })
})
