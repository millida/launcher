import { beforeEach, describe, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  configurable: true,
})
const events: string[] = []
Object.defineProperty(globalThis, 'window', { value: { dispatchEvent: (e: Event) => events.push(e.type) }, configurable: true })

const HALO = { code: 'ANGEL_HALO', name: 'Ангельский нимб', slot: 'HAT', rarity: 'UNCOMMON', preview: null }
type Answer = { ok: unknown } | { err: string }
const calls: string[] = []
let load: Answer = { ok: { item: HALO, claimed: false } }
let claim: Answer = { ok: { item: HALO, claimed: true, granted: true, equipped: true } }
let hold: Promise<void> | null = null
let signedIn = true
const accountSubs: (() => void)[] = []
const pokes: (() => void)[] = []
const failures: string[] = []

const reply = async (name: string, a: Answer) => {
  calls.push(name)
  if (hold) await hold
  if ('err' in a) throw new Error(a.err)
  return a.ok
}
mock.module('../lib/api', () => ({ hasMillidaAccount: () => signedIn }))
mock.module('../lib/rubies', () => ({ loadWelcome: () => reply('load', load), claimWelcome: () => reply('claim', claim) }))
mock.module('../lib/realtime', () => ({ onRealtime: (_t: string, fn: () => void) => void pokes.push(fn), onRealtimeCatchUp: () => {} }))
mock.module('../lib/telemetry', () => ({ trackFailure: (_w: string, _e: unknown, x: { step: string }) => void failures.push(x.step) }))
mock.module('./accounts', () => ({ MILLIDA_USER_KEY: 'uid', getMillidaAccount: () => null, lookOwner: () => 'me', useAccounts: { subscribe: (fn: () => void) => void accountSubs.push(fn) } }))
mock.module('./auth', () => ({ useAuth: { subscribe: () => {} }, useHasMillida: () => signedIn }))
mock.module('./onboarding', () => ({ millidaEver: () => false }))
mock.module('../lib/lookHint', () => ({ forgetWorn: () => {} }))
mock.module('../lib/gameProfile', () => ({ bumpLook: () => void events.push('look') }))

const { giftPhase, statusOf, useWelcomeGift, watchWelcomeGift } = await import('./welcomeGift')
const gift = () => useWelcomeGift.getState()
const settle = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  store.clear()
  store.set('uid', 'u1')
  calls.length = events.length = failures.length = 0
  load = { ok: { item: HALO, claimed: false } }
  claim = { ok: { item: HALO, claimed: true, granted: true, equipped: true } }
  hold = null
  signedIn = true
  useWelcomeGift.setState({ owner: 'u1', status: 'asking', busy: false })
})

describe('what the player sees', () => {
  test('a signed-in newcomer is offered the gift only after the service said it is waiting', () => {
    expect(giftPhase({ signedIn: true, everHad: true, status: 'asking' })).toBe('wait')
    expect(giftPhase({ signedIn: true, everHad: true, status: 'ready' })).toBe('claim')
  })
  test('a claimed gift or a silent service leaves nothing on the screen', () => {
    expect(giftPhase({ signedIn: true, everHad: true, status: 'gone' })).toBe('none')
    expect(giftPhase({ signedIn: true, everHad: true, status: 'failed' })).toBe('none')
  })
  test('without a Millida account the gift leads to sign-in, but not for someone who only signed out', () => {
    expect(giftPhase({ signedIn: false, everHad: false, status: 'asking' })).toBe('login')
    expect(giftPhase({ signedIn: false, everHad: true, status: 'asking' })).toBe('none')
  })
  test('an item switched off in the catalogue is no gift', () => {
    expect(statusOf({ item: null, claimed: false })).toBe('gone')
    expect(statusOf(null)).toBe('gone')
    expect(statusOf({ item: HALO, claimed: false } as never)).toBe('ready')
  })
})

describe('claim', () => {
  test('one press grants the item, the second press of a double click does nothing', async () => {
    await gift().load()
    const [first, second] = await Promise.all([gift().claim(), gift().claim()])
    expect(first).toEqual({ kind: 'granted', item: HALO, equipped: true } as never)
    expect(second).toBeNull()
    expect(calls.filter((c) => c === 'claim')).toHaveLength(1)
    expect(gift().status).toBe('gone')
    await settle()
    expect(events, 'the figure and «Мои вещи» must reread what is worn').toEqual(['look', 'm-worn-changed'])
  })
  test('claimed on another computer: no reward, the plate leaves', async () => {
    await gift().load()
    claim = { ok: { item: HALO, claimed: true, granted: false, equipped: false } }
    expect(await gift().claim()).toEqual({ kind: 'owned' })
    expect(gift().status).toBe('gone')
  })
  test('a failure keeps the gift on the screen and lets the player press again', async () => {
    await gift().load()
    claim = { err: 'http 503' }
    expect((await gift().claim())?.kind).toBe('failed')
    expect(gift()).toMatchObject({ status: 'ready', busy: false })
    expect(failures).toEqual(['claim'])
    claim = { ok: { item: HALO, claimed: true, granted: true, equipped: true } }
    expect((await gift().claim())?.kind).toBe('granted')
  })
  test('the answer was lost but the item was granted: the player gets the reward, not an error', async () => {
    await gift().load()
    claim = { err: 'timeout' }
    load = { ok: { item: HALO, claimed: true } }
    expect(await gift().claim()).toEqual({ kind: 'granted', item: HALO, equipped: false } as never)
    expect(gift().status).toBe('gone')
  })
  test('the account changed while the answer was on its way: it is not applied to the new player', async () => {
    await gift().load()
    let go = () => {}
    hold = new Promise((r) => (go = r))
    const pending = gift().claim()
    useWelcomeGift.setState({ owner: 'u2', status: 'asking', busy: false })
    go()
    expect(await pending).toBeNull()
    expect(gift()).toMatchObject({ owner: 'u2', status: 'asking' })
    expect(store.get('m-welcome-gift:u2')).toBeUndefined()
  })
})

describe('truth lives on the service', () => {
  test('a claimed gift is remembered per player, so later starts ask nothing', async () => {
    load = { ok: { item: HALO, claimed: true } }
    await gift().load()
    expect(gift().status).toBe('gone')
    expect(store.get('m-welcome-gift:u1')).toBe('1')
    calls.length = 0
    await gift().load()
    expect(calls).toEqual([])
  })
  test('no answer: nothing is shown or remembered, the next ask works', async () => {
    load = { err: 'http 503' }
    await gift().load()
    expect(gift().status).toBe('failed')
    expect(store.size).toBe(1)
    load = { ok: { item: HALO, claimed: false } }
    await gift().load()
    expect(gift().status).toBe('ready')
  })
  test('a gift already on the screen survives a failed refresh', async () => {
    await gift().load()
    load = { err: 'http 503' }
    await gift().load()
    expect(gift().status).toBe('ready')
  })
  test('the service granted it itself: the slide leaves and the look is reread; another account starts over', async () => {
    watchWelcomeGift()
    await settle()
    expect(gift().status).toBe('ready')
    load = { ok: { item: HALO, claimed: true } }
    pokes.forEach((fn) => fn())
    await settle()
    expect(gift().status).toBe('gone')
    expect(events).toContain('m-worn-changed')

    store.set('uid', 'u2')
    load = { ok: { item: HALO, claimed: false } }
    accountSubs.forEach((fn) => fn())
    await settle()
    expect(gift()).toMatchObject({ owner: 'u2', status: 'ready' })

    signedIn = false
    accountSubs.forEach((fn) => fn())
    expect(gift().owner).toBe('')
  })
})
