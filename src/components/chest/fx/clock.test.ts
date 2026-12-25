import { describe, expect, test } from 'bun:test'
import { Clock, stretch } from './clock'

const flush = () => new Promise<void>((ok) => setTimeout(ok, 0))

describe('часы сцены', () => {
  test('замедление разгоняется обратно, и его длину видно заранее', () => {
    const c = new Clock()
    let end = 0
    void c.tween(700, () => {}).then(() => (end = 1))
    c.slow(0.13, 660, 300)
    let real = 0
    while (c.now < 700) c.tick(1), real++
    expect(Math.abs(real - stretch(700, 0.13, 660, 300))).toBeLessThan(4)
    expect(real).toBeGreaterThan(1000)
    expect(end).toBe(0)
  })
  test('стоп-кадр останавливает всё, остаток времени кадра не теряется', () => {
    const c = new Clock()
    let k = 0
    void c.tween(100, (x) => (k = x))
    c.tick(50)
    c.freeze(40)
    c.tick(30)
    expect(k).toBe(0.5)
    expect(c.held).toBe(true)
    c.tick(30)
    expect(c.now).toBe(70)
    expect(k).toBeCloseTo(0.7)
  })
  test('цепочка коротких шагов идёт ровно столько, сколько записано', async () => {
    const c = new Clock()
    let end = 0
    void (async () => {
      for (let i = 0; i < 12; i++) await c.wait(25)
      end = c.now
    })()
    while (!end && c.now < 1000) {
      c.tick(1000 / 60)
      await flush()
    }
    expect(end).toBeLessThan(300 + 17)
    expect(end).toBeGreaterThanOrEqual(300)
  })
  test('пропуск доигрывает и начатое, и ещё не начатое', async () => {
    const c = new Clock()
    const log: string[] = []
    const scene = (async () => {
      await c.tween(500, (k) => k === 1 && log.push('a'))
      c.freeze(200)
      await c.wait(300)
      await c.tween(500, (k) => k === 1 && log.push('b'))
      log.push('end')
    })()
    c.tick(16)
    await c.rush(scene)
    expect(log).toEqual(['a', 'b', 'end'])
    expect(c.held).toBe(false)
    expect(c.hurry).toBe(false)
  })
  test('закрытая сцена больше не двигается', async () => {
    const c = new Clock()
    let moved = 0
    let done = false
    void c.tween(10, () => moved++).then(() => (done = true))
    c.dispose()
    c.tick(50)
    void c.tween(10, () => moved++).then(() => (done = true))
    c.tick(50)
    await flush()
    expect(moved).toBe(0)
    expect(done).toBe(false)
  })
  test('движение замаха, не успевшее к удару, доигрывается до него и больше ничего не меняет', async () => {
    const c = new Clock()
    let hug = 0
    let old = 0
    void c.tween(500, (k) => (old = k))
    const before = c.mark()
    void c.tween(120, (k) => (hug = k))
    c.tick(60)
    c.finishSince(before)
    expect(hug).toBe(1)
    hug = 0
    c.tick(200)
    expect(hug, 'удар раскрыл крылья — замах их не закрывает').toBe(0)
    expect(old, 'начатое раньше идёт своим ходом').toBeGreaterThan(0.4)
    expect(old).toBeLessThan(1)
  })
})
