import { expect, mock, test } from 'bun:test'

const realApi = await import('../lib/api')
mock.module('../lib/api', () => ({ ...realApi, hasMillidaAccount: () => true }))

const realMilli = await import('../lib/milli')
const extras: { action?: string; requestId?: string }[] = []
let failNext = true
mock.module('../lib/milli', () => ({
  ...realMilli,
  milliSend: async (_text: string, _sid: string | null, _enhanced: boolean, extra: { action?: string }) => {
    extras.push(extra)
    if (failNext) throw new Error('http 400 bad')
    return { sessionId: 'ms_qa', user: { id: 'u', role: 'user', text: 'Accept', createdAt: '', pack: null, suggestions: [] }, reply: { id: 'r', role: 'assistant', text: 'ok', createdAt: '', pack: null, suggestions: [] } }
  },
  milliProgress: () => new Promise(() => {}),
  milliStatus: async () => null,
  milliPc: async () => null,
}))

const { useMilli, sendMilli, retryMilli } = await import('./milli')

test('retry after a failed accept sends the accept code again, so the plan is built whatever the label language', async () => {
  useMilli.setState({ sessionId: 'ms_qa', messages: [], pending: false })
  await sendMilli('Accept', { action: 'accept' })
  expect(useMilli.getState().failedAction).toBe('accept')
  const failed = extras.length
  failNext = false
  retryMilli()
  for (let i = 0; i < 500 && extras.length === failed; i++) await Bun.sleep(2)
  expect(extras.length, 'retry must reach the server').toBe(failed + 1)
  expect(extras.every((x) => x.action === 'accept'), 'every attempt, retries included, must carry the accept code').toBe(true)
  expect(extras[0]?.requestId, 'a turn must carry a request key, or a lost answer is charged again on retry').toBeTruthy()
  expect(new Set(extras.map((x) => x.requestId)).size, 'the retry must repeat the failed turn key so the service replays instead of charging twice').toBe(1)
})

test('a new message gets a new request key, so it is not mistaken for a repeat of the previous one', async () => {
  const before = extras.length
  await sendMilli('Another build')
  for (let i = 0; i < 500 && extras.length === before; i++) await Bun.sleep(2)
  expect(extras[extras.length - 1]?.requestId, 'a fresh message reusing the old key would get the old answer back').not.toBe(extras[0]?.requestId)
})
