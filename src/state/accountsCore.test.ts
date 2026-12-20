import { beforeEach, describe, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  configurable: true,
})

// The core's file, as the webview sees it: whatever accountsLoad answers and whatever accountsSync was last given.
let coreBook: { accounts: Array<Record<string, unknown>>; active: string } | null = null
const synced: Array<{ accounts: Array<Record<string, unknown>>; active: string }> = []
let syncFails = false

mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../lib/secure', () => ({ hasAccountSession: () => false, refreshSessionState: async () => {} }))
mock.module('../lib/prefs', () => ({ writePref() {}, readPref: () => '' }))
mock.module('../ipc/commands', () => ({
  msSessionForget: async () => {},
  accountsLoad: async () => coreBook,
  accountsSync: async (accounts: Array<Record<string, unknown>>, active: string) => {
    if (syncFails) throw new Error('disk full')
    synced.push({ accounts, active })
  },
}))

const { needsMillidaExit, adoptCoreBook, coreRows, hydrateAccountsFromCore, useAccounts } = await import('./accounts')

const row = (id: string, nick: string, kind = 'offline') => ({ id, nick, kind })
const FACE = 'data:image/png;base64,AAAA'

const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  store.clear()
  synced.length = 0
  coreBook = null
  syncFails = false
  useAccounts.setState({ list: [], active: '' })
})

test('a live Millida login without a removable row still has an exit', () => {
  const games = [row('a1', 'Steve'), row('a2', 'Alex', 'microsoft')]
  expect(needsMillidaExit(games, true)).toBe(true)
  expect(needsMillidaExit([], true)).toBe(true)
  expect(needsMillidaExit(games, false)).toBe(false)
  for (const kind of ['millida', 'tg']) {
    expect(needsMillidaExit([...games, row('a3', 'Steve', kind)], true)).toBe(false)
  }
})

describe('adoptCoreBook', () => {
  test('a core without a list takes the window copy over', () => {
    const local = { list: [row('a1', 'Steve')], active: 'a1' }
    const got = adoptCoreBook(null, local)
    expect(got.push, 'the first start after the update hands the old localStorage list to the core').toBe(true)
    expect(got.list).toEqual(local.list)
  })

  test('nothing is pushed when there is nothing to lose', () => {
    expect(adoptCoreBook(null, { list: [], active: '' }).push).toBe(false)
  })

  test('an empty core list does not wipe a window that has accounts', () => {
    const got = adoptCoreBook({ accounts: [], active: '' }, { list: [row('a1', 'Steve')], active: 'a1' })
    expect(got.push, 'a hand-over that never landed must not cost the player their accounts').toBe(true)
    expect(got.list.length).toBe(1)
  })

  test('the core list wins: an account the game removed does not come back', () => {
    const got = adoptCoreBook({ accounts: [row('a2', 'Alex')], active: 'a2' }, { list: [row('a1', 'Steve'), row('a2', 'Alex')], active: 'a1' })
    expect(got.list.map((a) => a.id)).toEqual(['a2'])
    expect(got.active).toBe('a2')
    expect(got.push).toBe(false)
  })

  test('an active id that points nowhere falls back to the first row', () => {
    const got = adoptCoreBook({ accounts: [row('a1', 'Steve'), row('a2', 'Alex')], active: 'gone' }, { list: [], active: '' })
    expect(got.active).toBe('a1')
  })

  test('the face drawn here is kept for the same player and dropped for another one', () => {
    const local = { list: [{ ...row('a1', 'Steve'), avatar: FACE, avatarFrom: 'cpu:x' }], active: 'a1' }
    expect(adoptCoreBook({ accounts: [row('a1', 'Steve')], active: 'a1' }, local).list[0].avatar).toBe(FACE)
    expect(adoptCoreBook({ accounts: [row('a1', 'Notch')], active: 'a1' }, local).list[0].avatar, "another player's face must not follow the row").toBeUndefined()
  })

  test('broken rows from the core are skipped', () => {
    const got = adoptCoreBook({ accounts: [row('a1', 'Steve'), { id: '', nick: 'x', kind: 'offline' }, { id: 'a3', kind: 'offline' } as never], active: 'a1' }, { list: [], active: '' })
    expect(got.list.map((a) => a.id)).toEqual(['a1'])
  })
})

describe('what goes to the core', () => {
  test('rows travel without the face and without a token', () => {
    const rows = coreRows([{ ...row('a1', 'Steve', 'microsoft'), avatar: FACE, avatarFrom: 'cpu:x', exp: 5 }])
    const text = JSON.stringify(rows)
    expect(text).not.toContain('data:image')
    expect(rows[0]).toEqual({ id: 'a1', nick: 'Steve', kind: 'microsoft', exp: 5 })
  })

  test('every change of the list reaches the core in order', async () => {
    const st = useAccounts.getState()
    const a = st.add({ nick: 'Steve', kind: 'offline' })
    const b = st.add({ nick: 'Alex', kind: 'offline' })
    st.setActive(a.id)
    st.remove(b.id)
    await settle()
    await settle()
    expect(synced.length).toBe(4)
    expect(synced[0].accounts.length).toBe(1)
    expect(synced[1].accounts.length).toBe(2)
    expect(synced[1].active, 'adding switches to the new account').toBe(b.id)
    expect(synced[2].active).toBe(a.id)
    expect(synced[3].accounts.map((r) => r.id)).toEqual([a.id])
  })

  test('a failed hand-over does not stop the next one', async () => {
    const st = useAccounts.getState()
    syncFails = true
    st.add({ nick: 'Steve', kind: 'offline' })
    await settle()
    syncFails = false
    st.add({ nick: 'Alex', kind: 'offline' })
    await settle()
    await settle()
    expect(synced.length).toBe(1)
    expect(synced[0].accounts.length, 'the later write carries the whole list, so nothing is lost').toBe(2)
  })
})

describe('migration from localStorage', () => {
  test('the old list moves to the core once and nothing is lost', async () => {
    const old = [{ id: 'm1', nick: 'qwse', kind: 'microsoft', uuid: 'u1', exp: 9, token: 'LEGACY' }, row('o1', 'Alex')]
    store.set('m-accounts', JSON.stringify(old))
    store.set('m-active', 'o1')
    const { loadState } = await import('./accounts')
    const state = loadState()
    useAccounts.setState({ list: state.list, active: state.active })
    coreBook = null
    const changed = await hydrateAccountsFromCore()
    await settle()
    expect(changed, 'the window keeps what it had').toBe(false)
    expect(synced.length).toBe(1)
    expect(synced[0].accounts.map((r) => r.id)).toEqual(['m1', 'o1'])
    expect(synced[0].active).toBe('o1')
    expect(JSON.stringify(synced[0])).not.toContain('LEGACY')
    expect(useAccounts.getState().list.length).toBe(2)
  })

  test('with a list in the core the window follows it and writes nothing back', async () => {
    store.set('m-accounts', JSON.stringify([row('a1', 'Steve'), row('a2', 'Alex')]))
    useAccounts.setState({ list: [row('a1', 'Steve'), row('a2', 'Alex')] as never, active: 'a1' })
    coreBook = { accounts: [row('a2', 'Alex')], active: 'a2' }
    const changed = await hydrateAccountsFromCore()
    await settle()
    expect(changed).toBe(true)
    expect(useAccounts.getState().list.map((a) => a.id)).toEqual(['a2'])
    expect(useAccounts.getState().active).toBe('a2')
    expect(JSON.parse(store.get('m-accounts') || '[]').map((a: { id: string }) => a.id), 'the synchronous readers see it too').toEqual(['a2'])
    expect(store.get('m-active')).toBe('a2')
    expect(synced.length, 'the core already has this list').toBe(0)
  })

  test('a change the game made arrives as an event payload', async () => {
    useAccounts.setState({ list: [row('a1', 'Steve')] as never, active: 'a1' })
    const changed = await hydrateAccountsFromCore({ accounts: [row('a1', 'Steve'), row('a9', 'FromGame')] as never, active: 'a9' })
    expect(changed).toBe(true)
    expect(useAccounts.getState().active).toBe('a9')
    expect(useAccounts.getState().list.length).toBe(2)
  })

  test('an unreadable core leaves the window as it is', async () => {
    useAccounts.setState({ list: [row('a1', 'Steve')] as never, active: 'a1' })
    coreBook = { accounts: [row('zz', 'Other')], active: 'zz' }
    mock.module('../ipc/commands', () => ({ msSessionForget: async () => {}, accountsSync: async () => {}, accountsLoad: async () => { throw new Error('boom') } }))
    const { hydrateAccountsFromCore: again } = await import('./accounts')
    expect(await again()).toBe(false)
    expect(useAccounts.getState().list.map((a) => a.id)).toEqual(['a1'])
  })
})
