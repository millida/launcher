import { describe, expect, test } from 'bun:test'
import { isPayStart, payAmountKopecks } from './nyPay'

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
