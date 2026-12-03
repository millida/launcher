import { describe, expect, test } from 'bun:test'
import { isUnfinishedPay, unfinishedSum } from './unfinishedPay'

describe('сгоревшая ссылка СБП: ответы службы', () => {
  const CASES: [unknown, boolean, string][] = [
    [{ topupId: 't1', amountKopecks: 50000, label: null }, true, 'есть что доплатить'],
    [{ topupId: 't1', amountKopecks: 0 }, false, 'нулевая сумма'],
    [{ topupId: '', amountKopecks: 50000 }, false, 'без адреса оплаты'],
    [null, false, 'нечего напоминать'],
    ['t1', false, 'не объект'],
  ]
  test.each(CASES)('%j -> %s (%s)', (v, ok) => {
    expect(isUnfinishedPay(v)).toBe(ok)
  })

  test('сумма для тоста без копеек', () => {
    expect(unfinishedSum(50000)).toBe('500')
    expect(unfinishedSum(12345)).toBe('123')
  })
})
