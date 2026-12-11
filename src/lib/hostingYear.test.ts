import { expect, test } from 'bun:test'
import { perMonthShown, yearMonthOf } from './hostingYear'

const q = (terms: { months: number; perMonthKopecks: number; holiday?: boolean }[], priceMinor = 44900) => ({ code: 'mc-8', displayCurrency: 'RUB' as const, priceMinor, terms })

test('год дешевле месяца — «от» берёт год, рубли целыми', () => {
  expect(yearMonthOf(q([{ months: 12, perMonthKopecks: 26949 }])).yearMinor).toBe(26900)
})
test('нет года или он не дешевле — без «от»', () => {
  expect(yearMonthOf(q([])).yearMinor).toBeNull()
  expect(yearMonthOf(q([{ months: 12, perMonthKopecks: 44900 }])).yearMinor).toBeNull()
  expect(yearMonthOf(q([{ months: 12, perMonthKopecks: 10000, holiday: true }])).yearMinor).toBeNull()
})
test('доллары не округляются', () => {
  expect(perMonthShown(349, 'USD')).toBe(349)
})
