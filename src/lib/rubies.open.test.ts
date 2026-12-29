import { describe, expect, mock, test } from 'bun:test'

const sent: Array<{ path: string; body: Record<string, unknown> }> = []
mock.module('./api', () => ({
  invalidateSharedGet: () => {},
  api: async (path: string, opts?: { body?: string }) => {
    sent.push({ path, body: JSON.parse(opts?.body ?? '{}') })
    return {}
  },
}))

const { openCase } = await import('./rubies')

describe('openCase sends the price the player saw', () => {
  test('expectedPrice goes to the service, so a price that moved is refused instead of charged', async () => {
    sent.length = 0
    await openCase('wings', 'req-00000001', { expectedPrice: 1600 })
    await openCase('wings', 'req-00000002', { count: 10, expectedPrice: 14400 })
    await openCase('starter', 'req-00000003', { free: true, expectedPrice: 0 })
    expect(sent.map((s) => s.path)).toEqual(['/rubies/cases/open', '/rubies/cases/open', '/rubies/cases/open'])
    expect(sent[0]!.body).toEqual({ caseId: 'wings', requestId: 'req-00000001', expectedPrice: 1600 })
    expect(sent[1]!.body).toEqual({ caseId: 'wings', requestId: 'req-00000002', count: 10, expectedPrice: 14400 })
    expect(sent[2]!.body, 'a free case is expected to cost nothing').toEqual({ caseId: 'starter', requestId: 'req-00000003', free: true, expectedPrice: 0 })
  })

  test('without a price the request is as it was', async () => {
    sent.length = 0
    await openCase('wings', 'req-00000004')
    expect(sent[0]!.body).toEqual({ caseId: 'wings', requestId: 'req-00000004' })
  })
})
