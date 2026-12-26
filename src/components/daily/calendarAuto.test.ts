import { beforeEach, expect, mock, test } from 'bun:test'

const went: string[] = []
const store = new Map<string, string>()
;(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
;(globalThis as Record<string, unknown>).window = Object.assign((globalThis as { window?: object }).window ?? {}, { setTimeout: (f: () => void) => (f(), 0), clearTimeout: () => {} })
let modal = false
mock.module('../../lib/openShopAt', () => ({ openShopAt: (id: string) => void went.push(id) }))
mock.module('../../lib/api', () => ({ hasMillidaAccount: () => true }))
mock.module('./track', () => ({ todayKey: () => 26 }))
mock.module('../../state/daily', () => ({ dailyReady: () => true, useDaily: { getState: () => ({ status: {}, setModal: (v: boolean) => void (modal = v) }) } }))
const { BONUS_SHELF, openBonus } = await import('./calendarAuto')

beforeEach(() => {
  went.length = 0
  store.clear()
  modal = false
})

test('«Забери бонус» ведёт на вещи дня и открывает окно; в этот день само оно больше не выскочит', () => {
  openBonus()
  expect(went).toEqual([BONUS_SHELF])
  expect(modal).toBe(true)
  expect(store.get('m-nycal-auto')).toBe('26')
})
