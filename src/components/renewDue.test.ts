import { describe, expect, test } from 'bun:test'
import { pickRenewDue, renewDismissKey, type RenewDueItem } from './renewDue'

const now = new Date('2026-12-06T12:00:00Z')
const item = (o: Partial<RenewDueItem>): RenewDueItem => ({
  serverId: 's1', name: 'Мир', stage: 'soon', stopAt: '2026-12-08T12:00:00Z', autoRenew: false, missingRubles: 0, url: 'https://millida.net/hosting/s/s1?tab=tariff', ...o,
})

describe('pickRenewDue', () => {
  test('грейс важнее «скоро», даже если «скоро» встанет раньше', () => {
    const got = pickRenewDue([item({ serverId: 'a', stopAt: '2026-12-07T00:00:00Z' }), item({ serverId: 'b', stage: 'grace' })], () => false, now)
    expect(got?.serverId).toBe('b')
  })
  test('закрытое сегодня не показывается, завтра вернётся', () => {
    const x = item({})
    const key = renewDismissKey(x, now)
    expect(pickRenewDue([x], (k) => k === key, now)).toBeNull()
    expect(pickRenewDue([x], (k) => k === key, new Date(now.getTime() + 24 * 3600_000))?.serverId).toBe('s1')
  })
  test('день закрытия — по часам игрока: закрытое поздним вечером не возвращается до его полуночи', () => {
    const x = item({ stopAt: '2026-12-20T12:00:00Z' })
    const evening = new Date(2026, 11, 6, 23, 30)
    const key = renewDismissKey(x, evening)
    expect(key, 'the key names the local calendar day').toBe('millida.renewDue.s1.2026-12-06')
    expect(pickRenewDue([x], (k) => k === key, new Date(2026, 11, 6, 23, 59))).toBeNull()
    expect(pickRenewDue([x], (k) => k === key, new Date(2026, 11, 7, 0, 1))?.serverId).toBe('s1')
  })
  test('уже вставший сервер не напоминает', () => {
    expect(pickRenewDue([item({ stopAt: '2026-12-06T11:00:00Z' })], () => false, now)).toBeNull()
  })
})
