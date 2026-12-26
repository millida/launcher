import { expect, test } from 'bun:test'
import { lastWins } from './lastWins'

test('ten quick presses: the first goes, then only the last one', async () => {
  const done: number[] = []
  const more: boolean[] = []
  const put = lastWins<number>(async (n, waiting) => {
    await new Promise((ok) => setTimeout(ok, 5))
    done.push(n)
    more.push(waiting())
  })
  const first = put(1)
  for (let i = 2; i <= 10; i++) expect(await Promise.race([put(i), 'waits'])).toBe(false)
  expect(await first).toBe(true)
  expect([done, more]).toEqual([[1, 10], [true, false]])
  await put(11)
  expect(done).toEqual([1, 10, 11])
})

test('a failed one does not lock the queue', async () => {
  const done: number[] = []
  const put = lastWins<number>(async (n) => {
    if (n === 1) throw new Error('offline')
    done.push(n)
  })
  await put(1).catch(() => {})
  await put(2)
  expect(done).toEqual([2])
})
