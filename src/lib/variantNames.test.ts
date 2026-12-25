import { describe, expect, test } from 'bun:test'
import { colorWord, fixTitle, genderOf, variantTitles } from './variantNames'

describe('имена расцветок', () => {
  test('род по названию вещи', () => {
    expect(genderOf('Простой плащ')).toBe('m')
    expect(genderOf('Огненная броня')).toBe('f')
    expect(genderOf('Тело повелителя нежити')).toBe('n')
    expect(genderOf('Золотое платье с пайетками')).toBe('n')
    expect(genderOf('Халат')).toBe('m')
  })
  test('цвет в роде вещи', () => {
    expect(colorWord('blue', 'Простой плащ')).toBe('синий')
    expect(colorWord('blue', 'Грозовая броня')).toBe('синяя')
    expect(colorWord('dark_red', 'Платье')).toBe('тёмно-красное')
    expect(colorWord('fire-blue', 'Броня')).toBeNull()
  })
  test('хвост-существительное службы заменяется цветом, остальное не трогаем', () => {
    expect(fixTitle('Простой плащ', 'Простой плащ глубин', 'blue')).toBe('Простой плащ — синий')
    expect(fixTitle('Грозовая броня', 'Грозовая броня заката', 'red')).toBe('Грозовая броня — красная')
    expect(fixTitle('Кигуруми пса', 'Кигуруми пса — хаски', 'husky')).toBe('Кигуруми пса — хаски')
    expect(fixTitle('Броня', 'Броня луны', 'weird')).toBe('Броня луны')
  })
  test('локальный запас называет цветом, а не случайным словом', () => {
    expect(variantTitles('Халат', ['white', 'pink'])).toEqual(['Халат', 'Халат — розовый'])
  })
})
