import { beforeEach, describe, expect, test } from 'bun:test'

/** Сколько тонов запустили и усиление того узла, что ведёт прямо в динамики. */
let tones = 0
let master = { value: 0 }

class FakeAudioContext {
  state = 'running'
  currentTime = 0
  destination = {}
  resume = async () => {}
  suspend = async () => {}
  createOscillator = () => ({ type: '', frequency: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, start: () => void tones++, stop() {} })
  createGain = () => {
    const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
    return { gain, context: this, connect: (to: unknown) => void (to === this.destination && (master = gain)) }
  }
}

const disk = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) },
  configurable: true,
})
Object.defineProperty(globalThis, 'window', { value: { AudioContext: FakeAudioContext, addEventListener() {}, removeEventListener() {} }, configurable: true })

const { playUiSound, pressDone, pressSound, tapSound } = await import('./uiSound')
const { setSoundMode, setSoundVolume, soundMode, soundVolume, toggleSound } = await import('./soundPrefs')
const { soundAllowed } = await import('./sound')

let clock = 10_000
performance.now = () => clock
/** Звучит ли `f`, если перед ним долго было тихо. */
const heard = (f: () => unknown): boolean => {
  clock += 5000
  tones = 0
  f()
  return tones > 0
}

beforeEach(() => {
  disk.clear()
  pressDone()
})

describe('one switch for every sound', () => {
  test('the speaker button silences the clicks too, and brings them back', () => {
    expect(heard(() => playUiSound('press'))).toBe(true)
    toggleSound()
    for (const kind of ['press', 'nav', 'back', 'select', 'focus', 'on', 'success'] as const) expect(heard(() => playUiSound(kind)), kind).toBe(false)
    toggleSound()
    expect(heard(() => playUiSound('press'))).toBe(true)
  })

  test('the speaker button leaves the messages of friends (owner, 23.09.2026) and mutes the effects', () => {
    toggleSound()
    expect(soundAllowed('notify', soundMode())).toBe(true)
    for (const ev of ['success', 'error', 'launch', 'chest_open', 'click'] as const) expect(soundAllowed(ev, soundMode()), ev).toBe(false)
  })

  test('the choice is on the disk, a restart reads the same one', () => {
    toggleSound()
    expect(disk.get('m-sound-mode')).toBe('notify')
    setSoundMode('off')
    expect([disk.get('m-sound-mode'), soundMode()]).toEqual(['off', 'off'])
    toggleSound()
    expect(soundMode(), 'after a full silence the button brings everything back').toBe('all')
  })

  // что лежало на диске -> режим
  const saved: [string, Record<string, string>, string][] = [
    ['nothing was ever chosen', {}, 'all'],
    ['clicks were muted in 2.27', { 'm-sound-mode': 'notify' }, 'notify'],
    ['everything was muted in 2.27', { 'm-sound-mode': 'off' }, 'off'],
    ['clicks were muted by the old switch of the beta', { 'm-sound-mode': 'all', 'm-ui-sfx': '0' }, 'notify'],
    ['the same with the mode never touched', { 'm-ui-sfx': '0' }, 'notify'],
    ['the oldest key said silence', { 'm-sound': '0' }, 'off'],
  ]
  for (const [name, had, want] of saved)
    test(name + ' → ' + want, () => {
      for (const [k, v] of Object.entries(had)) disk.set(k, v)
      expect(soundMode() as string).toBe(want)
    })

  test('«all» after the old switch really means all', () => {
    disk.set('m-ui-sfx', '0')
    setSoundMode('all')
    expect(heard(() => playUiSound('press'))).toBe(true)
  })

  test('notifications only: no clicks and no effects', () => {
    setSoundMode('notify')
    for (const kind of ['press', 'success'] as const) expect(heard(() => playUiSound(kind)), kind).toBe(false)
  })
})

describe('the volume reaches the clicks', () => {
  test('half of the volume is half of the click, zero is silence', () => {
    const level = (v: number) => {
      setSoundVolume(v)
      heard(() => playUiSound('press'))
      return master.value
    }
    expect(level(30) / level(60)).toBeCloseTo(0.5)
    setSoundVolume(0)
    expect(heard(() => playUiSound('press'))).toBe(false)
  })

  test('raising the volume of a muted launcher turns the sound on', () => {
    setSoundMode('off')
    setSoundVolume(40)
    expect([soundMode(), soundVolume()]).toEqual(['all', 40])
  })
})

describe('one press, one click', () => {
  const during = (f: () => void) => {
    tones = 0
    f()
    return tones
  }

  test('«back» clicks on the press, the change of the screen on the release is silent', () => {
    expect(heard(() => pressSound('press'))).toBe(true)
    clock += 180
    pressDone()
    expect(during(() => playUiSound('nav'))).toBe(0)
    expect(during(() => playUiSound('back'))).toBe(0)
  })

  test('a long press stays one click as well', () => {
    pressSound('press')
    clock += 3000
    expect(during(() => playUiSound('nav'))).toBe(0)
    pressDone()
    expect(during(() => playUiSound('nav'))).toBe(0)
  })

  test('a tile clicks once, the page it opens is silent', () => {
    expect(heard(() => tapSound('select'))).toBe(true)
    clock += 60
    expect(during(() => playUiSound('nav'))).toBe(0)
  })

  test('the next press is heard, and so is a purchase that went through at once', () => {
    pressSound('press')
    pressDone()
    clock += 100
    expect(during(() => playUiSound('success'))).toBeGreaterThan(0)
    clock += 100
    expect(during(() => pressSound('press'))).toBeGreaterThan(0)
  })
})
