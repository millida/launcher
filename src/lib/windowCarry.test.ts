import { beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

// src-tauri/src/window_carry.js: ядро выполняет его в окне, когда у компьютера два профиля окна (25.12.2026: 2 119 ПК).
type Given = { at: number; data: Record<string, string> }
const run = new Function('return ' + readFileSync('src-tauri/src/window_carry.js', 'utf8').replace(/^(\s*\/\/.*\n)+/, ''))() as (
  mode: 'give' | 'take',
  given?: Given,
) => Record<string, string> | null

let store: Map<string, string>
beforeEach(() => {
  store = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return store.size
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  })
})

test('отдаётся то, что человек выбрал сам, без входа, номера установки и кэшей', () => {
  store.set('m-outfits:acc1', '[]')
  store.set('m-lobby-mode', '{"id":"x"}')
  store.set('m-last-Моя сборка', '1')
  for (const k of ['m-accounts', 'm-active', 'm-install-id', 'm-telemetry-queue', 'm-accent', 'm-upd-failed', 'catalog-view:mods']) store.set(k, 'x')
  expect(Object.keys(run('give')!).sort()).toEqual(['m-last-Моя сборка', 'm-lobby-mode', 'm-outfits:acc1'])
})

test('своё остаётся, недостающее приходит, избранное складывается', () => {
  store.set('m-lobby-mode', 'свой')
  store.set('m-cosmetic-stars', '["wings"]')
  store.set('m-outfits:acc1', '[{"id":"a","name":"мой"}]')
  store.set('m-catalog-stars', '[{"section":"mod","card":{"slug":"jei"}}]')
  run('take', {
    at: 5,
    data: {
      'm-lobby-mode': 'чужой',
      'm-discord': '0',
      'm-cosmetic-stars': '["wings","halo"]',
      'm-outfits:acc1': '[{"id":"a","name":"другой"},{"id":"b"}]',
      'm-catalog-stars': '[{"section":"mod","card":{"slug":"jei"}},{"section":"mod","card":{"slug":"jade"}}]',
      'm-accounts': '[]',
    },
  })
  expect(store.get('m-lobby-mode')).toBe('свой')
  expect(store.get('m-discord')).toBe('0')
  expect(JSON.parse(store.get('m-cosmetic-stars')!)).toEqual(['wings', 'halo'])
  expect(JSON.parse(store.get('m-outfits:acc1')!)).toEqual([{ id: 'a', name: 'мой' }, { id: 'b' }])
  expect(JSON.parse(store.get('m-catalog-stars')!)).toHaveLength(2)
  expect(store.has('m-accounts')).toBe(false)
})

test('перезагрузка того же окна не возвращает то, что человек убрал после переноса', () => {
  const given = { at: 5, data: { 'm-cosmetic-stars': '["halo"]' } }
  run('take', given)
  store.set('m-cosmetic-stars', '[]')
  run('take', given)
  expect(store.get('m-cosmetic-stars')).toBe('[]')
})

test('испорченный список не стирает свой', () => {
  store.set('m-cosmetic-stars', '["wings"]')
  run('take', { at: 6, data: { 'm-cosmetic-stars': '{битый' } })
  expect(store.get('m-cosmetic-stars')).toBe('["wings"]')
})
