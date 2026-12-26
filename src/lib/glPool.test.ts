import { expect, test } from 'bun:test'
import { _scrollForTest, releaseSnapshotGl, snapshotGlOwner, withSnapshotGl, type GlHolder } from './glPool'

const log: string[] = []
const holder = (name: string): GlHolder => ({ release: () => void log.push('-' + name) })
const shot = (name: string) => async () => {
  log.push(name)
  await new Promise((ok) => setTimeout(ok, 1))
  return name
}

test('снимки одного хозяина идут подряд: контекст не пересоздаётся на каждую карточку', async () => {
  const a = holder('a'), b = holder('b')
  log.length = 0
  const all = await Promise.all([withSnapshotGl(a, shot('a1')), withSnapshotGl(b, shot('b1')), withSnapshotGl(a, shot('a2')), withSnapshotGl(b, shot('b2'))])
  expect(all).toEqual(['a1', 'b1', 'a2', 'b2'])
  expect(log).toEqual(['a1', 'a2', '-a', 'b1', 'b2'])
})

test('но чужой снимок ждёт не дольше двенадцати', async () => {
  const a = holder('a'), b = holder('b')
  releaseSnapshotGl()
  log.length = 0
  const many = Array.from({ length: 15 }, () => withSnapshotGl(a, shot('a')))
  const other = withSnapshotGl(b, shot('b'))
  await Promise.all([...many, other])
  expect(log.indexOf('b')).toBe(13)
})

test('снимок сорвался — очередь идёт дальше', async () => {
  const a = holder('a')
  const bad = withSnapshotGl(a, async () => Promise.reject(new Error('нет')))
  const good = withSnapshotGl(a, shot('ok'))
  await expect(bad).rejects.toThrow('нет')
  expect(await good).toBe('ok')
})

test('пока лента едет, снимков нет', async () => {
  const a = holder('a')
  _scrollForTest()
  const from = performance.now()
  await withSnapshotGl(a, shot('a'))
  expect(performance.now() - from).toBeGreaterThanOrEqual(130)
})

test('лобби просит контекст посреди снимка: отдаётся сразу после него', async () => {
  const a = holder('a')
  releaseSnapshotGl()
  log.length = 0
  let seen: GlHolder | null = null
  const first = withSnapshotGl(a, async () => {
    releaseSnapshotGl()
    seen = snapshotGlOwner()
  })
  await first
  await new Promise((ok) => setTimeout(ok, 5))
  expect(seen as GlHolder | null).toBe(a)
  expect([log, snapshotGlOwner()]).toEqual([['-a'], null])
})
