import { afterAll, beforeEach, expect, test } from 'bun:test'
import { _resetRenderGate, _setGateForTest, awakeInterval, backdropLive, FEED_REST_MS, feedMoving, gateAnimationFrames, gateTimers, keepSmooth, onRenderGate, paceFor, quietFor, renderLive, requestBeat, requestSceneryFrame, takeStage, tellFocus, watchFeed, windowPace } from './renderGate'
import { glide } from './glide'
import { startFestiveFrames } from './festiveFrames'

const base = { hidden: false, shown: true, focused: true, game: false, blurQuiet: false, idle: false }

// Жалоба 25.09.2026: лобби рисовалось поверх идущей игры и забирало FPS.
test('лаунчер замирает, когда поверх идёт игра или окно не видно', () => {
  const cases: [Partial<typeof base>, boolean, string][] = [
    [{}, false, 'обычная работа в лаунчере'],
    [{ focused: false }, false, 'без игры потеря фокуса не глушит всё окно'],
    [{ game: true, focused: false }, true, 'игра в фокусе — лаунчер не рисует'],
    [{ game: true, focused: true }, false, 'игрок вернулся в лаунчер — он живой'],
    [{ blurQuiet: true, focused: false }, true, 'Linux: без фокуса тихо и без игры'],
    [{ blurQuiet: true, focused: true }, false, 'Linux: фокус вернулся'],
    [{ hidden: true }, true, 'свёрнуто'],
    [{ shown: false }, true, 'убрано в трей'],
    [{ shown: false, game: true, focused: true }, true, 'в трее во время игры'],
    [{ idle: true }, true, '09.12: минута без рук — окно не рисует'],
    [{ blurQuiet: true, focused: false, game: false }, true, '09.12: на ПК без фокуса тихо и без игры (Mac держал 111 % CPU)'],
  ]
  for (const [patch, quiet, why] of cases) expect([why, quietFor({ ...base, ...patch })]).toEqual([why, quiet])
})


test('четыре хода окна', () => {
  const cases: [Partial<typeof base> & { calm?: boolean; covered?: boolean; through?: boolean }, string, string][] = [
    [{}, 'full', 'руки на окне'],
    [{ calm: true }, 'calm', 'три секунды без рук: один такт на всё'],
    [{ calm: true, idle: true }, 'still', 'минута без рук'],
    [{ calm: true, blurQuiet: true, focused: false }, 'still', 'фокус в другом окне'],
    [{ blurQuiet: true, focused: false, through: true }, 'full', 'an opened chest plays to its prize without the focus'],
    [{ focused: false, through: true, game: true }, 'away', 'the game on top stops the chest too'],
    [{ idle: true, through: true }, 'still', 'nobody came for the prize in a minute'],
    [{ blurQuiet: true, focused: false, covered: true }, 'away', 'минуту в другом окне: списки тоже ждут'],
    [{ hidden: true }, 'away', 'свёрнуто'],
    [{ shown: false }, 'away', 'в трее'],
    [{ game: true, focused: false }, 'away', 'поверх идёт игра'],
    [{ game: true, calm: true }, 'calm', 'игра идёт, но человек смотрит в лаунчер'],
  ]
  for (const [patch, pace, why] of cases) expect([why, paceFor({ ...base, ...patch })]).toEqual([why, pace])
})

// Шлюзы ставятся один раз на процесс, поэтому окно для всех проверок одно: кадры и таймеры в нём ходят по команде.
const frames = new Map<number, FrameRequestCallback>()
const waits = new Map<number, () => void>()
const ticks = new Map<number, () => void>()
let next = 0
const events = new EventTarget()
const win = {
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
  requestAnimationFrame: (cb: FrameRequestCallback) => (frames.set(++next, cb), next),
  cancelAnimationFrame: (id: number) => void frames.delete(id),
  setTimeout: (f: () => void) => (waits.set(++next, f), next),
  clearTimeout: (id: number) => void waits.delete(id),
  setInterval: (f: () => void) => (ticks.set(++next, f), next),
  clearInterval: (id: number) => void ticks.delete(id),
}
const fake = win as unknown as Window
const g = globalThis as unknown as { window?: unknown; setTimeout: unknown }
const had = { window: g.window, setTimeout: g.setTimeout }
const drain = (m: Map<number, (ts: number) => void>, ts = 0) => {
  const l = [...m.values()]
  m.clear()
  for (const f of l) f(ts)
}
/** Такт: спящий таймер, за ним один кадр монитора. */
const beat = (ts: number) => {
  drain(waits)
  drain(frames, ts)
}

beforeEach(() => {
  g.window = win
  g.setTimeout = win.setTimeout
  _resetRenderGate()
  gateAnimationFrames(fake)
  gateTimers(fake)
  frames.clear()
  waits.clear()
  ticks.clear()
})
afterAll(() => {
  _resetRenderGate()
  g.window = had.window
  g.setTimeout = had.setTimeout
})

test('snow resumes when the native window reports focus without a DOM focus event', () => {
  _setGateForTest({ blurQuiet: true })
  const deltas: number[] = []
  const stop = startFestiveFrames((_, elapsed) => deltas.push(elapsed))
  try {
    beat(1000)
    const draws = deltas.length
    tellFocus(false)
    win.dispatchEvent(new Event('blur'))
    beat(1040)
    expect(deltas.length, 'the snow stands while the window has lost focus').toBe(draws)
    tellFocus(true)
    beat(1080)
    beat(1120)
    expect(deltas.slice(-1)[0], 'the snowfall moves again after the native focus event').toBeGreaterThan(0)
  } finally {
    stop()
  }
})

test('кадры в тишине паркуются и идут дальше, когда окно оживает', () => {
  const ran: string[] = []
  _setGateForTest({ idle: true })
  fake.requestAnimationFrame(() => ran.push('a'))
  fake.cancelAnimationFrame(fake.requestAnimationFrame(() => ran.push('cancelled')))
  drain(frames)
  expect(ran).toEqual([])
  _setGateForTest({ idle: false })
  drain(frames)
  expect(ran).toEqual(['a'])

  // Проснулись, но кадр ещё не пришёл: хозяин отменяет по номеру из тишины.
  _setGateForTest({ idle: true })
  const id = fake.requestAnimationFrame(() => ran.push('orphan'))
  _setGateForTest({ idle: false })
  fake.cancelAnimationFrame(id)
  drain(frames)
  expect(ran).toEqual(['a'])
})

test('без рук все циклы идут одним кадром, с руками — каждый кадр монитора', () => {
  const ran = { a: 0, b: 0 }
  const a = () => void (ran.a++, fake.requestAnimationFrame(a))
  const b = () => void (ran.b++, fake.requestAnimationFrame(b))
  a()
  b()
  expect(frames.size).toBe(2)
  _setGateForTest({ calm: true })
  drain(frames)
  // Два цикла ждут одного такта: ни кадра монитора между тактами, один таймер на всех.
  expect([ran.a, ran.b, frames.size, waits.size]).toEqual([2, 2, 0, 1])
  beat(33)
  beat(66)
  expect([ran.a, ran.b, frames.size, waits.size]).toEqual([4, 4, 0, 1])
  _setGateForTest({ calm: false })
  expect(frames.size).toBe(2)
})

test('пустое окно не держит ни таймера, ни кадра', () => {
  _setGateForTest({ calm: true })
  drain(waits)
  drain(frames)
  expect([frames.size, waits.size]).toEqual([0, 0])
})

test('сцена, которая играет сама, остаётся на полном ходу', () => {
  const stop = keepSmooth()
  _setGateForTest({ calm: true })
  expect(windowPace()).toBe('full')
  stop()
  stop()
  expect(windowPace()).toBe('calm')
  const again = keepSmooth()
  _setGateForTest({ hidden: true })
  expect(windowPace()).toBe('away')
  again()
})

test('окна не видно — опросы стоят, вернулся — пропущенное догоняет по одному', () => {
  let polls = 0
  let calls = 0
  const id = fake.setInterval(() => polls++, 0)
  const slow = fake.setInterval(() => polls++, 3_600_000)
  const beatId = awakeInterval(() => calls++, 5_000, 60_000)
  expect(ticks.size).toBe(3)
  _setGateForTest({ hidden: true })
  // Остался один таймер — тот, которому разрешено.
  expect(ticks.size).toBe(1)
  drain(ticks)
  expect([polls, calls]).toEqual([0, 1])
  _setGateForTest({ hidden: false })
  expect([ticks.size, waits.size]).toEqual([3, 1])
  drain(waits)
  expect(polls).toBe(1)
  // Часть кода гасит интервал через clearTimeout: номера у браузера общие.
  fake.clearInterval(id)
  fake.clearTimeout(slow as unknown as number)
  fake.clearInterval(beatId as unknown as number)
  expect(ticks.size).toBe(0)
})

test('без фокуса окно замирает, но опросы ещё идут', () => {
  const id = fake.setInterval(() => {}, 1000)
  _setGateForTest({ blurQuiet: true, focused: false })
  expect([renderLive(), ticks.size]).toEqual([false, 1])
  _setGateForTest({ covered: true })
  expect(ticks.size).toBe(0)
  fake.clearInterval(id)
})

test('сцена во всё окно идёт на полном ходу, а фон под ней стоит', () => {
  const inside = {} as Element
  const root = { contains: (e: unknown) => e === inside } as unknown as Element
  let told = 0
  const off = onRenderGate(() => told++)
  const release = takeStage(root)
  _setGateForTest({ calm: true })
  expect([windowPace(), backdropLive(), backdropLive(inside), told]).toEqual(['full', false, true, 1])
  release()
  release()
  expect([windowPace(), backdropLive(), told]).toEqual(['calm', true, 2])
  off()
})

/** Прокрутка по часам теста: `roll(мс)` — событие ленты в этот миг. */
const feed = new Map<string, (e: unknown) => void>()
watchFeed({ addEventListener: (name: string, f: (e: unknown) => void) => void feed.set(name, f) } as unknown as Window)
let clock = 1e6
const roll = (after: number, target: unknown = {}) => void ((clock += after), feed.get('scroll')!({ target }))
const byClock = (run: () => void) => {
  const real = performance.now
  performance.now = () => clock
  try {
    run()
  } finally {
    performance.now = real
  }
}

test('едет лента — фигура и фон ждут, лента и всё остальное идут', () =>
  byClock(() => {
    const ran = { figure: 0, wave: 0, feed: 0 }
    const figure = () => void (ran.figure++, requestSceneryFrame(figure))
    const wave = () => void (ran.wave++, requestBeat(wave))
    const list = () => void (ran.feed++, fake.requestAnimationFrame(list))
    figure()
    wave()
    list()
    beat(0)
    expect(ran).toEqual({ figure: 2, wave: 2, feed: 2 })
    roll(1000)
    expect(feedMoving(), 'один прыжок к месту — не прокрутка').toBe(false)
    for (let i = 0; i < 20; i++) {
      roll(16)
      beat(0)
    }
    expect(feedMoving()).toBe(true)
    // Кадр, заказанный до прокрутки, ещё приходит, дальше тишина.
    expect([ran.figure <= 3, ran.wave <= 3, ran.feed]).toEqual([true, true, 22])
    const stood = { ...ran }
    clock += FEED_REST_MS - 1
    beat(0)
    expect([ran.figure, ran.wave]).toEqual([stood.figure, stood.wave])
    clock += 1
    drain(waits)
    expect(feedMoving()).toBe(false)
    beat(0)
    expect([ran.figure, ran.wave]).toEqual([stood.figure + 1, stood.wave + 1])
  }))

test('нажали посреди прокрутки — сцена оживает сразу; поле ввода лентой не считается', () =>
  byClock(() => {
    roll(1000)
    roll(16)
    expect(feedMoving()).toBe(true)
    feed.get('pointerdown')!({})
    expect(feedMoving()).toBe(false)
    roll(1000)
    roll(16)
    const play = keepSmooth()
    expect(feedMoving(), 'сундук открывается: прокрутка его не держит').toBe(false)
    roll(16)
    roll(16)
    expect(feedMoving()).toBe(false)
    play()
    const input = { matches: () => true }
    roll(1000, input)
    roll(16, input)
    expect(feedMoving()).toBe(false)
  }))

test('поворот фигуры ждёт ленту и продолжается с того же места', () =>
  byClock(() => {
    let at = 0
    glide(200, (u) => void (at = u))
    const go = (ms: number) => void ((clock += ms), drain(frames, clock))
    go(50)
    roll(1000)
    roll(16)
    drain(frames)
    const half = at
    clock += 3000
    drain(frames)
    expect(at).toBe(half)
    drain(waits)
    expect(feedMoving()).toBe(false)
    go(16)
    expect(at - half).toBeLessThanOrEqual(0.1)
    for (let i = 0; i < 20; i++) go(16)
    expect(at).toBe(1)
  }))
