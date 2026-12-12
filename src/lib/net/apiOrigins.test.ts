import { beforeEach, expect, test } from 'bun:test'
import { API_ORIGINS, REMEMBER_MS, apiAlternates, apiFetch, failoverStatus, isApiUrl, resetApiOrigins } from './apiOrigins'

const NET = 'https://api.millida.net/v2/x'
const TRADE = 'https://api.millida.trade/v2/x'

beforeEach(resetApiOrigins)

function fake(answers: Record<string, number | 'down'>) {
  const asked: string[] = []
  const impl = (async (url: string) => {
    asked.push(url)
    const a = answers[new URL(url).host]
    if (a === 'down') throw new TypeError('Failed to fetch')
    return new Response('ok', { status: a })
  }) as unknown as (url: string, init?: RequestInit) => Promise<Response>
  return { asked, impl }
}

test('the list holds both addresses in order', () => {
  expect([...API_ORIGINS]).toEqual(['https://api.millida.net', 'https://api.millida.trade'])
  expect(apiAlternates(NET, 0)).toEqual([NET, TRADE])
})

test('the first address is down: the request goes to the second', async () => {
  const { asked, impl } = fake({ 'api.millida.net': 'down', 'api.millida.trade': 200 })
  const res = await apiFetch(NET, undefined, impl)
  expect(res.status).toBe(200)
  expect(asked).toEqual([NET, TRADE])
})

test('shield statuses switch, 4xx and a plain 500 do not', async () => {
  for (const s of [502, 503, 504, 521, 522, 523]) expect(failoverStatus(s)).toBe(true)
  for (const s of [400, 401, 403, 404, 429, 500]) {
    resetApiOrigins()
    const { asked, impl } = fake({ 'api.millida.net': s, 'api.millida.trade': 200 })
    expect((await apiFetch(NET, undefined, impl)).status).toBe(s)
    expect(asked).toEqual([NET])
  }
  const { asked, impl } = fake({ 'api.millida.net': 503, 'api.millida.trade': 200 })
  expect((await apiFetch(NET, undefined, impl)).status).toBe(200)
  expect(asked).toEqual([NET, TRADE])
})

test('the address that took over is remembered for ten minutes', async () => {
  let t = 1_000
  const { asked, impl } = fake({ 'api.millida.net': 'down', 'api.millida.trade': 200 })
  await apiFetch(NET, undefined, impl, () => t)
  asked.length = 0
  await apiFetch(NET, undefined, impl, () => t + 1000)
  expect(asked).toEqual([TRADE])
  asked.length = 0
  await apiFetch(NET, undefined, impl, () => t + REMEMBER_MS + 1)
  expect(asked[0]).toBe(NET)
})

test('foreign addresses are untouched', async () => {
  for (const u of ['https://evil.example/v2/x', 'https://api.millida.net.evil.example/v2/x', 'https://api.millida.net@evil.example/']) {
    expect(isApiUrl(u)).toBe(false)
    expect(apiAlternates(u)).toEqual([u])
  }
})
