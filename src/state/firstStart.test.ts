import { expect, mock, test } from 'bun:test'

const prefs = new Map<string, string>()
const quiet: string[] = []
mock.module('../lib/prefs', () => ({ readPref: (k: string, or: string) => prefs.get(k) ?? or, writePref: (k: string, v: string) => void prefs.set(k, v) }))
mock.module('../lib/autostart', () => ({ autostartForNewcomer: async () => void quiet.push('autostart') }))
mock.module('./firstFriend', () => ({ settleFirstFriend: () => (quiet.push('friend'), Promise.reject(new Error('нет связи'))) }))

const { firstStart, firstVisit } = await import('./firstStart')

test('новичок сразу в лобби: первый запуск пройден тут же, код друга и автозапуск сами и молча', async () => {
  expect(firstVisit()).toBe(false)
  firstStart()
  expect(prefs.get('m-onb-done'), 'второй раз первым не станет, даже если закрыли сразу').toBe('1')
  expect(Number(prefs.get('m-first-day'))).toBeGreaterThan(0)
  expect(firstVisit()).toBe(true)
  await new Promise((ok) => setTimeout(ok, 20))
  expect(quiet.sort()).toEqual(['autostart', 'friend'])
})
