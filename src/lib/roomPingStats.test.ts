import { expect, test } from 'bun:test'
import { roomPingStats } from './roomPingStats'

test('медиана, p75 и плохие — по пингам комнат, топ — первые три адреса', () => {
  const s = roomPingStats(
    [
      { address: 'a.example:25565', ms: 90 },
      { address: 'b.example', ms: 120 },
      { address: 'c.example', ms: 200 },
      { address: 'd.example', ms: 60 },
    ],
    'Asia/Yerevan',
    ['a.example:25565', 'zzz', 'c.example'],
  )
  expect(s).toEqual({ what: 'rooms_ping', n: 4, median: 120, p75: 200, bad: 1, tz: 'Asia/Yerevan', top: 'a.example:25565=90,c.example=200' })
})

test('меньше трёх замеров — ничего не шлём', () => {
  expect(roomPingStats([{ address: 'a', ms: 50 }], 'Europe/Moscow', ['a'])).toBeNull()
})
