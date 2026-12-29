import { expect, test } from 'bun:test'
import { packCols } from './packMath'

test('сетка пакетов рубинов: меньше всего пустых мест в последнем ряду', () => {
  expect([8, 9, 10, 11, 12].map(packCols)).toEqual([4, 5, 5, 6, 6])
})
