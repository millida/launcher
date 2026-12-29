import { expect, test } from 'bun:test'
import { EASE_WAIT_MS, strainWatch } from './strain'

/** Кадры по `fps` в течение `seconds`; ответ — секунды, на которых состояние сменилось. */
const play = (w: ReturnType<typeof strainWatch>, t: { now: number }, fps: number, seconds: number) => {
  const turns: [number, boolean][] = []
  const from = t.now
  const dt = 1000 / fps
  while (t.now - from < seconds * 1000) {
    t.now += dt
    const next = w.frame(dt, t.now)
    if (next !== null) turns.push([Math.round((t.now - from) / 1000), next])
  }
  return turns
}

test('three slow seconds take the load off, one slow second does not', () => {
  const w = strainWatch()
  const t = { now: 1000 }
  expect(play(w, t, 60, 10)).toEqual([])
  expect(play(w, t, 10, 1)).toEqual([])
  expect(play(w, t, 60, 10)).toEqual([])
  expect(play(w, t, 10, 7)[0]![1]).toBe(true)
})

test('a display kept at 30 by the system is not a strain', () => {
  expect(play(strainWatch(), { now: 1000 }, 30, 60)).toEqual([])
})

test('it comes back no sooner than a minute, and only when the frames are really there', () => {
  const w = strainWatch()
  const t = { now: 1000 }
  play(w, t, 10, 4)
  expect(play(w, t, 40, 180), 'still not enough frames').toEqual([])
  const back = strainWatch()
  const at = { now: 1000 }
  play(back, at, 10, 4)
  const [turn] = play(back, at, 60, 120)
  expect(turn![1]).toBe(false)
  expect(turn![0]).toBeGreaterThanOrEqual(EASE_WAIT_MS / 1000 - 1)
})

test('brought back in vain: the next try waits twice as long', () => {
  const w = strainWatch()
  const t = { now: 1000 }
  play(w, t, 10, 4)
  play(w, t, 60, 70)
  expect(play(w, t, 10, 5).map((x) => x[1])).toEqual([true])
  const [again] = play(w, t, 60, 200)
  expect(again![0]).toBeGreaterThanOrEqual(115)
})

test('started without the extras: they come back after a minute of real frames, not at once', () => {
  const w = strainWatch(true)
  const [turn] = play(w, { now: 500_000 }, 60, 120)
  expect(turn![1]).toBe(false)
  expect(turn![0]).toBeGreaterThanOrEqual(EASE_WAIT_MS / 1000 - 1)
  expect(play(strainWatch(true), { now: 500_000 }, 40, 300)).toEqual([])
})

test('a window that stood still is not a slow one', () => {
  const w = strainWatch()
  let now = 1000
  for (let i = 0; i < 50; i++) expect(w.frame(1500, (now += 1500))).toBe(null)
})
