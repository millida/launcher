// Четыре тихих щелчка интерфейса, синтез Web Audio, без файлов:
// nav (смена экрана), on / off (тумблер), back (закрытие, Esc),
// focus (смена фокуса на плитке, мягкий тик), select (выбор плитки), success (покупка прошла).
// Включены по умолчанию; выключатель и громкость — общие для всех звуков (soundPrefs.ts).
import { sharedAudio } from './audioHub'
import { DEFAULT_VOLUME, soundMode, soundVolume } from './soundPrefs'

export type UiSound = 'nav' | 'on' | 'off' | 'back' | 'focus' | 'select' | 'press' | 'success'

/** Усиление при громкости по умолчанию. */
const MASTER = 0.25

interface Tone {
  from: number
  to?: number
  ms: number
  type: OscillatorType
  gain: number
  at?: number
}

// nav — тик около 1,9 кГц на 40 мс. on — два восходящих тона, off — два нисходящих, back — один низкий.
const TONES: Record<UiSound, Tone[]> = {
  nav: [{ from: 1900, ms: 40, type: 'sine', gain: 0.9 }],
  on: [
    { from: 700, ms: 45, type: 'triangle', gain: 0.8 },
    { from: 1050, ms: 55, type: 'triangle', gain: 0.8, at: 0.04 },
  ],
  off: [
    { from: 900, ms: 45, type: 'triangle', gain: 0.8 },
    { from: 560, ms: 55, type: 'triangle', gain: 0.8, at: 0.04 },
  ],
  back: [{ from: 520, to: 380, ms: 60, type: 'sine', gain: 0.9 }],
  // focus — тик 2,4 кГц на 16 мс, втрое тише остальных. select — две ступени вверх, чуть плотнее on.
  focus: [{ from: 2400, ms: 16, type: 'sine', gain: 0.3 }],
  // press — нажатие любой кнопки: синус 1,25 кГц на 30 мс (набор «sine»; другой набор выберет владелец)
  press: [{ from: 1250, to: 1100, ms: 30, type: 'sine', gain: 0.8 }],
  // success — покупка прошла: три ступени вверх, заметнее select.
  success: [
    { from: 660, ms: 70, type: 'triangle', gain: 0.9 },
    { from: 880, ms: 70, type: 'triangle', gain: 0.9, at: 0.07 },
    { from: 1320, ms: 150, type: 'triangle', gain: 0.9, at: 0.14 },
  ],
  select: [
    { from: 520, ms: 50, type: 'triangle', gain: 0.9 },
    { from: 780, ms: 80, type: 'triangle', gain: 0.9, at: 0.045 },
  ],
}

const MIN_GAP_MS = 45
const FOCUS_GAP_MS = 40
/** Одно нажатие — один щелчок: смена экрана, закрытие окна и выбор плитки после него молчат. */
const TAIL_MS = 400
let mutedTill = 0
let last = 0
let lastFocus = 0
let master: GainNode | null = null

function out(ac: AudioContext): GainNode {
  if (!master || master.context !== ac) {
    master = ac.createGain()
    master.connect(ac.destination)
  }
  master.gain.value = (MASTER * soundVolume()) / DEFAULT_VOLUME
  return master
}

/** `event` — звук события (покупка прошла), а не щелчок: он звучит и сразу после нажатия. Правда — звук пошёл. */
export function playUiSound(kind: UiSound, event = kind === 'success'): boolean {
  if (soundMode() !== 'all' || soundVolume() <= 0) return false
  const now = performance.now()
  if (!event && now < mutedTill) return false
  if (kind === 'focus') {
    if (now - lastFocus < FOCUS_GAP_MS) return false
  } else if (kind !== 'select' && kind !== 'success' && now - last < MIN_GAP_MS) return false
  const ac = sharedAudio.context()
  if (!ac) return false
  if (kind === 'focus') lastFocus = now
  else last = now
  const go = () => {
    if (ac.state !== 'running') return
    sharedAudio.hold(400)
    const t0 = ac.currentTime
    for (const tone of TONES[kind]) {
      const start = t0 + (tone.at ?? 0)
      const end = start + tone.ms / 1000
      const osc = ac.createOscillator()
      const g = ac.createGain()
      osc.type = tone.type
      osc.frequency.setValueAtTime(tone.from, start)
      if (tone.to) osc.frequency.linearRampToValueAtTime(tone.to, end)
      g.gain.setValueAtTime(0.0001, start)
      g.gain.linearRampToValueAtTime(tone.gain, start + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, end)
      osc.connect(g)
      g.connect(out(ac))
      osc.start(start)
      osc.stop(end + 0.02)
    }
  }
  if (ac.state === 'running') go()
  else void ac.resume().then(go).catch(() => {})
  return true
}

/** Кнопку нажали: щелчок сразу, а всё, что нажатие вызовет до отпускания и сразу после, звучит уже без своего. */
export function pressSound(kind: UiSound) {
  mutedTill = 0
  if (playUiSound(kind)) mutedTill = Infinity
}
/** Плитка звучит на отпускание: дальше — то же правило. */
export function tapSound(kind: UiSound) {
  if (playUiSound(kind)) mutedTill = performance.now() + TAIL_MS
}
/** Нажатие кончилось. */
export function pressDone() {
  if (mutedTill === Infinity) mutedTill = performance.now() + TAIL_MS
}

const INIT_FLAG = '__millidaUiSoundInit'

/** Тумблеры: один делегированный слушатель, звук по итоговому состоянию (on / off). */
export function initUiSound() {
  const w = window as unknown as Record<string, boolean>
  if (w[INIT_FLAG]) return
  w[INIT_FLAG] = true
  const unlock = () => {
    const ac = sharedAudio.context()
    if (ac && ac.state !== 'running') void ac.resume().catch(() => {})
  }
  const onTgl = (e: Event) => {
    const el = (e.target as HTMLElement | null)?.closest?.('.tgl') as HTMLElement | null
    if (!el || el.classList.contains('busy')) return
    const was = el.classList.contains('on')
    setTimeout(() => {
      const now = el.classList.contains('on')
      if (now !== was) playUiSound(now ? 'on' : 'off')
    }, 30)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') onTgl(e)
  }
  // Нажатие любой кнопки — звук. Плитки рядов звучат сами (select), тумблеры — on/off, data-nosound молчит.
  const pressEl = (t: EventTarget | null) => {
    const el = (t as HTMLElement | null)?.closest?.('button, a[href], [role="button"], .btn, .seg, .nav-item') as HTMLElement | null
    if (!el || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return null
    if (el.closest('.tgl, [data-nosound], .hub-grid, .vz-grid, .ht, .omni-tile')) return null
    return el
  }
  const press = (el: HTMLElement) => {
    const m = el.getAttribute('data-sound')
    pressSound(m === 'back' ? 'back' : m === 'nav' ? 'nav' : 'press')
  }
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    mutedTill = 0
    const el = pressEl(e.target)
    if (el) press(el)
  }
  const onPressKey = (e: KeyboardEvent) => {
    if (e.repeat) return
    mutedTill = 0
    if (e.key !== 'Enter' && e.key !== ' ') return
    const t = e.target as HTMLElement | null
    if (!t || !/^(BUTTON|A)$/.test(t.tagName)) return
    const el = pressEl(t)
    if (el) press(el)
  }
  document.addEventListener('pointerdown', onDown, true)
  document.addEventListener('keydown', onPressKey, true)
  for (const end of ['pointerup', 'pointercancel', 'keyup']) document.addEventListener(end, pressDone, true)
  document.addEventListener('pointerdown', unlock, { capture: true, once: true })
  document.addEventListener('click', onTgl, true)
  document.addEventListener('keydown', onKey, true)
}
