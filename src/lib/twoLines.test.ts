import { expect, test } from 'bun:test'
import { twoLineWidth } from './twoLines'

test('длинное имя считается по лучшему переносу, короткое остаётся обычным', () => {
  expect(twoLineWidth('Уши кота')).toBe(0)
  expect(twoLineWidth('Вязаная шапка с помпоном')).toBe(0)
  expect(twoLineWidth('Голова аниматронного дракона')).toBe('Голова аниматронного'.length)
  expect(twoLineWidth('Смешанные огненные крылья (старые)')).toBe('Смешанные огненные'.length)
  expect(twoLineWidth('Аккумуляторщикопохожий')).toBe(22)
})
