import { beforeEach, describe, expect, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
})

const { eventNow, nyLocalAnswer, setLocalConfig } = await import('./nyLocal')

/** «Служба»: только чтение, запись сюда — провал теста. */
const calls: string[] = []
const live = async (p: string) => {
  calls.push(p)
  if (p === '/cosmetics/catalog') return { items: [] }
  return {}
}
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

describe('local New Year mode answers on this PC and never writes to the service', () => {
  beforeEach(() => {
    store.clear()
    calls.length = 0
  })

  test('the event clock runs on from the picked moment', () => {
    setLocalConfig({ at: '2026-12-25T09:00:00Z', setAt: Date.now() - 60_000 })
    expect(eventNow()).toBeGreaterThanOrEqual(Date.parse('2026-12-25T09:01:00Z') - 50)
  })

  test('the elf letter goes once, then answers ALREADY_SENT, and closes after 25.12', async () => {
    setLocalConfig({ at: '2026-12-10T09:00:00Z', setAt: Date.now() })
    const sent = await nyLocalAnswer<{ item: { name: string } }>('/launcher/elf-letter', post({ mood: 'good', wishes: [] }), live)
    expect(sent.item.name).toBeTruthy()
    await expect(nyLocalAnswer('/launcher/elf-letter', post({ mood: 'good', wishes: [] }), live)).rejects.toThrow('ALREADY_SENT')
    setLocalConfig({ at: '2026-12-27T09:00:00Z', setAt: Date.now() })
    await expect(nyLocalAnswer('/launcher/elf-letter', post({ mood: 'naughty', wishes: [] }), live)).rejects.toThrow('CLOSED')
  })

  test('a purchase is refused locally instead of reaching the service', async () => {
    setLocalConfig({ at: '2026-12-10T09:00:00Z', setAt: Date.now() })
    await expect(nyLocalAnswer('/rubies/shop/buy', post({ code: 'X' }), live)).rejects.toThrow('Локальный режим')
    expect(calls.filter((c) => c.startsWith('/rubies/shop/buy'))).toEqual([])
  })

  test('the final season item cannot be topped up', async () => {
    setLocalConfig({ at: '2026-12-10T09:00:00Z', setAt: Date.now() })
    await expect(nyLocalAnswer('/rubies/fragments/complete', post({ code: 'demo-ny-6' }), live)).rejects.toThrow('FINAL_ITEM')
  })

  test('the workshop path of the first week asks 15 stars and claims a step locally', async () => {
    setLocalConfig({ at: '2026-12-03T09:00:00Z', setAt: Date.now() })
    const path = await nyLocalAnswer<{ need: number; theme: string }>('/rubies/weekly', undefined, live)
    expect(path.need).toBe(15)
    expect(path.theme).toBe('workshop')
    const res = await nyLocalAnswer<{ granted: { kind: string } }>('/rubies/weekly/claim', post({ at: 7 }), live)
    expect(res.granted.kind).toBe('SHARDS')
  })

  test('the season opens one cell per day, and a claimed cell stays claimed', async () => {
    setLocalConfig({ at: '2026-12-05T09:00:00Z', setAt: Date.now() })
    type S = { season: { day: number; cells: number; theme: string }; track: { day: number; freeState: string }[] }
    const s = await nyLocalAnswer<S>('/rubies/daily?streak=2', undefined, live)
    expect(s.season).toMatchObject({ day: 5, cells: 31, theme: 'newyear' })
    expect(s.track[5]!.freeState).toBe('future')
    await nyLocalAnswer('/rubies/daily/claim', post({ day: 3, row: 'free' }), live)
    const again = await nyLocalAnswer<S>('/rubies/daily?streak=2', undefined, live)
    expect(again.track[2]!.freeState).toBe('claimed')
    expect(calls.some((c) => c.startsWith('/rubies/daily'))).toBe(false)
  })
})
