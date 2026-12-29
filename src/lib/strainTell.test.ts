import { expect, mock, test } from 'bun:test'

const said: [string, number, number][] = []
void mock.module('./strainReport', () => ({ reportStrain: (step: string, fps: number, ms: number) => said.push([step, Math.round(fps), Math.round(ms / 1000)]) }))
const { _setStrainForTest, frameSeen } = await import('./strain')

test('telemetry hears of the relief, of what it gave and of the way back, and not without end', async () => {
  _setStrainForTest(false)
  let now = 1000
  const play = (fps: number, seconds: number) => {
    for (const until = now + seconds * 1000; now < until; ) frameSeen(1000 / fps, (now += 1000 / fps))
  }
  play(10, 3.2)
  play(60, 80)
  await new Promise((r) => setTimeout(r, 5))
  expect(said.map(([step]) => step)).toEqual(['on', 'after', 'off'])
  expect(said[0]![1]).toBeLessThan(28)
  expect(said[1]![1]).toBeGreaterThan(40)
  expect(said[2]![2]).toBeGreaterThanOrEqual(60)
  for (let i = 0; i < 12; i++) {
    play(10, 7)
    play(60, 2000)
  }
  await new Promise((r) => setTimeout(r, 5))
  expect(said.length).toBe(9)
})
