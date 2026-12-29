import { beforeEach, describe, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage

type Entry = { name: string; ip: string }
const pins: unknown[][] = []
const forgets: Array<{ written: Entry[]; listed: Entry[] }> = []
const tracked: unknown[][] = []
let gone: Array<{ profile: string; ip: string }> = []
let hadAlready: string[] = []

mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../ipc/commands', () => ({
  PACK_ACCESS_PREFIX: 'pack-access: ',
  loadProfileSettings: async () => ({ catalogPackSlug: 'arcania' }),
  setUiPref: async () => undefined,
  pinServerDat: async (...args: unknown[]) => {
    pins.push(args)
    return hadAlready.includes(String(args[2]))
  },
  unpinServerDat: async () => undefined,
  unpinPaidServerDat: async () => undefined,
  forgetAutoServers: async (list: Entry[], listed: Entry[]) => {
    forgets.push({ written: list, listed })
    return gone
  },
}))
mock.module('./api', () => ({ api: async () => [{ name: 'SkyBars', ip: 'paid.example' }] }))
mock.module('./telemetry', () => ({ track: (...args: unknown[]) => void tracked.push(args) }))
mock.module('../state/promo', () => ({
  usePromo: Object.assign(() => undefined, {
    getState: () => ({ promo: { serverList: [{ name: 'Анархия', addr: 'listed.example' }] } }),
    subscribe: () => () => undefined,
  }),
}))

const { pinAutoAdd } = await import('./autoadd')
const { setServerAutoAdd } = await import('./autoaddSwitch')
const { autoAddOn } = await import('./autoaddPref')
const { appliedKey } = await import('./promoApplied')
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  store.clear()
  pins.length = forgets.length = tracked.length = 0
  gone = []
  hadAlready = []
})

describe('«Добавлять серверы в список игры»', () => {
  test('is on until the player turns it off', async () => {
    expect(autoAddOn()).toBe(true)
    await pinAutoAdd('A')
    expect(pins).toEqual([['A', 'SkyBars', 'paid.example', true]])
    expect(forgets).toEqual([])
  })

  test('off: takes back what is on record as written by the launcher, every build at once, and says so to the statistics', async () => {
    store.set('m-autoadd-pinned', JSON.stringify({ C: [{ name: 'Before the record', ip: 'before.example' }] }))
    store.set('m-autoadd-written', JSON.stringify({ A: [{ name: 'SkyBars', ip: 'paid.example' }], B: [{ name: 'SkyBars', ip: 'paid.example' }, { name: 'Old', ip: 'old.example' }] }))
    setServerAutoAdd(false)
    await settle()
    expect(autoAddOn()).toBe(false)
    expect(forgets).toEqual([
      { written: [{ name: 'SkyBars', ip: 'paid.example' }, { name: 'Old', ip: 'old.example' }], listed: [{ name: 'Анархия', ip: 'listed.example' }] },
    ])
    expect(tracked).toEqual([['perf', { what: 'server_autoadd', on: false }]])
  })

  test('off: a launch pins nothing and cleans again, a running game may have written the list back', async () => {
    store.set('m-server-autoadd', '0')
    await pinAutoAdd('A')
    expect(pins).toEqual([])
    expect(forgets).toHaveLength(1)
  })

  test('on again: nothing is taken back and the next launch pins as before', async () => {
    store.set('m-server-autoadd', '0')
    setServerAutoAdd(true)
    await settle()
    await pinAutoAdd('A')
    expect(forgets).toEqual([])
    expect(pins).toEqual([['A', 'SkyBars', 'paid.example', true]])
  })

  test('a server taken back may be added again later, one the player deleted himself may not', async () => {
    store.set('m-promo-servers', JSON.stringify([appliedKey('A', 'listed.example'), appliedKey('B', 'listed.example')]))
    gone = [{ profile: 'A', ip: 'listed.example' }]
    setServerAutoAdd(false)
    await settle()
    expect(JSON.parse(store.get('m-promo-servers') || '[]')).toEqual([appliedKey('B', 'listed.example')])
  })

  const written = () => JSON.parse(store.get('m-autoadd-written') || '{}')

  test('an entry the launcher wrote goes on record and stays there when the game drops the tag', async () => {
    await pinAutoAdd('A')
    expect(written()).toEqual({ A: [{ name: 'SkyBars', ip: 'paid.example' }] })
    hadAlready = ['paid.example']
    await pinAutoAdd('A')
    expect(written()).toEqual({ A: [{ name: 'SkyBars', ip: 'paid.example' }] })
  })

  test('a server that was there before the launcher, or was pinned before there was a record, is never on it', async () => {
    store.set('m-autoadd-pinned', JSON.stringify({ B: [{ name: 'SkyBars', ip: 'paid.example' }] }))
    hadAlready = ['paid.example']
    await pinAutoAdd('A')
    await pinAutoAdd('B')
    expect(written()).toEqual({ A: [], B: [] })
  })
})
