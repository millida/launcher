import { beforeEach, describe, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage
let answer: () => Promise<unknown> = async () => ({})
const toasts: { label: string; run: () => void }[] = []
const come = mock((_: { requestId: string | null }) => {})
let link: unknown = null
mock.module('../../lib/rubies', () => ({ loadBoughtCase: () => answer() }))
mock.module('../../state/accounts', () => ({ MILLIDA_USER_KEY: 'uid' }))
mock.module('../../state/gameChest', () => ({ useGameChest: { getState: () => ({ link, come }) } }))
mock.module('../../state/ui', () => ({ showToast: (_m: string, _k: string, _s: unknown, a: { label: string; run: () => void }) => toasts.push(a) }))
mock.module('../../i18n', () => ({ t: (s: string) => s }))
const { UNSEEN_KEY, forgetOpening, noteOpening, offerUnseen, readUnseen } = await import('./unseenOpen')

beforeEach(() => {
  store.clear()
  store.set('uid', 'me')
  toasts.length = 0
  come.mockClear()
  link = null
  answer = async () => ({})
})

describe('сундук оплачен, приз не показан', () => {
  test('после возврата предлагает открыть, нажали — показывает и забывает', async () => {
    noteOpening('wings', 'req-00000001')
    await offerUnseen()
    expect(toasts).toHaveLength(1)
    expect(store.has(UNSEEN_KEY)).toBe(true)
    toasts[0]!.run()
    expect(come.mock.calls[0]![0].requestId).toBe('req-00000001')
    expect(store.has(UNSEEN_KEY)).toBe(false)
  })
  test('приз показан — предлагать нечего; следующее открытие прежнее не стирает', async () => {
    noteOpening('wings', 'one')
    forgetOpening('one')
    await offerUnseen()
    expect(toasts).toHaveLength(0)
    noteOpening('wings', 'two')
    forgetOpening('one')
    expect(readUnseen()?.requestId).toBe('two')
  })
  test('службе такой номер неизвестен — забываем, сеть молчит — спросим ещё', async () => {
    noteOpening('wings', 'one')
    answer = () => Promise.reject(new Error('Failed to fetch'))
    await offerUnseen()
    expect(readUnseen()?.requestId).toBe('one')
    // Так служба отвечает на чужой, пустой и пока на любой бесплатный: человек об этом ничего не видит.
    answer = () => Promise.reject(new Error('http 404: Такого сундука нет'))
    await offerUnseen()
    expect(readUnseen()).toBeNull()
    expect(toasts).toHaveLength(0)
  })
  test('другой аккаунт, сутки спустя и сундук уже на экране — молчит', async () => {
    noteOpening('wings', 'one')
    store.set('uid', 'other')
    await offerUnseen()
    store.set('uid', 'me')
    link = {}
    await offerUnseen()
    link = null
    store.set(UNSEEN_KEY, JSON.stringify({ caseId: 'wings', requestId: 'one', user: 'me', at: Date.now() - 25 * 3_600_000 }))
    await offerUnseen()
    expect(toasts).toHaveLength(0)
    expect(store.has(UNSEEN_KEY)).toBe(false)
  })
})
