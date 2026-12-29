import { expect, mock, test } from 'bun:test'

const said: string[] = []
void mock.module('./strainReport', () => ({ reportStrain: (step: string) => said.push(step) }))
const box = new Map<string, string>([['m-strain-at', String(Date.now() - 86_400_000)]])
Object.assign(globalThis, { localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) } })
const { frameSeen, strained } = await import('./strain')

test('fell behind yesterday: today it starts light, comes back when the frames are there, and falls behind again with a new mark', async () => {
  let now = 40_000
  const play = (fps: number, seconds: number) => {
    for (const until = now + seconds * 1000; now < until; ) frameSeen(1000 / fps, (now += 1000 / fps))
  }
  expect(strained()).toBe(true)
  play(60, 30)
  expect(strained(), 'a minute has not passed').toBe(true)
  play(60, 45)
  expect(strained()).toBe(false)
  expect(box.has('m-strain-at'), 'the frames are back, so is everything else').toBe(false)
  play(10, 7)
  expect(strained()).toBe(true)
  expect(Date.now() - Number(box.get('m-strain-at'))).toBeLessThan(60_000)
  await new Promise((r) => setTimeout(r, 5))
  expect(said).toEqual(['start', 'off', 'on'])
})
