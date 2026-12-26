import { describe, expect, test } from 'bun:test'
import { moodOf } from './figureMood'

const rar = (id: string) => ({ hat: 'COMMON', wings: 'LEGENDARY' })[id]

describe('moodOf: реакция персонажа на смену наряда', () => {
  test('надел обычную вещь — радуется', () => expect(moodOf([], ['hat'], rar)).toBe('happy'))
  test('надел редкую — разглядывает себя', () => expect(moodOf(['hat'], ['hat', 'wings'], rar)).toBe('proud'))
  test('сняли всё — мёрзнет', () => expect(moodOf(['hat', 'wings'], [], rar)).toBe('cold'))
  test('сняли одну из двух — молчит', () => expect(moodOf(['hat', 'wings'], ['hat'], rar)).toBeNull())
  test('ничего не поменялось — молчит', () => expect(moodOf(['hat'], ['hat'], rar)).toBeNull())
})
