import { beforeEach, expect, mock, test } from 'bun:test'
import { scrubText } from './telemetryPrivacy'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  configurable: true,
})

let on = true
const events: Array<[string, Record<string, unknown>]> = []
let core = { set: 'aaaa000000000001', items: ['c:238222:5101366', 'm:AANobbMI:xyz123:1'], unknown: 2, shader: '' }

mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({ modsSet: async () => core }))
mock.module('./telemetry', () => ({
  MODS_SET_KEY: 'm-mods-set',
  telemetryEnabled: () => on,
  track: (type: string, data: Record<string, unknown>) => void events.push([type, data]),
}))
const { itemParts, launchedSet, PART_CHARS, reportModsSet } = await import('./modsSet')

beforeEach(() => {
  store.clear()
  events.length = 0
  on = true
  core = { set: 'aaaa000000000001', items: ['c:238222:5101366', 'm:AANobbMI:xyz123:1'], unknown: 2, shader: '' }
})

test('the list goes out once per change, and every launch carries the fingerprint', async () => {
  expect(await reportModsSet('Моя сборка', { mc: '1.21.11', loader: 'fabric' })).toBe(core.set)
  expect(await reportModsSet('Моя сборка', { mc: '1.21.11', loader: 'fabric' })).toBe(core.set)
  expect(events, 'the second launch with the same mods sends nothing').toHaveLength(1)
  expect(events[0]).toEqual(['mods_set', { set: core.set, mc: '1.21.11', loader: 'fabric', items: 'c:238222:5101366 m:AANobbMI:xyz123:1', count: 2, unknown: 2, part: 1, parts: 1 }])
  expect(launchedSet('Моя сборка'), 'the exit and the crash find it by the build').toBe(core.set)
  core = { ...core, set: 'aaaa000000000002' }
  await reportModsSet('Моя сборка', {})
  expect(events).toHaveLength(2)
  expect([...store.values()].join(), 'the name of the build is not kept').not.toContain('Моя')
})

test('with the statistics off nothing is asked, sent or attached', async () => {
  await reportModsSet('b', {})
  on = false
  events.length = 0
  expect(await reportModsSet('b', {})).toBe('')
  expect(launchedSet('b')).toBe('')
  expect(events).toHaveLength(0)
})

test('five hundred mods go in parts and none is lost', async () => {
  const items = Array.from({ length: 500 }, (_, i) => `m:AANob${String(i).padStart(3, '0')}:Vers${String(i).padStart(4, '0')}`)
  const parts = itemParts(items)
  expect(parts.length).toBeGreaterThan(1)
  for (const p of parts) expect(p.length, 'the intake cuts a string at 4000').toBeLessThanOrEqual(PART_CHARS)
  expect(parts.join(' ').split(' ')).toEqual(items)
  expect(parts.map(scrubText), 'the scrubber of paths and tokens leaves the numbers alone').toEqual(parts)
  expect(itemParts([]), 'a build of hand-made mods still reports how many there are').toEqual([''])
})
