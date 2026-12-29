import { expect, mock, test } from 'bun:test'

const answers: (() => Promise<unknown>)[] = []
const asked: string[] = []
mock.module('../lib/api', () => ({ hasMillidaAccount: () => true, api: (path: string) => (asked.push(path), answers.shift()!()) }))
const { isLegend, useLegends } = await import('./legends')

test('значок узнаёт человека и по номеру, и по нику в любом регистре', async () => {
  answers.push(async () => ({ legends: [{ userId: 'u-1', nickname: 'Grom228' }, { userId: 'u-2', nickname: null }] }))
  await useLegends.getState().load()
  const s = useLegends.getState()
  expect([isLegend(s, 'u-1'), isLegend(s, null, 'grom228 '), isLegend(s, 'u-2'), isLegend(s, 'u-3', 'Kirpich'), isLegend(s, null, null)]).toEqual([true, true, true, false, false])
})

test('список спрашивается раз в полчаса, ошибка старой службы его не стирает', async () => {
  await useLegends.getState().load()
  expect(asked).toHaveLength(1)
  useLegends.setState({ at: 0 })
  answers.push(async () => Promise.reject(new Error('404')))
  await useLegends.getState().load()
  expect(asked).toHaveLength(2)
  expect(isLegend(useLegends.getState(), 'u-1')).toBe(true)
})
