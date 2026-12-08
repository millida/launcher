import { expect, test } from 'bun:test'
import { Ecc, QrCode } from './qrcodegen'

test('QR кодирует ссылку СБП в квадрат модулей', () => {
  const qr = QrCode.encodeText('https://qr.nspk.ru/AS10003P3RH0LJ2A9ENVPIJ?type=02&sum=24900', Ecc.MEDIUM)
  expect(qr.size).toBeGreaterThanOrEqual(25)
  expect(qr.getModule(0, 0)).toBe(true)
  expect(qr.getModule(7, 7)).toBe(false)
})
