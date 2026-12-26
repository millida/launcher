import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../../public/intro.js', import.meta.url), 'utf8')
/** `sound` — у заставки своя дорожка, длиннее ролика. */
const codeWith = (sound?: string) => source.replace(/var SOUND = '[^']*'/, `var SOUND = '${sound ?? ''}'`)
const LEAVE = 3700

interface Setup {
  store?: Record<string, string>
  session?: Record<string, string>
  hidden?: boolean
  calm?: boolean
  reopened?: boolean
  hash?: string
  codec?: (type: string) => string
  /** Что отвечает play(): согласие или отказ, пока звук включён. */
  play?: 'ok' | 'no-sound' | 'never' | 'refused'
  file?: boolean
  /** Своя дорожка звука. */
  sound?: string
}

/** Страница до первого кадра: ровно то, чем пользуется public/intro.js. */
function start(o: Setup = {}) {
  let clock = 100
  let seq = 0
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>()
  const on: Record<string, ((e: unknown) => void)[]> = {}
  const listen = { addEventListener: (k: string, f: (e: unknown) => void) => void (on[k] ??= []).push(f), removeEventListener: (k: string, f: (e: unknown) => void) => void (on[k] = (on[k] ?? []).filter((x) => x !== f)) }
  const children: Record<string, unknown>[] = []
  const boot = { ...listen, className: '', appendChild: (el: Record<string, unknown>) => (children.push(el), (el.parentNode = boot)), removeChild: (el: Record<string, unknown>) => void children.splice(children.indexOf(el), 1) }
  const video: Record<string, unknown> & { muted: boolean; volume: number; onplaying?: () => void } = {
    muted: false,
    volume: 1,
    setAttribute: () => {},
    removeAttribute: () => {},
    pause: () => {},
    load: () => {},
    canPlayType: o.codec ?? (() => 'probably'),
    play: () => {
      if (o.play === 'refused' || (o.play === 'no-sound' && !video.muted)) return Promise.reject(new Error('NotAllowedError'))
      if (o.play !== 'never') queueMicrotask(() => video.onplaying?.())
      return Promise.resolve()
    },
  }
  const asked: string[] = []
  const session = new Map(Object.entries(o.session ?? {}))
  const win: Record<string, unknown> = {
    performance: { now: () => clock },
    matchMedia: () => ({ matches: !!o.calm }),
    fetch: (u: string) => (asked.push(u), Promise.resolve({ ok: o.file !== false, status: o.file === false ? 404 : 200, blob: () => Promise.resolve({ type: 'video/mp4' }) })),
    ...(o.reopened ? { __MILLIDA_REOPENED__: true } : null),
  }
  class Picture {
    onload?: () => void
    set src(u: string) {
      asked.push(u)
      queueMicrotask(() => this.onload?.())
    }
  }
  const voices: Voice[] = []
  class Voice {
    volume = 1
    muted = false
    paused = true
    onended?: () => void
    constructor() {
      voices.push(this)
    }
    play() {
      this.paused = false
      return Promise.resolve()
    }
    pause() {
      this.paused = true
    }
  }
  const add = (fn: () => void, ms: number, every?: number) => (timers.set(++seq, { at: clock + ms, fn, every }), seq)
  const drop = (id: number) => void timers.delete(id)
  new Function('window', 'document', 'location', 'localStorage', 'sessionStorage', 'performance', 'matchMedia', 'fetch', 'URL', 'Blob', 'Image', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Audio', codeWith(o.sound))(
    win,
    { ...listen, getElementById: () => boot, createElement: () => video, hidden: !!o.hidden },
    { hash: o.hash ?? '' },
    { getItem: (k: string) => o.store?.[k] ?? null },
    { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => void session.set(k, v) },
    win.performance, win.matchMedia, win.fetch, { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} }, class {}, Picture,
    (fn: () => void, ms: number) => add(fn, ms), drop, (fn: () => void, ms: number) => add(fn, ms, ms), drop, Voice,
  )
  const api = win.__intro as { whenOver(cb: () => void): void; whenQuiet(cb: () => void): void; clean(): void; report(): { end: string } }
  let over = false
  let quiet = false
  api.whenQuiet(() => (quiet = true))
  api.whenOver(() => (over = true))
  const pass = async (ms: number) => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const to = clock + ms
    for (;;) {
      const next = [...timers].filter(([, x]) => x.at <= to).sort((a, b) => a[1].at - b[1].at)[0]
      if (!next) break
      clock = next[1].at
      if (next[1].every) next[1].at += next[1].every
      else timers.delete(next[0])
      next[1].fn()
      for (let i = 0; i < 8; i++) await Promise.resolve()
    }
    clock = to
  }
  return { boot, video, asked, children, pass, over: () => over, quiet: () => quiet, clean: () => api.clean(), voices, end: () => api.report().end, fire: (k: string, e: Record<string, unknown> = {}) => (on[k] ?? []).forEach((f) => f({ type: k, ...e })) }
}

describe('заставка на запуске', () => {
  test('лобби ждёт, пока логотип встанет, и ни мгновением дольше', async () => {
    const p = start()
    await p.pass(LEAVE - 50)
    expect(p.over()).toBe(false)
    await p.pass(100)
    expect([p.over(), p.end()]).toEqual([true, 'played'])
  })

  test.each([
    ['окно вернулось из трея или после игры', { reopened: true }, 'reopened'],
    ['страницу перезагрузили', { session: { 'm-intro': '1' } }, 'reloaded'],
    ['окна не видно', { hidden: true }, 'hidden'],
    ['служба выключила', { store: { 'm-promo': '{"intro":false}' } }, 'off'],
    ['это окно оверлея', { hash: '#overlay' }, 'overlay'],
  ] as [string, Setup, string][])('%s — заставки нет, лаунчер открывается сразу', async (_n, o, end) => {
    const p = start(o)
    expect([p.over(), p.end(), p.asked.length, p.boot.className]).toEqual([true, end, 0, ''])
  })

  test('щелчок и клавиша — сразу в лобби, сочетания клавиш не в счёт', async () => {
    const a = start()
    await a.pass(300)
    a.fire('keydown', { metaKey: true })
    expect(a.over()).toBe(false)
    a.fire('keydown', {})
    expect([a.over(), a.end()]).toEqual([true, 'skipped'])
    const b = start()
    await b.pass(300)
    b.fire('pointerdown')
    expect(b.end()).toBe('skipped')
  })

  test.each([
    ['звук включён', {}, false, 0.6],
    ['громкость 20', { 'm-sound-vol': '20' }, false, 0.2],
    ['громкость 0', { 'm-sound-vol': '0' }, true, 0],
    ['звук выключен', { 'm-sound-mode': 'off' }, true, 0.6],
    ['только сообщения', { 'm-sound-mode': 'notify' }, true, 0.6],
    ['старая настройка «без звука»', { 'm-sound': '0' }, true, 0.6],
  ] as [string, Record<string, string>, boolean, number][])('%s', async (_n, store, muted, volume) => {
    const p = start({ store })
    expect([p.video.muted, p.video.volume]).toEqual([muted, volume])
  })

  test('звук без щелчка не разрешён — заставка идёт немой', async () => {
    const p = start({ play: 'no-sound' })
    await p.pass(LEAVE + 50)
    expect([p.video.muted, p.end()]).toEqual([true, 'played'])
  })

  test.each([
    ['видео не понимает система', { codec: () => '' }, 'no-codec', 10],
    ['файла нет', { file: false }, 'no-file', 10],
    ['видео запрещено', { play: 'refused' }, 'refused', 10],
    ['видео так и не пошло', { play: 'never' }, 'late', 1600],
  ] as [string, Setup, string, number][])('%s — тихо, прежний экран загрузки', async (_n, o, end, ms) => {
    const p = start(o)
    await p.pass(ms)
    expect([p.over(), p.end(), p.children.length, p.boot.className.trim()]).toEqual([true, end, 0, ''])
  })

  test('без H.264 берём запасной файл', async () => {
    const p = start({ codec: (t) => (t.includes('webm') ? 'probably' : '') })
    await p.pass(10)
    expect(p.asked).toEqual(['/intro/intro.webm'])
  })

  test('звук длиннее ролика: дозвучивает над лобби, музыка ждёт его конца', async () => {
    const p = start({ sound: 'sound.m4a' })
    await p.pass(LEAVE + 50)
    expect([p.over(), p.video.muted, p.voices.length, p.voices[0]!.paused, p.voices[0]!.volume]).toEqual([true, true, 1, false, 0.6])
    p.clean()
    expect([p.quiet(), p.voices[0]!.paused]).toEqual([false, false])
    p.voices[0]!.onended!()
    expect(p.quiet()).toBe(true)
  })

  test('пропустили щелчком — звук уходит за 0,3 с, потом музыка', async () => {
    const p = start({ sound: 'sound.m4a' })
    await p.pass(500)
    p.fire('pointerdown')
    await p.pass(200)
    expect([p.over(), p.quiet(), p.voices[0]!.volume > 0]).toEqual([true, false, true])
    await p.pass(150)
    expect([p.quiet(), p.voices[0]!.paused]).toEqual([true, true])
  })

  test('звук выключен — своей дорожки не просим, музыка не ждёт', async () => {
    const p = start({ sound: 'sound.m4a', store: { 'm-sound-mode': 'off' } })
    await p.pass(100)
    expect([p.voices.length, p.quiet(), p.asked]).toEqual([0, true, ['/intro/intro.mp4']])
  })

  test('без заставки музыка начинается сразу', () => {
    expect(start({ reopened: true }).quiet()).toBe(true)
  })

  test('«меньше движения» — последний кадр на полсекунды', async () => {
    const p = start({ calm: true })
    await p.pass(400)
    expect([p.over(), p.asked[0]]).toEqual([false, '/intro/last.webp'])
    await p.pass(200)
    expect(p.end()).toBe('still')
  })
})
