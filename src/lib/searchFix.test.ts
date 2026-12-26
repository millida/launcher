import { describe, expect, test } from 'bun:test'
import { searchVariants, swapLayout, translitRu } from './searchFix'

describe('поиск прощает раскладку и транслит', () => {
  test('английская раскладка вместо русской', () => {
    expect(swapLayout('ghbdtn')).toBe('привет')
    expect(swapLayout('Ghbdtn')).toBe('Привет')
  })
  test('русская раскладка вместо английской', () => {
    expect(swapLayout('ьщвы')).toBe('mods')
  })
  test('латиница русским звучанием', () => {
    expect(translitRu('borya')).toBe('боря')
    expect(translitRu('shaderi')).toBe('шадери')
    expect(translitRu('боря')).toBe('боря')
  })
  test('варианты запроса: без исходного текста и повторов', () => {
    expect(searchVariants('borya')).toEqual(['ищкнф', 'боря'])
    expect(searchVariants('ghbdtn')).toContain('привет')
    expect(searchVariants('ьщвы')).toEqual(['mods'])
    expect(searchVariants('b')).toEqual([])
    expect(searchVariants('мод для сборки')).toEqual(['vjl lkz c,jhrb'])
  })
})
