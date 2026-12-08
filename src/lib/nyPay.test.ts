import { describe, expect, test } from 'bun:test'
import { isPayStart, packFor, payAmount, payAmountKopecks } from './nyPay'

describe('оплата одним шагом: ответы службы', () => {
  const CASES: [unknown, boolean, string][] = [
    [{ status: 'bought', kind: 'ruby-pack', balance: 900 }, true, 'хватило денег, купили сразу'],
    [{ status: 'topup', kind: 'ruby-pack', topupId: 't1', checkoutUrl: 'https://millida.net/checkout/topup/t1', amountKopecks: 10000, missingKopecks: 5000 }, true, 'нужна оплата'],
    [{ status: 'topup', kind: 'ruby-pack' }, false, 'без ссылки идти некуда'],
    [null, false, 'пусто'],
    [{ status: 'weird' }, false, 'чужой статус'],
  ]
  test.each(CASES)('%j -> %s (%s)', (v, ok) => {
    expect(isPayStart(v)).toBe(ok)
  })

  test('меньше минимального пополнения платят минимум', () => {
    expect(payAmountKopecks(5000)).toBe(10000)
    expect(payAmountKopecks(25000)).toBe(25000)
  })
})

test('the pack on the «Buy · N ₽» button is the one the service will take', () => {
  const packs = [
    { code: 'starter', rubies: 1490, kopecks: 9900, oneTime: true },
    { code: 'second', rubies: 1600, kopecks: 14900, oneTime: true },
    { code: 'handful', rubies: 650, kopecks: 9900 },
    { code: 'pinch', rubies: 1020, kopecks: 14900 },
    { code: 'vault', rubies: 30000, kopecks: 300000 },
  ]
  expect(packFor(packs, 500)?.code, 'cheapest covering; at equal price the bigger one').toBe('starter')
  expect(packFor(packs.slice(1), 700)?.code, 'one-time «second» is never picked for an item').toBe('pinch')
  expect(packFor(packs.slice(1), 99999)?.code, 'nothing covers — the biggest').toBe('vault')
  expect(packFor([], 10)).toBeNull()
})

describe('оплата одним шагом: сумма на кнопке совпадает со счётом службы', () => {
  const CASES: [why: string, missing: number, currency: 'RUB' | 'USD', rate: number | null, want: { currency: 'RUB' | 'USD'; minor: number } | null][] = [
    ['рубли - не меньше минимального пополнения', 5_000, 'RUB', null, { currency: 'RUB', minor: 10_000 }],
    ['доллары - не меньше минимума карты, иначе останется только крипта', 9_000, 'USD', 90, { currency: 'USD', minor: 500 }],
    ['доллары - недостающее по курсу, с округлением вверх', 90_001, 'USD', 90, { currency: 'USD', minor: 1_001 }],
    ['без курса долларовую сумму не назвать', 90_000, 'USD', null, null],
  ]
  test.each(CASES)('%s', (_why, missing, currency, rate, want) => {
    expect(payAmount(missing, currency, rate)).toEqual(want)
  })
})
