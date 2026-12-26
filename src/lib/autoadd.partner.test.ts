import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage

type IpcCall = { cmd: 'pin' | 'unpin' | 'unpinPaid'; args: unknown[] }

const calls: IpcCall[] = []
let settings: Record<string, unknown> = {}
const paidList = [
  { name: 'SkyBars', ip: 'paid.example' },
  { name: '', ip: 'bare.example' },
]

mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  PACK_ACCESS_PREFIX: 'pack-access: ',
  loadProfileSettings: async () => settings,
  pinServerDat: async (...args: unknown[]) => void calls.push({ cmd: 'pin', args }),
  unpinServerDat: async (...args: unknown[]) => void calls.push({ cmd: 'unpin', args }),
  unpinPaidServerDat: async (...args: unknown[]) => void calls.push({ cmd: 'unpinPaid', args }),
  forgetAutoServers: async () => [],
}))
let apiFails = false
mock.module('./api', () => ({
  api: async () => {
    if (apiFails) throw new Error('offline')
    return paidList
  },
}))

const { pinAutoAdd, takesPaidPlaces } = await import('./autoadd')

beforeEach(() => {
  store.clear()
  calls.length = 0
  settings = {}
  apiFails = false
})

afterEach(() => {
  setSystemTime()
})

describe('packs that take paid auto-add places', () => {
  const cases: Array<[string | null, boolean, string]> = [
    ['oneblock-metalabs', false, 'the OneBlock partner asked for no paid servers in their pack (20.12.2026)'],
    ['arcania', true, 'every other catalogue pack keeps the paid places'],
    [null, true, 'a build of the player with no catalogue pack keeps the paid places'],
  ]
  for (const [slug, takes, why] of cases) {
    test(`${slug ?? 'own build'} -> ${takes ? 'paid places' : 'none'}: ${why}`, () => {
      expect(takesPaidPlaces(slug)).toBe(takes)
    })
  }
})

describe('pinAutoAdd on launch', () => {
  test('the partner pack pins nothing and takes back every paid place auto-add wrote', async () => {
    settings = { catalogPackSlug: ' oneblock-metalabs ' }
    store.set('m-autoadd-pinned', JSON.stringify({ OneBlock: ['paid.example'] }))
    await pinAutoAdd('OneBlock')
    expect(calls.filter((c) => c.cmd === 'pin')).toEqual([])
    expect(calls).toEqual([
      {
        cmd: 'unpinPaid',
        args: [
          'OneBlock',
          [
            { name: 'SkyBars', ip: 'paid.example' },
            { name: 'bare.example', ip: 'bare.example' },
            { name: '', ip: 'paid.example' },
            { name: '', ip: 'mlld.skybars.me' },
          ],
        ],
      },
    ])
    expect(JSON.parse(store.get('m-autoadd-pinned') || '{}')).toEqual({ OneBlock: [] })
  })

  test('the partner pack is cleaned without the network and of places whose paid days are over', async () => {
    settings = { catalogPackSlug: 'oneblock-metalabs' }
    apiFails = true
    setSystemTime(new Date(Date.now() + 60 * 60_000))
    store.set('m-autoadd-pinned', JSON.stringify({ OneBlock: ['old.example'] }))
    await pinAutoAdd('OneBlock')
    expect(calls).toEqual([
      { cmd: 'unpinPaid', args: ['OneBlock', [{ name: '', ip: 'old.example' }, { name: '', ip: 'mlld.skybars.me' }]] },
    ])
  })

  test('an ordinary pack still gets the paid places pinned as auto-add, and nothing is taken back', async () => {
    settings = { catalogPackSlug: 'arcania' }
    await pinAutoAdd('Arcania')
    expect(calls.some((c) => c.cmd === 'unpinPaid')).toBe(false)
    const pins = calls.filter((c) => c.cmd === 'pin').map((c) => c.args)
    expect(pins).toHaveLength(2)
    expect(pins).toContainEqual(['Arcania', 'SkyBars', 'paid.example', true])
    expect(pins).toContainEqual(['Arcania', 'bare.example', 'bare.example', true])
    expect(JSON.parse(store.get('m-autoadd-pinned') || '{}')).toEqual({
      Arcania: [
        { name: 'SkyBars', ip: 'paid.example' },
        { name: 'bare.example', ip: 'bare.example' },
      ],
    })
  })

  const expiries: Array<[string, unknown[], Array<{ name: string; ip: string }>]> = [
    [
      'an expired place goes back with the name it was pinned under, the game may have dropped our tag',
      [{ name: 'Old offer', ip: 'old.example' }, { name: 'SkyBars', ip: 'paid.example' }],
      [{ name: 'Old offer', ip: 'old.example' }],
    ],
    [
      'an older launcher remembered only the address: it goes back without a name, matched by our tag alone',
      ['old.example', 'paid.example'],
      [{ name: '', ip: 'old.example' }],
    ],
    [
      'a place that is still paid is not taken back',
      [{ name: 'SkyBars', ip: 'paid.example' }],
      [],
    ],
    [
      'broken records in storage are skipped, not sent to the core',
      [null, 7, { name: 'x' }, '', { name: 'Old offer', ip: 'old.example' }],
      [{ name: 'Old offer', ip: 'old.example' }],
    ],
  ]
  for (const [why, stored, expired] of expiries) {
    test(`expiry: ${why}`, async () => {
      settings = { catalogPackSlug: 'arcania' }
      store.set('m-autoadd-pinned', JSON.stringify({ Arcania: stored }))
      await pinAutoAdd('Arcania')
      const unpins = calls.filter((c) => c.cmd === 'unpin').map((c) => c.args)
      expect(unpins).toEqual(expired.length ? [['Arcania', expired]] : [])
    })
  }
})
