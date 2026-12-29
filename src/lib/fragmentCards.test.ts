import { afterAll, expect, mock, test } from 'bun:test'
import type { Workshop } from './rubies'

const FRAGMENTS_CHANGED = 'm-fragments-changed'
const code = 'test-hat'
const workshop = (have: number): Workshop => ({
  shards: 0,
  cap: 100,
  fragments: [{ item: { code, name: 'Test hat', slot: 'hat', rarity: 'COMMON', preview: null }, have, need: 15 }],
  workshop: { items: [] },
})

let have = 12
const loadWorkshop = mock((): Promise<Workshop> => Promise.resolve(workshop(have)))
mock.module('./rubies', () => ({ FRAGMENTS_CHANGED, loadWorkshop }))

type Subscribe = (listener: () => void) => () => void
let subscribe: Subscribe
mock.module('react', () => ({
  useSyncExternalStore: <T>(subscribeToStore: Subscribe, getSnapshot: () => T): T => {
    subscribe = subscribeToStore
    return getSnapshot()
  },
}))

// scripts/test.mjs запускает каждый файл в отдельном процессе, изолируя моки модулей.
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const fakeWindow = new EventTarget()
Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow })
afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

const { useFragmentCards } = await import('./fragmentCards')
const changed = () => fakeWindow.dispatchEvent(new Event(FRAGMENTS_CHANGED))
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function mount() {
  let cards = useFragmentCards()
  const readSnapshot = () => {
    cards = useFragmentCards()
  }
  const close = subscribe(readSnapshot)
  readSnapshot()
  return { close, fragment: () => cards.get(code) }
}

function pendingWorkshop() {
  let resolve!: (value: Workshop) => void
  const promise = new Promise<Workshop>((done) => { resolve = done })
  return { promise, finish: (count: number) => resolve(workshop(count)) }
}

test('после FRAGMENTS_CHANGED без подписчиков новая подписка получает 14/15 вместо 12/15', async () => {
  const first = mount()
  try {
    await settle()
    expect(first.fragment()).toMatchObject({ have: 12, need: 15 })
  } finally {
    first.close()
  }

  have = 14
  changed()
  await settle()
  const reopened = mount()
  try {
    await settle()
    expect(reopened.fragment()).toMatchObject({ have: 14, need: 15 })
  } finally {
    reopened.close()
    have = 12
  }
})

test('поздний ответ старого запроса не затирает прогресс из нового ответа', async () => {
  const view = mount()
  try {
    await settle()
    const older = pendingWorkshop()
    const newer = pendingWorkshop()
    loadWorkshop.mockImplementationOnce(() => older.promise).mockImplementationOnce(() => newer.promise)

    changed()
    changed()
    newer.finish(14)
    await settle()
    expect(view.fragment()).toMatchObject({ have: 14, need: 15 })

    older.finish(12)
    await settle()
    expect(useFragmentCards().get(code)).toMatchObject({ have: 14, need: 15 })
    expect(view.fragment()).toMatchObject({ have: 14, need: 15 })
  } finally {
    view.close()
  }
})
