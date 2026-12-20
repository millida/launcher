import { beforeEach, describe, expect, mock, test } from 'bun:test'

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
}))
mock.module('./api', () => ({ api: async () => paidList }))

const { pinAutoAdd, takesPaidPlaces } = await import('./autoadd')

beforeEach(() => {
  store.clear()
  calls.length = 0
  settings = {}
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
          ],
        ],
      },
    ])
    expect(JSON.parse(store.get('m-autoadd-pinned') || '{}')).toEqual({ OneBlock: [] })
  })

  test('an ordinary pack still gets the paid places pinned as auto-add, and nothing is taken back', async () => {
    settings = { catalogPackSlug: 'arcania' }
    await pinAutoAdd('Arcania')
    expect(calls.some((c) => c.cmd === 'unpinPaid')).toBe(false)
    const pins = calls.filter((c) => c.cmd === 'pin').map((c) => c.args)
    expect(pins).toHaveLength(2)
    expect(pins).toContainEqual(['Arcania', 'SkyBars', 'paid.example', true])
    expect(pins).toContainEqual(['Arcania', 'bare.example', 'bare.example', true])
    expect(JSON.parse(store.get('m-autoadd-pinned') || '{}')).toEqual({ Arcania: ['paid.example', 'bare.example'] })
  })
})
