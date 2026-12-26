import { expect, test } from 'bun:test'
import { movedCasePrice } from './rubies'

// Ядро лаунчера отдаёт ошибку строкой «http <статус>: <слова службы>», браузерный путь - с полями code и price.
test('PRICE_CHANGED узнаётся и по полям ошибки, и по строке из ядра', () => {
  expect(movedCasePrice(Object.assign(new Error('http 409'), { code: 'PRICE_CHANGED', price: 1600 }))).toEqual({ price: 1600 })
  expect(movedCasePrice(Object.assign(new Error('http 409'), { code: 'PRICE_CHANGED' }))).toEqual({ price: null })
  expect(movedCasePrice(new Error('http 409: Цена изменилась: 14400'))).toEqual({ price: 14400 })
  expect(movedCasePrice('http 409: Цена изменилась: 2800')).toEqual({ price: 2800 })
})

test('другие отказы не принимаются за смену цены', () => {
  for (const other of [new Error('http 409'), new Error('http 409: Бесплатный ящик уже открыт'), new Error('http 400: Цена изменилась: 5'), new Error('Не хватает рубинов'), null, undefined]) {
    expect(movedCasePrice(other)).toBeNull()
  }
})
