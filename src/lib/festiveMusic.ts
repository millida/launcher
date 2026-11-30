/**
 * Музыка новогоднего лобби: 8-bit попурри «Jingle Bells» + «We Wish You a Merry Christmas» (свой рендер, scripts/render-festive-chip.mjs, docs/FESTIVE-MUSIC.md),
 * OGG в public/music. Обычный <audio> с петлёй — без декодирования в память и без синтеза.
 * Файл не грузится, пока музыка не нужна (preload=none); играет только после жеста.
 */

export const MUSIC_SRC = '/music/chip-christmas.ogg'

export interface MusicPlayer {
  /** Загрузить начало заранее, до первого жеста: музыка вступит сразу. */
  prepare(): void
  /** Играть или молчать; переходы — плавные. */
  set(on: boolean, volume: number): void
  dispose(): void
  state(): { want: boolean; volume: number; playing: boolean }
}

const FADE_IN = 2200
const FADE_OUT = 700

export function createMusicPlayer(): MusicPlayer {
  let el: HTMLAudioElement | null = null
  let want = false
  let vol = 0
  let ramp = 0
  let level = 0

  const audio = () => {
    if (el || typeof Audio === 'undefined') return el
    el = new Audio(MUSIC_SRC)
    el.loop = true
    el.preload = 'none'
    el.volume = 0
    return el
  }

  /** Громкость идёт к цели за `ms`: линейно, шагами по таймеру. */
  const fadeTo = (target: number, ms: number, done?: () => void) => {
    const a = el
    if (!a) return
    clearInterval(ramp)
    const from = level
    const t0 = performance.now()
    ramp = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms)
      level = from + (target - from) * k
      a.volume = Math.max(0, Math.min(1, level))
      if (k >= 1) {
        clearInterval(ramp)
        done?.()
      }
    }, 50)
  }

  const apply = () => {
    if (want && vol > 0) {
      const a = audio()
      if (!a) return
      if (a.paused) void a.play().catch(() => {})
      fadeTo(vol, FADE_IN)
    } else if (el && !el.paused) {
      const a = el
      fadeTo(0, FADE_OUT, () => {
        if (!want || vol <= 0) a.pause()
      })
    }
  }

  return {
    prepare() {
      const a = audio()
      if (a && a.preload !== 'auto') {
        a.preload = 'auto'
        a.load()
      }
    },
    set(on, volume) {
      const changed = want !== on || vol !== volume
      want = on
      vol = volume
      if (changed) apply()
    },
    dispose() {
      want = false
      clearInterval(ramp)
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
        el = null
      }
    },
    state: () => ({ want, volume: vol, playing: !!el && !el.paused }),
  }
}
