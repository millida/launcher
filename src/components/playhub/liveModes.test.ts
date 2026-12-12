import { afterAll, expect, setSystemTime, test } from 'bun:test'

const asked: string[] = []
let modesStatus = 200

const realFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request) => {
  const path = String(input).replace(/^.*?\/v2/, '')
  // The second API address answers the same way; only requests to the first one count as "asked".
  if (!String(input).startsWith('https://api.millida.trade')) asked.push(path)
  if (path === '/rating/modes') return new Response(JSON.stringify({ modes: [] }), { status: modesStatus })
  return new Response('{}', { status: 503 })
}) as unknown as typeof fetch

const { MODES_EMPTY_TTL_MS, loadLiveModes, modesFallbackAllowed } = await import('./data')

afterAll(() => {
  setSystemTime()
  globalThis.fetch = realFetch
})

// error of /rating/modes -> may the shelf fall back to ~30 per-category requests.
const fallback: Array<[unknown, boolean, string]> = [
  ['http 503', false, 'a down API must not get thirty more requests from every launcher'],
  ['http 502: Bad Gateway', false, 'a 5xx with a body is the same outage'],
  ['http 429', false, 'the limiter asked to slow down'],
  ['нет связи (connection refused — соединение не установилось: проверь брандмауэр, VPN и антивирус)', false, 'no connection'],
  ['http 403', false, 'the shield page'],
  ['http 404: Cannot GET /v2/rating/modes', true, 'an older service without the summary still gets its shelf'],
  ['http 404', true, 'the same without a body'],
  ['http 400: bad market', true, 'a meaningful refusal of the summary is not an outage'],
]

test.each(fallback)('modesFallbackAllowed(%p) -> %p: %s', (err, want, why) => {
  expect(modesFallbackAllowed(err), why).toBe(want)
})

test('сбой службы: один запрос без запасного пути, пустая полка не спрашивается снова пять минут', async () => {
  const T0 = Date.parse('2026-11-28T12:00:00Z')
  setSystemTime(T0)
  modesStatus = 503
  expect(await loadLiveModes()).toEqual([])
  expect(asked, 'the fallback fired its per-category requests at a down API').toEqual(['/rating/modes'])
  setSystemTime(T0 + MODES_EMPTY_TTL_MS - 1)
  expect(await loadLiveModes()).toEqual([])
  expect(asked.length, 'every shelf open re-asked a down API').toBe(1)
  setSystemTime(T0 + MODES_EMPTY_TTL_MS + 1)
  await loadLiveModes()
  expect(asked.length, 'after five minutes the shelf asks again').toBe(2)
})

test('служба без сводки: запасной путь по категориям работает, как раньше', async () => {
  setSystemTime(Date.parse('2026-11-28T13:00:00Z'))
  asked.length = 0
  modesStatus = 404
  await loadLiveModes()
  expect(asked[0]).toBe('/rating/modes')
  expect(asked.length, 'the per-category fallback must still run for an older service').toBeGreaterThan(3)
})
