// UI sounds. The core downloads the sound files from the Mojang assets and puts them on disk. The UI only plays them through Web Audio.
import { convertFileSrc, downloadUiSounds, uiSounds } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { writePref } from './prefs'
import { sharedAudio } from './audioHub'
import { initUiSound, uiSoundEnabled } from './uiSound'

export type SoundEvent =
  | 'click'
  | 'nav'
  | 'toggle'
  | 'open'
  | 'close'
  | 'notify'
  | 'success'
  | 'install'
  | 'achievement'
  | 'error'
  | 'delete'
  | 'login'
  | 'launch'
  | 'crash'
  | 'chest_hit'
  | 'chest_crack'
  | 'chest_open'
  | 'chest_card'
  | 'chest_rare'
  | 'chest_epic'
  | 'chest_gold'
  | 'case_burst'

const GAIN: Record<SoundEvent, number> = {
  click: 0.5,
  nav: 0.5,
  toggle: 0.45,
  open: 0.45,
  close: 0.45,
  notify: 0.75,
  success: 0.6,
  install: 0.55,
  achievement: 0.6,
  error: 0.6,
  delete: 0.5,
  login: 0.6,
  launch: 0.5,
  crash: 0.45,
  chest_hit: 0.7,
  chest_crack: 0.55,
  chest_open: 0.7,
  chest_card: 0.55,
  chest_rare: 0.6,
  chest_epic: 0.6,
  chest_gold: 0.6,
  case_burst: 0.7,
}

/**
 * Живой набор звуков (millida-ui-live, 16.12.2026): файлы лежат в бандле (public/sounds/ui), не в ассетах Mojang.
 * Играют без RATE/CLICK_STEPS: сдвиг высоты портит живые записи. Остальные события — по-старому, из Mojang.
 *
 *   событие  -> файл            событие  -> файл
 *   click    -> click           success  -> purchase
 *   nav      -> swoosh          install  -> purchase-alt
 *   toggle   -> toggle          launch   -> launch
 *   open     -> confirm         error    -> error
 *   close    -> back            login    -> confirm-alt
 *   notify   -> notify
 *
 * Без своих файлов: achievement, delete, crash, chest_*, case_burst.
 */
const BUNDLED: Partial<Record<SoundEvent, string>> = {
  click: 'click',
  nav: 'swoosh',
  toggle: 'toggle',
  open: 'confirm',
  close: 'back',
  notify: 'notify',
  success: 'purchase',
  install: 'purchase-alt',
  launch: 'launch',
  error: 'error',
  login: 'confirm-alt',
}
const bundledUrl = (name: string) => `${import.meta.env?.BASE_URL ?? '/'}sounds/ui/${name}.ogg`

// Старт лаунчера не ждёт звуков (штаб 16.12 12:25, «пустой экран 60 с»): на старте только адреса,
// скачивание и декодирование — по первому нажатию мыши или клавиши. До него звук, если понадобится, играет через <audio>.
let bundledDecoded = false
function decodeBundled() {
  if (bundledDecoded) return
  bundledDecoded = true
  const ac = audioCtx()
  if (!ac) return
  for (const ev of Object.keys(BUNDLED) as SoundEvent[]) {
    if (buffers.has(ev)) continue
    const src = bundledUrl(BUNDLED[ev]!)
    void fetch(src)
      .then((r) => r.arrayBuffer())
      .then((raw) => ac.decodeAudioData(raw))
      .then((buf) => void buffers.set(ev, buf))
      .catch(() => {})
  }
}

async function loadBundled() {
  for (const ev of Object.keys(BUNDLED) as SoundEvent[]) urls.set(ev, bundledUrl(BUNDLED[ev]!))
  if (typeof window === 'undefined' || bundledDecoded) return
  const first = () => {
    window.removeEventListener('pointerdown', first, true)
    window.removeEventListener('keydown', first, true)
    decodeBundled()
  }
  window.addEventListener('pointerdown', first, true)
  window.addEventListener('keydown', first, true)
}

const UI_EVENTS: SoundEvent[] = ['click', 'nav', 'toggle', 'open', 'close']

export type SoundMode = 'off' | 'notify' | 'all'

const MODE_KEY = 'm-sound-mode'

export function soundMode(): SoundMode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    if (v === 'off' || v === 'notify' || v === 'all') return v
    if (localStorage.getItem('m-sound') === '0') return 'off'
    if (localStorage.getItem('m-sound-ui') === '0') return 'notify'
    if (localStorage.getItem('m-sound') === '1') return 'all'
    return 'notify'
  } catch {
    return 'notify'
  }
}

export function setSoundMode(mode: SoundMode) {
  writePref(MODE_KEY, mode)
  try {
    localStorage.removeItem('m-sound')
    localStorage.removeItem('m-sound-ui')
  } catch {}
}

export function soundEnabled(): boolean {
  return soundMode() !== 'off'
}

export function uiClicksEnabled(): boolean {
  return soundMode() === 'all'
}

export function soundVolume(): number {
  try {
    const v = parseInt(localStorage.getItem('m-sound-vol') || '60', 10)
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 60
  } catch {
    return 60
  }
}

// Decoded into memory once: <audio> refetches through the asset protocol and drops rapid clicks.
const buffers = new Map<SoundEvent, AudioBuffer>()
const urls = new Map<SoundEvent, string>()
const audioCtx = (): AudioContext | null => sharedAudio.context()

// Autoplay policy only lets the first resume() through while a real gesture is
// being handled; after that the page is activated and the idle hub may suspend
// and resume the context freely, so the gesture hook has nothing left to do.
let unlocked = false

function unlockAudio() {
  if (unlocked) return
  const ac = audioCtx()
  if (!ac) return
  if (ac.state === 'running') {
    unlocked = true
    return
  }
  void ac
    .resume()
    .then(() => {
      if (ac.state === 'running') unlocked = true
    })
    .catch(() => {})
}

async function collect(list: { event: string; path: string }[]) {
  const ac = audioCtx()
  await Promise.all(
    list.map(async (f) => {
      const ev = f.event as SoundEvent
      if (!(ev in GAIN) || buffers.has(ev) || ev in BUNDLED) return
      const src = convertFileSrc(f.path)
      urls.set(ev, src)
      if (!ac) return
      try {
        const raw = await (await fetch(src)).arrayBuffer()
        buffers.set(ev, await ac.decodeAudioData(raw))
      } catch {}
    }),
  )
}

const lastAt: Partial<Record<SoundEvent, number>> = {}
const MIN_GAP: Partial<Record<SoundEvent, number>> = { click: 45, nav: 45, toggle: 45, open: 90, close: 90 }

const GESTURE_MS = 400
let gestureUntil = 0

const gestureBusy = () => performance.now() < gestureUntil

/// Only the primary button activates a control, so only it may sound and press
/// it: a right, middle or thumb click used to play the click and run the :active
/// animation for an action that never happened on release.
export function isPrimaryPress(e: { button: number; isPrimary: boolean }): boolean {
  return e.button === 0 && e.isPrimary
}

export function soundAllowed(ev: SoundEvent, mode: SoundMode, gestureActive: boolean): boolean {
  if (mode === 'off') return false
  if (!UI_EVENTS.includes(ev)) return true
  return mode === 'all' && !gestureActive
}

export function playSound(ev: SoundEvent) {
  if (UI_EVENTS.includes(ev) && uiSoundEnabled()) return // свои синтез-щелчки (uiSound.ts) заменяют клики из игры
  if (!soundAllowed(ev, soundMode(), gestureBusy())) return
  emit(ev)
}

/** Высота звука: одна нота нотного блока звучит разными ступенями. */
const RATE: Partial<Record<SoundEvent, number>> = { nav: 1.19, open: 1.335, close: 1, notify: 1.12, login: 1.26 }
/** Клики — по пентатонике по кругу: подряд складываются в мелодию, а не долбят одну ноту. */
const CLICK_STEPS = [1, 1.122, 1.26, 1.498, 1.682]
let clickStep = 0
/** Потолок длины: звуки короткие, хвост гасится плавно (владелец 24.09.2026). */
const MAX_S: Partial<Record<SoundEvent, number>> = {
  click: 0.22,
  nav: 0.22,
  toggle: 0.2,
  open: 0.32,
  close: 0.32,
  delete: 0.3,
  error: 0.4,
  notify: 0.6,
  login: 0.6,
  install: 0.7,
  success: 0.6,
}

const playMs = (buf: AudioBuffer, rate: number, max?: number): number =>
  Math.ceil(Math.min(max ?? Infinity, buf.duration / (rate > 0 ? rate : 1)) * 1000) + 50

function playBuffer(ac: AudioContext, ev: SoundEvent, level: number): boolean {
  const buf = buffers.get(ev)
  if (!buf) return false
  try {
    const node = ac.createBufferSource()
    const gain = ac.createGain()
    node.buffer = buf
    node.playbackRate.value = ev in BUNDLED ? 1 : ev === 'click' ? CLICK_STEPS[clickStep++ % CLICK_STEPS.length]! : RATE[ev] ?? 1
    gain.gain.value = level
    node.connect(gain)
    gain.connect(ac.destination)
    const max = MAX_S[ev]
    const t = ac.currentTime
    node.start()
    if (max) {
      gain.gain.setValueAtTime(level, t + max * 0.6)
      gain.gain.linearRampToValueAtTime(0, t + max)
      node.stop(t + max + 0.02)
    }
    sharedAudio.hold(playMs(buf, node.playbackRate.value, max))
    return true
  } catch {
    return false
  }
}

function playFile(ev: SoundEvent, level: number, onFail: () => void): boolean {
  const url = urls.get(ev)
  if (!url) return false
  try {
    // A fresh element per play so overlapping sounds do not cut each other off.
    const a = new Audio(url)
    a.volume = level
    void a.play().catch(onFail)
    return true
  } catch {
    return false
  }
}

/// Звуки — ТОЛЬКО из Minecraft (нотный блок, опыт; с 24.09.2026 — мелодичные) (приказ владельца 22.09.2026). Синтезированные
/// тоны-пищалки как запасной вариант убраны: чужой звук в интерфейсе слышно
/// сразу, лучше тишина. Нет файлов — молчим и качаем их при первой возможности.

/**
 * Сезонная подмена звука (новогодняя тема, components/festive/FestiveSound): вернула true — звук игры
 * не играет (вместо клика хрустит снег), иначе свой звук идёт поверх (колокольчик на награду).
 * Режим звука уже проверен до вызова, громкость — soundVolume().
 */
export type SoundHook = (ev: SoundEvent) => boolean
let hook: SoundHook | null = null
export const setSoundHook = (h: SoundHook | null) => (hook = h)

function emit(ev: SoundEvent) {
  const vol = soundVolume()
  if (vol <= 0) return
  const now = performance.now()
  const gap = MIN_GAP[ev] ?? 60
  if (lastAt[ev] && now - (lastAt[ev] as number) < gap) return
  lastAt[ev] = now
  if (hook?.(ev)) return

  const level = Math.max(0, Math.min(1, (vol / 100) * GAIN[ev]))
  const ac = audioCtx()

  if (ac && ac.state === 'running') {
    if (playBuffer(ac, ev, level)) return
    playFile(ev, level, () => {})
    return
  }

  if (ac && unlocked && buffers.has(ev)) {
    const fallback = () => void playFile(ev, level, () => {})
    void ac
      .resume()
      .then(() => {
        if (ac.state !== 'running' || !playBuffer(ac, ev, level)) fallback()
      })
      .catch(fallback)
    return
  }

  const resumeAndPlay = () => {
    if (!ac) return
    void ac
      .resume()
      .then(() => {
        if (ac.state !== 'running') return
        playBuffer(ac, ev, level)
      })
      .catch(() => {})
  }
  if (!playFile(ev, level, resumeAndPlay)) resumeAndPlay()
}

export const playNotifySound = () => playSound('notify')

/** Звук-образец с высотой (сундук: каждый удар выше). Уважает режим звука. */
export function playSample(ev: SoundEvent, rate = 1) {
  if (soundMode() === 'off') return
  const vol = soundVolume()
  if (vol <= 0) return
  if (hook?.(ev)) return
  const ac = audioCtx()
  const buf = buffers.get(ev)
  if (!ac || !buf) return
  try {
    if (ac.state !== 'running') void ac.resume()
    const node = ac.createBufferSource()
    const gain = ac.createGain()
    node.buffer = buf
    node.playbackRate.value = rate
    gain.gain.value = Math.max(0, Math.min(1, (vol / 100) * GAIN[ev]))
    node.connect(gain)
    gain.connect(ac.destination)
    node.start()
    sharedAudio.hold(playMs(buf, rate))
  } catch {}
}

async function load(force: boolean): Promise<number> {
  await loadBundled()
  if (!hasTauri()) return urls.size
  const have = await uiSounds().catch(() => [])
  if (have.length) await collect(have)
  if (!force && have.length >= Object.keys(GAIN).length) return ready()
  const full = await downloadUiSounds().catch(() => have)
  if (full.length) await collect(full)
  return ready()
}

const ready = () => urls.size

export const fetchSounds = () => load(true)

async function ensure(attempt: number) {
  const n = await load(false).catch(() => 0)
  if (n >= Object.keys(GAIN).length || attempt >= 3) return
  setTimeout(() => void ensure(attempt + 1), 20000 * (attempt + 1))
}

const INIT_FLAG = '__millidaSoundsInit'

function onGameStart() {
  playSound('launch')
}

function onDown(e: PointerEvent) {
  unlockAudio()
  const t = e.target as HTMLElement | null
  if (!t || typeof t.closest !== 'function') return
  const primary = isPrimaryPress(e)
  if (primary) gestureUntil = 0
  const el = t.closest('button, a[href], .tgl, .nav-item, [role="button"], [data-sound]') as HTMLElement | null
  if (!el) return
  if (!primary) {
    // Suppressing the compatibility mouse events is what keeps :active off the
    // control: nothing happens on release, so nothing may look pressed either.
    if (e.cancelable) e.preventDefault()
    return
  }
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return
  if (t.closest('[data-nosound]')) return
  if (!soundEnabled() || !uiClicksEnabled() || uiSoundEnabled()) return

  if (el.classList.contains('nav-item') && el.classList.contains('active')) return

  const marked = el.getAttribute('data-sound') as SoundEvent | null
  if (marked && marked in GAIN) emit(marked)
  else if (el.classList.contains('tgl')) emit('toggle')
  else if (el.classList.contains('nav-item') || el.classList.contains('side-collapse')) emit('nav')
  else emit('click')
  gestureUntil = performance.now() + GESTURE_MS
}

export function initSounds() {
  // The flag lives on window, not the module: dev HMR re-creates the module and listeners stack.
  const w = window as unknown as Record<string, boolean>
  if (w[INIT_FLAG]) return
  w[INIT_FLAG] = true
  void ensure(0)
  initUiSound()

  window.addEventListener('mc-started', onGameStart)

  // Delegated on the document, pointerdown only: playing on release would double every action.
  document.addEventListener('pointerdown', onDown, true)
  document.addEventListener('keydown', unlockAudio, true)
  window.addEventListener('focus', unlockAudio)

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', unlockAudio, true)
      window.removeEventListener('focus', unlockAudio)
      window.removeEventListener('mc-started', onGameStart)
      w[INIT_FLAG] = false
    })
  }
}
