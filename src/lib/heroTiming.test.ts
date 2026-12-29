import { beforeEach, expect, mock, test } from 'bun:test'

const sent: { data: Record<string, unknown>; ok?: boolean }[] = []
mock.module('./telemetry', () => ({ track: (_: string, data: Record<string, unknown>, opts: { ok?: boolean }) => void sent.push({ data, ok: opts.ok }) }))
const { heroEnd, heroOpened, heroStep } = await import('./heroTiming')

beforeEach(() => {
  heroEnd('nogl')
  sent.length = 0
})

test('один итог на открытие: шаги по порядку, второй показ того же открытия молчит', () => {
  heroOpened()
  heroStep('worn')
  heroStep('worn')
  heroEnd('shown')
  heroEnd('late')
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ ok: true, data: { what: 'hero3d', how: 'shown', screen: 'shop' } })
  expect(sent[0]!.data.worn).toBeNumber()
  expect(sent[0]!.data).not.toHaveProperty('idle')
})

test('вернулся в магазин, герой уже стоит — второй раз не пишем, а сбой пишем', () => {
  heroOpened()
  heroEnd('shown')
  expect(sent).toEqual([])
  heroOpened()
  heroEnd('nogl')
  expect(sent.map((x) => x.data.how)).toEqual(['nogl'])
})

test('заглянул и сразу ушёл — не считаем; герой не открывался — тоже', () => {
  heroOpened()
  heroEnd('left')
  heroStep('dressed')
  heroEnd('nogl')
  expect(sent).toEqual([])
})
