import { expect, test } from 'bun:test'
import { isPaymentUrl, isSbpQrUrl } from './payHosts'

test('оплата открывается только у провайдеров и на сайте', () => {
  expect(isPaymentUrl('https://gate.antilopay.com/pay/x')).toBe(true)
  expect(isPaymentUrl('https://pay.enot.io/inv-1')).toBe(true)
  expect(isPaymentUrl('https://millida.net/profile#plus')).toBe(true)
  expect(isPaymentUrl('http://gate.antilopay.com/pay/x')).toBe(false)
  expect(isPaymentUrl('https://antilopay.com.evil.io/')).toBe(false)
  expect(isPaymentUrl('https://evilantilopay.com/')).toBe(false)
  expect(isPaymentUrl('javascript:alert(1)')).toBe(false)
  expect(isPaymentUrl(null)).toBe(false)
})

test('QR СБП рисуется только для ссылки НСПК', () => {
  expect(isSbpQrUrl('https://qr.nspk.ru/AS1000ABC?type=02&sum=25000')).toBe(true)
  expect(isSbpQrUrl('http://qr.nspk.ru/AS1')).toBe(false)
  expect(isSbpQrUrl('https://qr.nspk.ru.evil.io/AS1')).toBe(false)
  expect(isSbpQrUrl('https://gate.antilopay.com/pay/x')).toBe(false)
  expect(isSbpQrUrl(undefined)).toBe(false)
})
