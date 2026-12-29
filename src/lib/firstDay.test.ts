import { beforeEach, expect, mock, test } from 'bun:test'

const prefs = new Map<string, string>()
mock.module('./prefs', () => ({ readPref: (k: string, or: string) => prefs.get(k) ?? or, writePref: (k: string, v: string) => void prefs.set(k, v) }))
const { firstDay, firstDayEnds, newcomerHere, startFirstDay } = await import('./firstDay')

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
beforeEach(() => prefs.clear())

test('первый день кончается в шесть утра, а поставленный ночью длится не меньше шести часов', () => {
  const cases: [number, number][] = [
    [at(26, 10), at(27, 6)],
    [at(26, 23, 50), at(27, 6)],
    [at(26, 1), at(27, 6)],
    [at(26, 0, 30), at(27, 6)],
    [at(26, 23), at(27, 6)],
  ]
  for (const [start, end] of cases) expect(new Date(firstDayEnds(start)).toString()).toBe(new Date(end).toString())
})

test('у тех, кто уже был в лаунчере до нового запуска, первого дня нет', () => {
  expect(firstDay(at(26, 12))).toBe(false)
  expect(newcomerHere()).toBe(false)
})

test('отметка ставится один раз: перезапуск первый день не продлевает', () => {
  startFirstDay(at(26, 12))
  startFirstDay(at(27, 5))
  expect(firstDay(at(26, 20))).toBe(true)
  expect(firstDay(at(27, 5, 59))).toBe(true)
  expect(firstDay(at(27, 6))).toBe(false)
  expect(newcomerHere()).toBe(true)
})

test('часы перевели назад: окна не молчат вечно', () => {
  startFirstDay(at(26, 12))
  expect(firstDay(at(20, 12))).toBe(false)
})
