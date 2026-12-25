import { afterAll, beforeEach, describe, expect, it } from 'bun:test'

/** Экран с заданной частотой и таймеры на одних поддельных часах. */
let now = 0
let hz = 60
let frames = 0
let raf: ((t: number) => void)[] = []
let timers: { at: number; cb: () => void }[] = []
const real = { perf: performance.now, set: globalThis.setTimeout }
performance.now = () => now
globalThis.setTimeout = ((cb: () => void, ms = 0) => void timers.push({ at: now + ms, cb })) as unknown as typeof setTimeout
;(globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = (cb: (t: number) => void) => void raf.push(cb)

const { requestBeat, cancelBeat } = await import('./beat')

function play(seconds: number) {
  const step = 1000 / hz
  const end = now + seconds * 1000
  while (now < end) {
    const vsync = now + step
    for (;;) {
      const due = timers.filter((x) => x.at <= vsync).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers = timers.filter((x) => x !== due)
      now = Math.max(now, due.at)
      due.cb()
    }
    now = vsync
    const go = raf
    raf = []
    if (go.length) frames++
    for (const cb of go) cb(now)
  }
}

beforeEach(() => {
  now += 1000
  frames = 0
})
afterAll(() => {
  performance.now = real.perf
  globalThis.setTimeout = real.set
})

describe('the shared rest beat', () => {
  it('draws hero and snow in the same frames and lets the page sleep in between', () => {
    hz = 60
    const hero: number[] = []
    const snow: number[] = []
    let on = true
    const a = (t: number) => void (hero.push(t), on && requestBeat(a))
    const b = (t: number) => void (snow.push(t), on && requestBeat(b))
    requestBeat(a)
    requestBeat(b)
    play(1)
    expect(hero).toEqual(snow)
    expect(hero.length).toBeGreaterThanOrEqual(29)
    expect(hero.length).toBeLessThanOrEqual(31)
    expect(frames, 'a frame without drawing still costs a page update').toBe(hero.length)
    on = false
    play(0.1)
  })

  it('does not run away on fast screens', () => {
    for (const rate of [75, 120, 144, 240]) {
      hz = rate
      let n = 0
      let on = true
      const loop = () => {
        n++
        if (on) requestBeat(loop)
      }
      requestBeat(loop)
      play(1)
      on = false
      play(0.1)
      expect(n, rate + ' Hz').toBeGreaterThanOrEqual(28)
      expect(n, rate + ' Hz').toBeLessThanOrEqual(41)
    }
  })

  it('one broken loop does not stop the others, a cancelled one is not called', () => {
    hz = 60
    const seen: string[] = []
    const err = console.error
    console.error = () => {}
    requestBeat(() => {
      throw new Error('boom')
    })
    cancelBeat(requestBeat(() => seen.push('cancelled')))
    requestBeat(() => seen.push('ok'))
    play(0.2)
    console.error = err
    expect(seen).toEqual(['ok'])
  })
})
