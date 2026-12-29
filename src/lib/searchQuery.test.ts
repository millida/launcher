import { expect, test } from 'bun:test'
import { normalizeSearchQuery, searchQ } from './searchQuery'

test('запрос: регистр, пробелы, длина', () => {
  expect(normalizeSearchQuery('  Боря   МОД ')).toBe('боря мод')
  expect(normalizeSearchQuery('x'.repeat(100))).toHaveLength(64)
  expect(normalizeSearchQuery(null)).toBe('')
})
test('почта и телефон не уходят', () => {
  expect(normalizeSearchQuery('мод me@mail.ru')).toBe('мод')
  expect(normalizeSearchQuery('сервер +7 (912) 345-67-89')).toBe('сервер')
  expect(searchQ('a@b.cd')).toEqual({})
  expect(searchQ('Skyblock')).toEqual({ q: 'skyblock' })
})
