import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Pack } from './pack'
import { Sound } from './sound'

/** Дорожка: фон с начала, вход 4 с, удар, заряд с тишиной под конец, взрыв и второй фон. */
const pack = {
  fps: 60,
  segs: [['intro', 180, 0], ['wait0', 120, 1], ['hit1', 60, 0], ['wait1', 120, 1], ['charge', 180, 0], ['boom', 240, 0], ['rest', 180, 1]].map(([name, count, loop]) => ({ name, count, loop: !!loop, from: 0 })),
  sound: {
    src: 'x', rate: 1000,
    parts: [
      { seg: 'intro', t: 0, off: 0, len: 4000, gain: 1 },
      { seg: 'intro', t: 0, off: 4000, len: 9000, gain: 1, loop: true },
      { seg: 'hit1', t: 0, off: 13000, len: 2000, gain: 1 },
      { seg: 'charge', t: 0, off: 15000, len: 4000, gain: 1 },
      { seg: 'boom', t: 0, off: 19000, len: 6000, gain: 1 },
      { seg: 'boom', t: 1, off: 4000, len: 9000, gain: 1, loop: true },
    ],
    quiet: [{ seg: 'charge', t: 2.9, ms: 40 }],
  },
} as unknown as Pack

class Node_ {
  gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }
  threshold = { value: 0 }
  ratio = this.threshold
  attack = this.threshold
  release = this.threshold
  knee = this.threshold
  connect<T>(t: T) {
    return t
  }
  disconnect() {}
}
class Source extends Node_ {
  loop = false
  loopStart = 0
  loopEnd = 0
  buffer: unknown
  onended = null
  from = 0
  until = Infinity
  constructor(readonly ac: Ac) {
    super()
  }
  start(_: number, off: number) {
    this.from = off
    this.ac.played.push(this)
  }
  stop(at: number) {
    this.until = at
  }
}
class Ac {
  state = 'running'
  currentTime = 0
  destination = {}
  played: Source[] = []
  createDynamicsCompressor = () => new Node_()
  createGain = () => new Node_()
  createBufferSource = () => new Source(this)
  decodeAudioData = async () => ({})
  resume = async () => void (this.state = 'running')
  /** Что звучит прямо сейчас: откуда в файле, секунды. */
  live = () => this.played.filter((s) => this.currentTime < s.until && (s.loop || true)).map((s) => s.from)
}
const real = globalThis.fetch
let send: () => void = () => {}
beforeEach(() => {
  Object.assign(globalThis, { document: { createElement: () => ({ canPlayType: () => 'probably' }) } })
  globalThis.fetch = (() => new Promise((ok) => (send = () => ok(new Response(new Uint8Array(4)))))) as unknown as typeof fetch
})
afterEach(() => void (globalThis.fetch = real))
const make = async (ac: Ac, now = true) => {
  const s = new Sound(pack, '/', ac as unknown as AudioContext, 1)
  if (now) send(), await s.ready
  return s
}
const run = (ac: Ac, s: Sound, seg: string, from: number, to: number) => {
  for (let t = from; t < to; t += 0.1) s.tick(seg, t), (ac.currentTime += 0.1)
}

describe('звук идёт за картинкой', () => {
  test('дорожка доехала поздно — вход подхвачен с места, где стоит ролик', async () => {
    const ac = new Ac(), s = await make(ac, false)
    run(ac, s, 'intro', 0, 1.5)
    expect(ac.played.length).toBe(0)
    send()
    await s.ready
    s.tick('intro', 1.5)
    expect(ac.played.find((x) => !x.loop)!.from).toBeCloseTo(1.5)
    expect(ac.played.some((x) => x.loop)).toBe(true)
  })
  test('второе открытие подряд звучит так же, как первое', async () => {
    const ac = new Ac()
    for (let k = 0; k < 2; k++) {
      ac.played = []
      const s = await make(ac)
      s.tick('intro', 0)
      expect(ac.played.length).toBe(2)
      s.dispose()
    }
  })
  test('браузер усыпил звук — просыпается и продолжает', async () => {
    const ac = new Ac(), s = await make(ac)
    run(ac, s, 'intro', 0, 1)
    s.pause()
    ac.state = 'suspended'
    s.tick('wait0', 0.2)
    ac.state = 'running'
    s.tick('wait0', 0.3)
    // Фон вернулся, хотя его кусок давно прошёл.
    expect(ac.played.filter((x) => x.loop && x.until === Infinity).length).toBe(1)
  })
  test('картинка отстала — звук возвращается к ней, а не доигрывает в пустоту', async () => {
    const ac = new Ac(), s = await make(ac)
    s.tick('charge', 0)
    ac.currentTime += 1
    s.tick('charge', 0.4)
    expect(ac.played.filter((x) => !x.loop).pop()!.from).toBeCloseTo(15.4)
  })
  test('перед взрывом тихо, после — взрыв и новый фон, старый не возвращается', async () => {
    const ac = new Ac(), s = await make(ac)
    run(ac, s, 'intro', 0, 3)
    run(ac, s, 'charge', 0, 2.8)
    s.tick('charge', 2.95)
    ac.currentTime += 0.1
    expect(ac.live()).toEqual([])
    run(ac, s, 'boom', 0, 4)
    run(ac, s, 'rest', 0, 3)
    expect(ac.played.filter((x) => !x.loop && x.from === 19).length).toBe(1)
    expect(ac.played.filter((x) => x.loop && x.until === Infinity).length).toBe(1)
  })
  test('пропуск: аккорд и фон развязки звучат', async () => {
    const ac = new Ac(), s = await make(ac)
    run(ac, s, 'intro', 0, 1)
    s.jump(2.6)
    run(ac, s, 'rest', 0, 1)
    expect(ac.played.filter((x) => !x.loop).pop()!.from).toBeCloseTo(21.6)
    expect(ac.played.filter((x) => x.loop && x.until === Infinity).length).toBe(1)
  })
  test('быстрые удары не копят хвост входа', async () => {
    const ac = new Ac(), s = await make(ac)
    run(ac, s, 'intro', 0, 1)
    s.leave('intro')
    s.tick('hit1', 0)
    ac.currentTime += 0.5
    expect(ac.live().sort()).toEqual([13, ...ac.played.filter((x) => x.loop).map((x) => x.from)].sort())
  })
})
