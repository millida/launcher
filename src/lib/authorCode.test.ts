import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'

let answer: (path: string, init?: { method?: string; body?: string }) => unknown = () => null
const calls: Array<{ path: string; body: unknown }> = []
mock.module('./api', () => ({
  api: async (path: string, init?: { method?: string; body?: string }) => {
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined })
    return answer(path, init)
  },
}))

const { authorCodeOf, bindAtCheckout, checkTypedCode, chooseUnsigned, cleanTypedCode, dropUnsigned, PROMO_CODE_MAX, readCheckoutAnswer, readWaiting, syncAuthor, useAuthor } = await import('./authorCode')
const { isExact, readSuggested } = await import('./authorSuggest')
const { beforePayment, onBeforePayment } = await import('./payGate')

const LUMEN = { code: 'LUMEN', name: 'Lumen', avatarUrl: null, since: '2026-12-01T00:00:00.000Z' }
type Outcome = Awaited<ReturnType<typeof bindAtCheckout>>['outcome']
const author = (outcome: Outcome) => async () => ({ outcome, current: outcome === 'bound' || outcome === 'kept' ? LUMEN : null })
const never = () => Promise.reject(new Error('must not be asked'))

afterEach(() => {
  calls.length = 0
  useAuthor.setState({ account: undefined, cur: undefined })
})

describe('a typed code', () => {
  const cases: Array<{ raw: string; code: string | null; why: string }> = [
    { raw: '  LuMeN \n', code: 'lumen', why: 'spaces around and any case are the same code' },
    { raw: 'L U M E N', code: 'lumen', why: 'a banner spells the code with gaps' },
    { raw: '@lumen', code: 'lumen', why: 'authors write their handle' },
    { raw: 'abcdefghij_12345', code: 'abcdefghij_12345', why: 'the longest code is 16 characters' },
    { raw: 'abcdefghij_123456', code: null, why: 'a longer text is not a cut code of somebody else' },
    { raw: 'ab', code: null, why: 'two characters are never a code' },
    { raw: 'код', code: null, why: 'codes are latin' },
  ]
  for (const c of cases) test(c.why, () => expect(authorCodeOf(c.raw), c.why).toBe(c.code))
  test('a promo code is longer and keeps its dashes', () => expect(cleanTypedCode(' WELCOME-TO-MILLIDA ', PROMO_CODE_MAX)).toBe('WELCOME-TO-MILLIDA'))
})

describe('checkTypedCode', () => {
  const cases: Array<{ why: string; typed?: string; promo?: () => Promise<{ text: string; missing: boolean } | null>; author: () => Promise<{ outcome: Outcome; current: typeof LUMEN | null }>; want: object }> = [
    { why: 'an author code is counted', author: author('bound'), want: { kind: 'author' } },
    { why: 'a counted promo does not look for an author', promo: async () => null, author: never, want: { kind: 'promo' } },
    { why: 'a code unknown to promos may be an author code', promo: async () => ({ text: 'x', missing: true }), author: author('bound'), want: { kind: 'author' } },
    { why: 'a promo that exists but does not fit says why', promo: async () => ({ text: 'Срок промокода истёк', missing: false }), author: author('unknown'), want: { kind: 'refused', text: 'Срок промокода истёк' } },
    { why: 'neither a promo nor an author', promo: async () => ({ text: 'x', missing: true }), author: author('unknown'), want: { kind: 'refused', text: 'Код не найден' } },
    { why: 'another author stays and is named', author: author('kept'), want: { kind: 'refused', text: 'Уже привязан автор Lumen', folds: true } },
    { why: 'own code', author: author('own'), want: { kind: 'refused', text: 'Свой код не считается' } },
    { why: 'a switched-off code', author: author('off'), want: { kind: 'refused', text: 'Код больше не работает' } },
    { why: 'a shared device is not named', author: author('same_device'), want: { kind: 'refused', text: 'Код не подошёл' } },
    { why: 'a code that cannot exist is refused without a request', typed: 'код', author: never, want: { kind: 'refused', text: 'Код не найден' } },
    { why: 'an old service without the address does not claim that the code is missing', author: () => Promise.reject(new Error('http 404: Cannot POST /v2/launcher/creator-code/checkout')), want: { kind: 'failed', text: 'Код не проверился, оплатить можно без него' } },
    { why: 'too many tries', author: () => Promise.reject(new Error('http 429')), want: { kind: 'failed', text: 'Слишком много попыток подряд — подожди немного и повтори' } },
  ]
  for (const c of cases) test(c.why, async () => expect(await checkTypedCode(c.typed ?? 'LUMEN', { promo: c.promo, author: c.author }), c.why).toEqual(c.want as never))
})

describe('the author of the account', () => {
  test('an unknown outcome of a newer service is not taken for a success', () => {
    expect(readCheckoutAnswer({ outcome: 'surprise', current: LUMEN })).toBeNull()
    expect(readCheckoutAnswer({ outcome: 'bound', current: null })).toBeNull()
    expect(readCheckoutAnswer('<html>')).toBeNull()
  })

  test('binding goes to the checkout address and shows the author at once', async () => {
    answer = () => ({ outcome: 'bound', current: LUMEN })
    useAuthor.setState({ account: 'a', cur: null })
    await bindAtCheckout('lumen')
    expect(calls).toEqual([{ path: '/launcher/creator-code/checkout', body: { code: 'lumen' } }])
    expect(useAuthor.getState().cur?.name).toBe('Lumen')
  })

  test('another account does not see the author of the previous one', async () => {
    answer = () => new Promise(() => {})
    useAuthor.setState({ account: 'a', cur: LUMEN })
    void syncAuthor('b')
    expect(useAuthor.getState()).toMatchObject({ account: 'b', cur: undefined })
  })

  test('an answer for the previous account is dropped', async () => {
    let give: (v: unknown) => void = () => {}
    answer = () => new Promise((resolve) => (give = resolve))
    const late = syncAuthor('a')
    useAuthor.setState({ account: 'b', cur: null })
    give(LUMEN)
    await late
    expect(useAuthor.getState().cur).toBeNull()
  })

  test('the service without creator codes leaves an empty field, not an endless skeleton', async () => {
    answer = () => Promise.reject(new Error('http 404'))
    await syncAuthor('a')
    expect(useAuthor.getState().cur).toBeNull()
  })
})

describe('payment gate', () => {
  test('waits for the author, swallows a failure and does not wait for a hanging check', async () => {
    const order: string[] = []
    const offs = [
      onBeforePayment(async () => void order.push('bound')),
      onBeforePayment(() => {
        throw new Error('sync')
      }),
      onBeforePayment(() => new Promise(() => {})),
    ]
    const started = Date.now()
    await beforePayment(30)
    order.push('payment')
    offs.forEach((off) => off())
    expect(order).toEqual(['bound', 'payment'])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('an author chosen before signing in', () => {
  const kept = new Map<string, string>()
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
  const WAITING = 'm-author-waiting'
  const was = globalThis.localStorage
  beforeEach(() => {
    kept.clear()
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  })
  afterEach(() => Object.defineProperty(globalThis, 'localStorage', { value: was, configurable: true }))

  test('waits on this computer and is shown, no account is asked for', async () => {
    const { outcome } = await chooseUnsigned('lumen', LUMEN)
    expect(outcome).toBe('bound')
    expect(calls).toEqual([])
    await syncAuthor(null)
    expect(useAuthor.getState().cur?.name).toBe('Lumen')
  })

  test('a code typed whole is checked first; an unknown one is not kept', async () => {
    answer = () => Promise.reject(new Error('Код не найден'))
    await expect(chooseUnsigned('nobody')).rejects.toThrow()
    answer = () => Promise.reject(new Error('http 404'))
    expect((await chooseUnsigned('nobody')).outcome).toBe('unknown')
    expect(kept.has(WAITING)).toBe(false)
  })

  test('goes to the account once it is there, and only once', async () => {
    await chooseUnsigned('lumen', LUMEN)
    answer = (path) => (path.endsWith('/checkout') ? { outcome: 'bound', current: LUMEN } : LUMEN)
    await syncAuthor('acc')
    expect(calls.map((c) => c.path)).toEqual(['/launcher/creator-code/checkout', '/launcher/creator-code'])
    expect(calls[0]!.body).toEqual({ code: 'LUMEN' })
    calls.length = 0
    await syncAuthor('acc')
    expect(calls.map((c) => c.path)).toEqual(['/launcher/creator-code'])
  })

  test('is not lost when the service does not answer', async () => {
    await chooseUnsigned('lumen', LUMEN)
    answer = () => Promise.reject(new Error('offline'))
    await syncAuthor('acc')
    expect(kept.has(WAITING)).toBe(true)
  })

  test('can be taken back', async () => {
    await chooseUnsigned('lumen', LUMEN)
    dropUnsigned()
    await syncAuthor(null)
    expect(useAuthor.getState().cur).toBeNull()
  })

  test('a broken note is no author', () => {
    for (const raw of [null, '', '{', '[]', '{"code":"к"}', '{"code":5}']) expect(readWaiting(raw)).toBeNull()
  })
})

describe('suggested authors', () => {
  test('at most five, a missing name is the code', () => {
    expect(readSuggested({ authors: [{ code: 'lumen' }, { name: 'no code' }, null] })).toEqual([{ code: 'lumen', name: 'lumen', avatarUrl: null }])
    expect(readSuggested({ authors: Array.from({ length: 9 }, (_, i) => ({ code: 'a' + i })) })).toHaveLength(5)
    for (const raw of [null, {}, [], 'x']) expect(readSuggested(raw)).toEqual([])
  })
  test('exact means the code, not its lookalike', () => {
    const a = { code: 'MaxS', name: 'Max', avatarUrl: null }
    expect([isExact(a, 'maxs'), isExact(a, 'maxss'), isExact(a, 'max'), isExact(undefined, 'maxs')]).toEqual([true, false, false, false])
  })
})
