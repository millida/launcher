import { beforeEach, describe, expect, mock, test } from 'bun:test'

const calls: string[] = []
let refuse = false
const toasts: { msg: string; kind?: string; action?: { run: () => void } }[] = []
type Req = { id: string; userId: string; nickname: string }
let list: Req[] = []

mock.module('../../lib/api', () => ({
  api: async (path: string, o: { body: string }) => {
    calls.push(path + ' ' + JSON.parse(o.body).id)
    if (refuse) throw new Error('http 500')
    return { ok: true }
  },
}))
mock.module('../../lib/apiError', () => ({ apiErrorText: (_e: unknown, fallback: string) => fallback }))
mock.module('../../lib/telemetry', () => ({ trackFailure: () => {} }))
mock.module('../../i18n', () => ({ t: (s: string) => s }))
mock.module('../../state/friends', () => ({
  loadFriends: async () => {},
  hideRequest: (r: Req) => {
    const was = list
    list = list.filter((x) => x.id !== r.id)
    return () => void (list = was)
  },
}))
mock.module('../../state/ui', () => ({ showToast: (msg: string, kind?: string, _s?: unknown, action?: { run: () => void }) => void toasts.push({ msg, kind, action }) }))

const timers = new Map<number, () => void>()
let n = 0
let leave = () => {}
Object.assign(globalThis, {
  window: {
    setTimeout: (fn: () => void) => (timers.set(++n, fn), n),
    clearTimeout: (id: number) => void timers.delete(id),
    addEventListener: (_: string, fn: () => void) => void (leave = fn),
  },
})
const { cancelRequest, declineRequest } = await import('./requestOps')
const r: Req = { id: 'rq-1', userId: 'u', nickname: 'Artyom' }
const settle = () => new Promise((ok) => setTimeout(ok, 0))
const passFiveSeconds = () => [...timers.values()].forEach((fn) => fn())

beforeEach(() => {
  calls.length = 0
  toasts.length = 0
  timers.clear()
  refuse = false
  list = [r]
})

describe('the cross on a friend request', () => {
  test('the request leaves at once, the service hears of it after the undo has gone', async () => {
    declineRequest(r)
    expect(list).toEqual([])
    expect(calls).toEqual([])
    expect(toasts[0]!.msg).toBe('Отклонено')
    passFiveSeconds()
    await settle()
    expect(calls).toEqual(['/friends/decline rq-1'])
  })
  test('undo puts the request back and nothing is sent', async () => {
    declineRequest(r)
    toasts[0]!.action!.run()
    passFiveSeconds()
    await settle()
    expect(list).toEqual([r])
    expect(calls).toEqual([])
  })
  test('a refusal of the service brings the request back with a reason instead of silence', async () => {
    refuse = true
    cancelRequest(r)
    expect(list).toEqual([])
    await settle()
    expect(list).toEqual([r])
    expect(toasts[toasts.length - 1]!.kind).toBe('error')
  })
  test('closing the window earlier than five seconds still sends the refusal, once', async () => {
    declineRequest(r)
    leave()
    passFiveSeconds()
    await settle()
    expect(calls).toEqual(['/friends/decline rq-1'])
  })
})
