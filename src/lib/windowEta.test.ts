import { beforeEach, describe, expect, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
})
const { FIRST_WINDOW_MS, expectedWindowMs, rememberWindowMs, windowWait } = await import('./windowEta')

beforeEach(() => store.clear())

describe('сколько ждать окно игры', () => {
  test('у новой сборки — обычное время первого запуска, дальше её собственное', () => {
    expect(expectedWindowMs('A')).toBe(FIRST_WINDOW_MS)
    rememberWindowMs('A', 60_000)
    expect(expectedWindowMs('A')).toBe(60_000)
    expect(expectedWindowMs('B'), 'чужое время не подходит').toBe(FIRST_WINDOW_MS)
  })
  test('один медленный запуск не растягивает следующий целиком', () => {
    rememberWindowMs('A', 20_000)
    rememberWindowMs('A', 100_000)
    expect(expectedWindowMs('A')).toBe(60_000)
  })
  test('мусор в памяти и нелепые числа не ломают ожидание', () => {
    store.set('m-window-ms', '{"x":1}')
    expect(expectedWindowMs('A')).toBe(FIRST_WINDOW_MS)
    store.set('m-window-ms', '[["A","x"],["A",9999999]]')
    expect(expectedWindowMs('A')).toBe(240_000)
    rememberWindowMs('A', Number.NaN)
    rememberWindowMs('', 5_000)
    expect(expectedWindowMs('A')).toBe(240_000)
  })
  test('помнит последние сорок сборок', () => {
    for (let i = 0; i < 60; i++) rememberWindowMs('p' + i, 10_000)
    expect(expectedWindowMs('p59')).toBe(10_000)
    expect(expectedWindowMs('p0')).toBe(FIRST_WINDOW_MS)
  })
})

describe('ход ожидания', () => {
  const cases: Array<[number, number, number | null, string]> = [
    [0, 0, 30, 'начало'],
    [10_000, 31, 20, 'крупные секунды идут пятёрками'],
    [16_000, 49, 14, 'последние пятнадцать — по одной'],
    [29_500, 90, 1, 'под конец'],
    [30_000, 92, null, 'обычное время вышло: числа нет, полоса почти полная'],
    [300_000, 99, null, 'ста процентов без окна не бывает'],
    [-5_000, 0, 30, 'часы перевели назад'],
  ]
  for (const [gone, pct, left, why] of cases) test(why, () => expect(windowWait(1_000_000, 30_000, 1_000_000 + gone)).toEqual({ pct, left }))
})
