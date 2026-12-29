import { expect, test } from 'bun:test'
import { crashTones, isUnknownKind, suspectsOf } from './crashCulprit'
import { crashWhy } from './crashWhy'

test('unknown kind is the empty one too', () => {
  expect(isUnknownKind('unknown')).toBe(true)
  expect(isUnknownKind('')).toBe(true)
  expect(isUnknownKind(undefined)).toBe(true)
  expect(isUnknownKind('mixin')).toBe(false)
})

test('подозреваемые для поиска: без повторов и без мода Millida', () => {
  expect(suspectsOf({ culprits: ['iris.jar', 'iris.jar', '', 'millida-mod-fabric-1.21.1-0.3.35.jar'] })).toEqual(['iris.jar'])
  expect(suspectsOf({})).toEqual([])
})

test('мод назван только со слов загрузчика', () => {
  const info = { kind: 'mixin', culprits: ['sodium-0.5.8.jar'] }
  expect(crashWhy({ ...info, loaderNamed: true })).toContain('sodium')
  expect(crashWhy(info)).not.toContain('sodium')
  expect(crashWhy({ kind: 'unknown', culprits: ['sodium-0.5.8.jar'] })).toBe(null)
})

test('главная кнопка одна', () => {
  const main = (f: Parameters<typeof crashTones>[0]) => Object.entries(crashTones(f)).filter(([, x]) => x === 'primary').map(([k]) => k)
  expect(main({ noCause: true, mainFix: false, again: false })).toEqual(['support'])
  expect(main({ noCause: true, mainFix: false, again: true })).toEqual(['bisect'])
  // главная — «Вернуть, как работало» или другое исправление ядра
  expect(main({ noCause: true, mainFix: true, again: true })).toEqual([])
  expect(main({ noCause: false, mainFix: true, again: false })).toEqual([])
  expect(main({ noCause: false, mainFix: false, again: false })).toEqual(['repair'])
})
