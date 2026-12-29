import { beforeEach, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage
globalThis.window = globalThis as never

const calls: { path: string; method: string; body: unknown }[] = []
let answer: (path: string) => unknown = () => ({ items: [] })
const realApi = await import('../lib/api')
mock.module('../lib/api', () => ({
  ...realApi,
  api: async (path: string, opts?: { method?: string; body?: string }) => {
    calls.push({ path, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null })
    return answer(path)
  },
  hasMillidaAccount: () => true,
}))
mock.module('../lib/idbCache', () => ({ idbGet: async () => null, idbSet: async () => {} }))
mock.module('./accounts', () => ({ getMillidaAccount: () => ({ id: 'me' }) }))
mock.module('./ui', () => ({ showToast: () => {} }))

const { fetchChats, useMessenger } = await import('./chatSync')
const { keepDraft, takeFromService, togglePin, useChatLocal } = await import('./chatLocal')
const { loadLines, useChatLines } = await import('./chatLines')

const item = (id: string, over = {}) => ({ id, room: false, last: null, pinned: 0, draft: '', ...over })
const last = (text: string, over = {}) => ({ id: 'm', text, kind: null, me: false, ts: 100, read: false, from: '', ...over })
const sent = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body)
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  calls.length = 0
  store.clear()
  store.set('m-chat-synced', 'me')
  useMessenger.setState({ on: true })
  useChatLocal.setState({ pins: [], drafts: {} })
})

test('первый ответ службы забирает закреплённое и недописанное с этого компьютера', async () => {
  store.delete('m-chat-synced')
  useChatLocal.setState({ pins: ['u:a', 'u:gone'], drafts: { 'u:b': 'начал тут' } })
  takeFromService([item('a'), item('b'), item('c', { pinned: 5 })])
  expect(useChatLocal.getState()).toMatchObject({ pins: ['u:c', 'u:a'], drafts: { 'u:b': 'начал тут' } })
  await flush()
  expect(sent()).toEqual([{ id: 'a', room: false, pinned: true }])
  expect(store.get('m-chat-synced')).toBe('me')
})

test('дальше служба главнее: снятое на другом устройстве снимается и здесь', () => {
  useChatLocal.setState({ pins: ['u:p'], drafts: { 'u:p': 'старое' } })
  takeFromService([item('p'), item('q', { pinned: 2, draft: 'с телефона' })])
  expect(useChatLocal.getState()).toMatchObject({ pins: ['u:q'], drafts: { 'u:q': 'с телефона' } })
})

test('чат, в котором печатают, ответ службы не перетирает', () => {
  keepDraft('u:a', 'печатаю сейч')
  takeFromService([item('a', { draft: 'вчерашнее' })])
  expect(useChatLocal.getState().drafts['u:a']).toBe('печатаю сейч')
})

test('шестой закреплённый вытесняет первый и в службе тоже', async () => {
  useChatLocal.setState({ pins: ['u:1', 'u:2', 'u:3', 'u:4', 'u:5'], drafts: {} })
  togglePin('r:6')
  await flush()
  expect(useChatLocal.getState().pins).toEqual(['u:2', 'u:3', 'u:4', 'u:5', 'r:6'])
  expect(sent()).toEqual([
    { id: '1', room: false, pinned: false },
    { id: '6', room: true, pinned: true },
  ])
})

test('строки приходят одним запросом и не спрашиваются снова, пока нет новых сообщений', async () => {
  answer = () => ({ items: [item('a', { last: last('привет') }), item('b', { last: last('Видеосообщение', { kind: 'video' }) }), item('gone')] })
  const friends = [
    { userId: 'a', lastMessageAt: 100 },
    { userId: 'b', lastMessageAt: 100 },
    { userId: 'gone', lastMessageAt: 90 },
  ]
  await loadLines(friends, [])
  await loadLines([...friends], [])
  expect(calls.map((c) => c.path)).toEqual(['/friends/chats'])
  expect(useChatLines.getState().by['u:a']).toMatchObject({ at: 100, text: 'привет' })
  expect(useChatLines.getState().by['u:gone']).toBeUndefined()
  await loadLines([{ userId: 'a', lastMessageAt: 200 }], [])
  expect(calls).toHaveLength(2)
})

test('службы нет — кнопки скрыты, строки дочитываются по чату, следующий вопрос не сразу', async () => {
  answer = (path) => {
    if (path === '/friends/chats') throw new Error('http 404')
    return { messages: [{ id: 'm', text: 'по-старому', ts: 300 }] }
  }
  await loadLines([{ userId: 'a', lastMessageAt: 300 }], [])
  expect(useMessenger.getState().on).toBe(false)
  expect(useChatLines.getState().by['u:a']?.text).toBe('по-старому')
  expect(await fetchChats()).toBeNull()
  expect(calls.filter((c) => c.path === '/friends/chats')).toHaveLength(1)
})
