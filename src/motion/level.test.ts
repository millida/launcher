import { beforeAll, expect, mock, test } from 'bun:test'

// Настройки и «Облегчённый режим» здесь ни при чём: проверяем только правило роста плитки.
mock.module('../lib/prefs', () => ({ hydratePrefs: async () => {}, readPref: (_k: string, d: string) => d, writePref: () => {} }))
mock.module('../lib/liteMode', () => ({ liteOn: () => lite }))
let lite = false
let calm = false
const attrs: Record<string, boolean> = {}

beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  g.document = { documentElement: { setAttribute: () => {}, toggleAttribute: (k: string, on: boolean) => void (attrs[k] = on) } }
  g.matchMedia = () => ({ matches: calm })
})

const level = await import('./level')

test('рваные кадры снижают движение, но плитка под мышью по-прежнему растёт', () => {
  level.syncLevel()
  level.stepDown()
  expect(level.motionLevel()).toBe('calm')
  expect(level.growOn()).toBe(true)
  expect(attrs['data-grow']).toBe(true)
  level.stepDown()
  expect(level.motionLevel()).toBe('off')
  expect(level.growOn()).toBe(true)
})

test('слабый ПК роста не лишает', () => {
  lite = true
  level.syncLevel()
  expect(level.growOn()).toBe(true)
  lite = false
})

test('человек сам убрал движение или так настроена система — плитка стоит', () => {
  level.setLevel('calm')
  expect(level.growOn()).toBe(false)
  expect(attrs['data-grow']).toBe(false)
  level.setLevel('full')
  expect(level.growOn()).toBe(true)
  calm = true
  level.syncLevel()
  expect(level.growOn()).toBe(false)
  calm = false
})
