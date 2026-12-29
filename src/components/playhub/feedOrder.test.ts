import { describe, expect, test } from 'bun:test'
import { feedOrder, feedStep, type OrderKeys } from './feedOrder'

const s = (id: string, market: string, online: number, boostPoints = 0, onlineUnknown = false) => ({ id, market, online, boostPoints, onlineUnknown })
const ids = (l: (OrderKeys & { id: string })[]) => l.map((x) => x.id).join(' ')

describe('порядок серверов в каталоге', () => {
  const list = [s('купленный-пустой', 'RU', 0, 146), s('ru-пустой', 'RU', 0), s('ru', 'RU', 40), s('en-пустой', 'EN', 0), s('en', 'EN', 7), s('en-купленный', 'EN', 0, 10), s('ru-неизвестно', 'RU', 0, 0, true)]
  test('у русского игрока пустые уходят вниз, купленное место стоит', () => {
    expect(ids(feedOrder(list, 'RU'))).toBe('купленный-пустой ru en en-купленный ru-неизвестно ru-пустой en-пустой')
    expect(ids(feedOrder(list, 'CIS'))).toBe(ids(feedOrder(list, 'RU')))
  })
  test('за пределами СНГ сначала серверы не русского рынка', () => {
    expect(ids(feedOrder(list, 'INTL'))).toBe('en en-купленный en-пустой купленный-пустой ru ru-неизвестно ru-пустой')
    expect(feedStep('INTL')).toBeGreaterThan(feedStep('RU'))
  })
  test('исходный список не меняется', () => {
    const before = ids(list)
    feedOrder(list, 'INTL')
    expect(ids(list)).toBe(before)
  })
})
