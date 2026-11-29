import { expect, test } from 'bun:test'
import {
  BACKOFF_BASE_MS,
  BACKOFF_CAP_MS,
  RETRY_AFTER_MAX_MS,
  backoffDelayMs,
  createBackoff,
  OUTAGE_AFTER_FAILURES,
  backoffError,
  createGate,
  isBackoffError,
  isNoInternet,
  isPolledRoute,
  isServerTrouble,
  retryAfterFrom,
} from './backoff'

test('потолок разброса растёт вдвое и упирается в предел', () => {
  const top = (n: number) => backoffDelayMs(n, { random: () => 1 })
  expect([1, 2, 3, 4].map(top)).toEqual([3_000, 6_000, 12_000, 24_000])
  expect(top(10)).toBe(BACKOFF_CAP_MS)
  expect(top(1000)).toBe(BACKOFF_CAP_MS)
})

test('полный разброс: от половины базы до потолка, никогда не нуль', () => {
  expect(backoffDelayMs(5, { random: () => 0 })).toBe(BACKOFF_BASE_MS / 2)
  const seen = new Set<number>()
  for (let i = 0; i < 50; i++) {
    const d = backoffDelayMs(5, { random: () => i / 50 })
    expect(d).toBeGreaterThanOrEqual(BACKOFF_BASE_MS / 2)
    expect(d).toBeLessThanOrEqual(48_000)
    seen.add(d)
  }
  expect(seen.size).toBeGreaterThan(20)
})

test('Retry-After не даёт ждать меньше, но и не замораживает навсегда', () => {
  expect(backoffDelayMs(1, { random: () => 0, retryAfterMs: 30_000 })).toBe(30_000)
  expect(backoffDelayMs(1, { random: () => 1, retryAfterMs: 1_000 })).toBe(3_000)
  expect(backoffDelayMs(1, { random: () => 0, retryAfterMs: 9_999_999 })).toBe(RETRY_AFTER_MAX_MS)
})

test('Retry-After достаётся из текста ошибки ядра', () => {
  expect(retryAfterFrom(new Error('http 503; Retry-After: 30'))).toBe(30_000)
  expect(retryAfterFrom('Перегруз; retry-after: 7')).toBe(7_000)
  expect(retryAfterFrom('http 503')).toBeNull()
  expect(retryAfterFrom(undefined)).toBeNull()
})

test('успех сбрасывает счёт ошибок', () => {
  const b = createBackoff({ random: () => 1 })
  expect([b.fail(), b.fail(), b.fail()]).toEqual([3_000, 6_000, 12_000])
  expect(b.failures()).toBe(3)
  b.ok()
  expect(b.failures()).toBe(0)
  expect(b.fail()).toBe(3_000)
  expect(b.fail('http 503; Retry-After: 90')).toBe(90_000)
})

// error text of the core -> is it the service failing (pause and show the outage) or an answer to the request.
const trouble: Array<[unknown, boolean, string]> = [
  ['http 503', true, 'the 28.11 outage: 503 for an hour and a half'],
  ['http 503: Service Unavailable', true, 'a 5xx with a body is still the service failing'],
  ['http 502; Retry-After: 30', true, 'the Retry-After tail does not hide the status'],
  ['http 429', true, 'the limiter asks to slow down'],
  ['http 429: ThrottlerException: Too Many Requests', true, 'the limiter with its body'],
  ['http 408', true, 'the request timed out on the server'],
  ['http 503: refresh-unavailable', true, 'the core could not renew the token: a server failure, not a sign-out'],
  ['refresh-unavailable', true, 'the same word without the status'],
  ['http 403', true, 'a bare 403 is the shield page: the service always names its reason'],
  ['http 403; Retry-After: 60', true, 'the shield with a wait is the shield too'],
  ['нет связи (error sending request — соединение не установилось: проверь брандмауэр, VPN и антивирус)', true, 'no connection at all'],
  [new TypeError('Failed to fetch'), true, 'the browser preview offline'],
  ['operation timed out', true, 'a hung request'],
  ['Сервис перегружен', true, 'unknown text without a status: an extra pause is cheaper than a storm'],
  ['http 401', false, 'a sign-out is not an outage'],
  ['unauthorized', false, 'the core says the session ended'],
  ['Error: unauthorized', false, 'the same after a rejected promise'],
  ['http 404', false, 'a bare 404 is how the service says an unknown code'],
  ['http 404: Party not found', false, 'the /party 404 with its reason is an answer'],
  ['http 400: nickname is too short', false, 'a bad request is the client, not the server'],
  ['http 403: Недостаточно прав', false, 'a 403 with the service reason is a refusal, not the shield'],
  ['http 409: Карточка уже снята', false, 'a conflict with a reason'],
]

test.each(trouble)('isServerTrouble(%p) -> %p: %s', (err, want, why) => {
  expect(isServerTrouble(err), why).toBe(want)
})

// error text -> is it "no internet" (the network never reached us) rather than "Millida is down".
const noInternet: Array<[unknown, boolean, string]> = [
  ['нет связи (dns error: failed to lookup address information — адрес сервера не определился: проверь DNS, VPN и антивирус)', true, 'the name did not resolve'],
  ['нет связи (A socket operation was attempted to an unreachable network. (os error 10051))', true, 'Windows says the network is unreachable'],
  [new TypeError('Failed to fetch'), true, 'the browser preview offline'],
  ['нет связи (connection refused — соединение не установилось: проверь брандмауэр, VPN и антивирус)', false, 'the internet works, our server refused'],
  ['operation timed out', false, 'a hang is our side until proven otherwise'],
  ['http 503', false, 'the server answered, so the internet works'],
]

test.each(noInternet)('isNoInternet(%p) -> %p: %s', (err, want, why) => {
  expect(isNoInternet(err), why).toBe(want)
})

test('пауза затвора узнаётся, чтобы не показывать игроку «backoff: retry in»', () => {
  expect(isBackoffError(backoffError(4_200))).toBe(true)
  expect(backoffError(4_200).message).toBe('backoff: retry in 5s')
  expect(isBackoffError('Error: backoff: retry in 12s')).toBe(true)
  expect(isBackoffError('http 503')).toBe(false)
})

test('фоновые адреса из аварии 28.11 охвачены, действия игрока нет', () => {
  for (const p of [
    '/cosmetics/equipped',
    '/friends/call/poll?after=3',
    '/cosmetics/duo/poll',
    '/launcher/heartbeat',
    '/launcher/plus',
    '/rubies/balance',
    '/party',
    '/friends/presence/heartbeat',
    '/rubies/shards',
    '/cosmetics/owned',
    '/party/shared',
    '/friends/poll?wait=25&since=1',
    '/realtime/token?x=1',
    '/launcher/telemetry',
    '/launcher/promo',
    '/rubies/daily/active',
  ]) {
    expect(isPolledRoute(p)).toBe(true)
  }
  for (const p of ['/launcher/plus/subscribe', '/rubies/shards/craft', '/party/invite', '/rubies/buy']) {
    expect(isPolledRoute(p)).toBe(false)
  }
})

test('затвор молчит всю паузу, растёт при повторах и открывается после успеха', () => {
  const g = createGate(() => 1)
  const p = '/rubies/balance'
  expect(g.wait(p, 0)).toBe(0)
  g.fail(p, 'http 503', 0)
  expect(g.wait(p, 1_000)).toBe(2_000)
  expect(g.wait(p + '?x=1', 1_000)).toBe(2_000)
  expect(g.wait(p, 3_000)).toBe(0)
  g.fail(p, 'http 503', 3_000)
  expect(g.wait(p, 3_000)).toBe(6_000)
  g.ok(p)
  expect(g.wait(p, 3_000)).toBe(0)
  g.fail(p, 'http 503', 3_000)
  expect(g.wait(p, 3_000)).toBe(3_000)
})

test('затвор слушает Retry-After и не трогает чужие адреса и 401', () => {
  const g = createGate(() => 0)
  g.fail('/party', 'http 429; Retry-After: 45', 0)
  expect(g.wait('/party', 0)).toBe(45_000)
  expect(g.wait('/party/shared', 0)).toBe(0)
  g.fail('/rubies/balance', 'http 401', 0)
  expect(g.wait('/rubies/balance', 0)).toBe(0)
  g.fail('/launcher/plus/subscribe', 'http 503', 0)
  expect(g.wait('/launcher/plus/subscribe', 0)).toBe(0)
})

test('полоса недоступности: одна ошибка — не авария, две подряд — авария, любой ответ снимает', () => {
  const g = createGate(() => 0)
  let changes = 0
  const off = g.subscribe(() => changes++)
  g.fail('/rubies/balance', 'http 503', 0)
  expect(g.outage(), 'a lone failed poll is a blip, not a reason for a bar').toBeNull()
  g.fail('/party', 'http 503', 0)
  expect(OUTAGE_AFTER_FAILURES).toBe(2)
  expect(g.outage(), 'two background routes failing in a row is an outage').toBe('down')
  g.fail('/cosmetics/equipped', 'нет связи (dns error — адрес сервера не определился: проверь DNS, VPN и антивирус)', 0)
  expect(g.outage(), 'the latest failure names the cause').toBe('offline')
  g.ok('/catalog/packs')
  expect(g.outage(), 'any answer of the service hides the bar at once').toBeNull()
  expect(changes, 'listeners hear only real changes').toBe(3)
  off()
  g.fail('/rubies/balance', 'http 503', 0)
  g.fail('/party', 'http 503', 0)
  expect(changes, 'an unsubscribed listener is not called').toBe(3)
})

test('полоса не загорается от выхода из аккаунта, осмысленного 4xx и не-фоновых адресов', () => {
  const g = createGate(() => 0)
  for (let i = 0; i < 5; i++) {
    g.fail('/rubies/balance', 'http 401', 0)
    g.fail('/party', 'http 404: Party not found', 0)
    g.fail('/rubies/buy', 'http 503', 0)
  }
  expect(g.outage()).toBeNull()
})
