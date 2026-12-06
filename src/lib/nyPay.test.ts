import { describe, expect, test } from 'bun:test'
import { isPayStart, payAmount, payAmountKopecks } from './nyPay'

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
