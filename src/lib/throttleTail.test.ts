import { expect, test } from 'bun:test'
import { throttleTail } from './throttleTail'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('a burst of calls runs at once and once more at the end', async () => {
  let n = 0
  const t = throttleTail(() => n++, 40)
  for (let i = 0; i < 10; i++) t.call()
  expect(n).toBe(1)
  await sleep(60)
  expect(n).toBe(2)
  await sleep(60)
  expect(n).toBe(2)
})

test('cancel drops the pending tail', async () => {
  let n = 0
  const t = throttleTail(() => n++, 30)
  t.call()
  t.call()
  t.cancel()
  await sleep(50)
  expect(n).toBe(1)
})
