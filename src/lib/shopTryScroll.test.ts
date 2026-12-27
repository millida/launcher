import { afterAll, expect, test } from 'bun:test'

// 24.12.2026: карточки проезжали под мышью, и фигура примеряла каждую — сборка модели посреди прокрутки на каждый ряд.
const g = globalThis as unknown as Record<string, unknown>
const had = g.window
let scrolled = () => {}
g.window = { addEventListener: (name: string, f: () => void) => name === 'scroll' && (scrolled = f), setTimeout, clearTimeout }
afterAll(() => void (g.window = had))
const { tryAway, tryNow } = await import('./shopTry')
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

test('while the feed moves the figure waits, then puts on the card that stayed under the hand', async () => {
  const worn: string[] = []
  for (const code of ['a', 'b', 'c']) {
    scrolled()
    tryNow(() => worn.push(code))
    tryAway(() => worn.push('снято'))
    await wait(40)
  }
  scrolled()
  tryNow(() => worn.push('d'))
  expect(worn).toEqual([])
  await wait(220)
  expect(worn).toEqual(['d'])
  tryNow(() => worn.push('e'))
  expect(worn, 'a still feed dresses the figure in the same event').toEqual(['d', 'e'])
})

test('the feed carried the last card away: the figure takes it off once the feed stands', async () => {
  const worn: string[] = []
  scrolled()
  tryNow(() => worn.push('a'))
  tryAway(() => worn.push('снято'))
  await wait(330)
  expect(worn).toEqual(['снято'])
})
