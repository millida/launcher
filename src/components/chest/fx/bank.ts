import type { Rarity } from '../../../lib/rubies'
import { sharedAudio } from '../../../lib/audioHub'
import { soundEnabled, soundVolume } from '../../../lib/sound'
import { rarityRank } from '../../shop/rarity'
import { devVoice, type Hand } from '../caseSound'

/**
 * Звук сундука, который разбивает игрок. Каждый шаг — свой записанный слой (public/sounds/chest, как сделаны —
 * docs/CHEST-SOUND.md), всё в одном строе ре: нота удара растёт с цветом света и приходит в аккорд редкости.
 * Файлы раскодированы до первого удара. Громкость и «выключено» — общие настройки звука.
 */
const FILES = [
  'myth-fall', 'myth-land', 'myth-latch-1', 'myth-latch-2', 'myth-latch-3', 'myth-latch-4', 'myth-bolt-1', 'myth-bolt-2', 'myth-bolt-3', 'myth-bolt-4',
  'myth-snap-1', 'myth-snap-2', 'myth-snap-3', 'myth-snap-4', 'myth-last', 'strike-note', 'tension-loop', 'hush', 'drop', 'boom-1', 'boom-2', 'boom-3', 'boom-4',
  'chord-common', 'chord-uncommon', 'chord-rare', 'chord-epic', 'chord-legendary', 'chord-mythic', 'chord-relic', 'rise-epic', 'rise-legendary', 'rise-mythic', 'rise-relic',
  'sigh', 'coin-1', 'coin-2', 'coin-3', 'hero-jump', 'hero-grab', 'hero-thud',
] as const
type File = (typeof FILES)[number]

/** Полутоны от ре: ступени мажора, по одной на редкость. */
const NOTE: Record<Rarity, number> = { COMMON: -5, UNCOMMON: 0, RARE: 4, EPIC: 7, LEGENDARY: 12, MYTHIC: 16, RELIC: 19 }
/** Гул ожидания поднимается спокойнее, чем нота удара. */
const HUM: Record<Rarity, number> = { COMMON: 0, UNCOMMON: 0, RARE: 2, EPIC: 4, LEGENDARY: 7, MYTHIC: 9, RELIC: 12 }
const semi = (n: number) => 2 ** (n / 12)
/** Длина файла тишины: играет с середины, чтобы кончиться вместе с ней. */
const HUSH_S = 0.9
const RISE_S: Partial<Record<Rarity, number>> = { EPIC: 1.1, LEGENDARY: 1.7, MYTHIC: 2.2, RELIC: 2.6 }
/** За сколько до полного цвета вещи начинается её аккорд: развязка приходится ровно на цвет. */
export const CHORD_LEAD: Record<Rarity, number> = { COMMON: 0, UNCOMMON: 0, RARE: 0, EPIC: 240, LEGENDARY: 240, MYTHIC: 440, RELIC: 360 }
/** Сколько раскодированное живёт после закрытия, мс: «Открыть ещё» не грузит заново. */
const KEEP_MS = 120_000

const url = (name: string) => `${import.meta.env?.BASE_URL ?? '/'}sounds/chest/${name}.ogg`
const buffers = new Map<File, AudioBuffer>()
let loading: Promise<void> | null = null
let forget = 0

/** Раскодировать всё заранее. Чего нет — то молчит, сцена от звука не зависит. */
export function loadBank(): Promise<void> {
  window.clearTimeout(forget)
  return (loading ??= (async () => {
    const ac = sharedAudio.context()
    if (!ac) return
    await Promise.all(
      FILES.map(async (f) => {
        try {
          const r = await fetch(url(f))
          if (r.ok) buffers.set(f, await ac.decodeAudioData(await r.arrayBuffer()))
        } catch {}
      }),
    )
  })())
}

/** Только DEV: что и когда прозвучало — по этому списку сводится звук записи. */
interface Note {
  t: number
  do: string
  f?: string
  rate?: number
  gain?: number
  from?: number
  pan?: number
  ms?: number
  hz?: number
}
const log = (n: Omit<Note, 't'>) => {
  if (import.meta.env.DEV) ((window as unknown as { __cues?: Note[] }).__cues ??= []).push({ t: performance.now(), ...n })
}

interface Play {
  rate?: number
  gain?: number
  /** С какого места файла, с. */
  from?: number
  pan?: number
}

export class Bank {
  private readonly ac = sharedAudio.context()
  private readonly out: GainNode | null = null
  private readonly live = new Set<{ src: AudioBufferSourceNode; gain: GainNode }>()
  private hum: { src: AudioBufferSourceNode; gain: GainNode; tone: BiquadFilterNode } | null = null
  private readonly release = sharedAudio.lease()
  private coins = 0

  constructor() {
    void loadBank()
    if (!this.ac) return
    void this.ac.resume().catch(() => {})
    // Слои складываются громче единицы: компрессор склеивает их и держит потолок.
    const glue = this.ac.createDynamicsCompressor()
    glue.threshold.value = -11
    glue.knee.value = 8
    glue.ratio.value = 3.5
    glue.attack.value = 0.004
    glue.release.value = 0.16
    this.out = this.ac.createGain()
    this.out.gain.value = soundVolume() / 100
    this.out.connect(glue).connect(this.ac.destination)
  }

  private get on() {
    return soundEnabled() && !(import.meta.env.DEV && devVoice.mute)
  }

  private play(f: File, { rate = 1, gain = 1, from = 0, pan = 0 }: Play = {}) {
    log({ do: 'play', f, rate, gain, from, pan })
    const { ac, out } = this
    const buf = buffers.get(f)
    if (!ac || !out || !buf || !this.on || from >= buf.duration) return
    const src = ac.createBufferSource()
    const g = ac.createGain()
    src.buffer = buf
    src.playbackRate.value = rate
    g.gain.value = gain
    src.connect(g)
    if (pan) {
      const side = ac.createStereoPanner()
      side.pan.value = pan
      g.connect(side).connect(out)
    } else g.connect(out)
    const voice = { src, gain: g }
    this.live.add(voice)
    src.onended = () => void this.live.delete(voice)
    src.start(0, from)
  }

  /** Всё, что ещё звучит, уходит за ms: перед взрывом должно стать тихо. */
  private quiet(ms: number) {
    log({ do: 'quiet', ms })
    if (!this.ac) return
    const t = this.ac.currentTime
    for (const { src, gain } of this.live) {
      gain.gain.setValueAtTime(gain.gain.value, t)
      gain.gain.linearRampToValueAtTime(0, t + ms / 1000)
      src.stop(t + ms / 1000 + 0.01)
    }
  }

  /** Гул ожидания: заводится с первым ударом, с каждым выше, громче и ярче. */
  private raise(rarity: Rarity, i: number) {
    const rate = semi(HUM[rarity])
    const gain = 0.13 + i * 0.08
    const hz = 260 * 2 ** (i * 0.9)
    log({ do: 'hum', rate, gain, hz })
    const { ac, out } = this
    const buf = buffers.get('tension-loop')
    if (!ac || !out || !buf || !this.on) return
    const t = ac.currentTime
    if (!this.hum) {
      const src = ac.createBufferSource()
      const g = ac.createGain()
      const tone = ac.createBiquadFilter()
      src.buffer = buf
      src.loop = true
      tone.type = 'lowpass'
      tone.frequency.value = 180
      g.gain.value = 0
      src.connect(tone).connect(g).connect(out)
      src.start()
      this.hum = { src, gain: g, tone }
    }
    const h = this.hum
    h.src.playbackRate.setTargetAtTime(rate, t, 0.05)
    h.gain.gain.setTargetAtTime(gain, t, 0.12)
    h.tone.frequency.setTargetAtTime(hz, t, 0.12)
  }

  private drop(ms: number) {
    log({ do: 'unhum', ms })
    const h = this.hum
    this.hum = null
    if (!h || !this.ac) return
    const t = this.ac.currentTime
    h.tone.frequency.setTargetAtTime(90, t, ms / 3000)
    h.gain.gain.setTargetAtTime(0, t, ms / 3000)
    h.src.stop(t + ms / 1000 + 0.2)
  }

  cue(s: Hand) {
    switch (s.t) {
      case 'fall':
        return this.play('myth-fall', { rate: 470 / Math.max(120, s.ms), gain: 0.8 })
      case 'land':
        return this.play('myth-land', { gain: 0.8 })
      case 'latch':
        return this.play(('myth-latch-' + (s.i + 1)) as File, { gain: 0.6 })
      case 'snap':
        return this.play(('myth-snap-' + (s.i + 1)) as File, { gain: 0.6 })
      case 'bolt':
        this.play(('myth-bolt-' + Math.min(4, s.i + 1)) as File, { gain: 0.58 + s.i * 0.09, rate: 0.97 + Math.random() * 0.06 })
        this.play('strike-note', { gain: 0.42 + s.i * 0.08, rate: semi(NOTE[s.rarity]) })
        return s.i === s.of - 1 ? undefined : this.raise(s.rarity, s.i)
      case 'last':
        return this.play('myth-last', { gain: 0.62 })
      case 'hush':
        this.drop(140)
        this.quiet(Math.min(240, s.ms * 0.5))
        return this.play('hush', { from: Math.max(0, HUSH_S - s.ms / 1000), gain: 0.3 + s.rank * 0.025 })
      case 'drop':
        this.drop(60)
        return this.play('drop', { gain: 0.5, rate: 140 / Math.max(60, s.ms) })
      case 'boom':
        this.drop(20)
        return this.play((['boom-1', 'boom-1', 'boom-2', 'boom-2', 'boom-3', 'boom-4', 'boom-4'] as const)[s.rank]!, { gain: 1 })
      case 'rise': {
        const len = RISE_S[s.rarity]
        return len ? this.play(('rise-' + s.rarity.toLowerCase()) as File, { from: Math.max(0, len - s.ms / 1000), gain: 0.52 }) : undefined
      }
      case 'chord':
        this.play(('chord-' + s.rarity.toLowerCase()) as File, { gain: 0.95 })
        return rarityRank(s.rarity) >= rarityRank('RARE') ? this.play('sigh', { gain: 0.5 }) : undefined
      case 'gem': {
        const k = this.coins++
        return this.play((['coin-1', 'coin-2', 'coin-3'] as const)[k % 3]!, { gain: 0.26, rate: 0.92 + ((k * 7) % 5) * 0.06, pan: ((k * 5) % 7) / 3.5 - 0.86 })
      }
      case 'jump':
        return this.play('hero-jump', { gain: 0.7 })
      case 'grab':
        return this.play('hero-grab', { gain: 0.8 })
      case 'thud':
        return this.play('hero-thud', { gain: 0.8 })
    }
  }

  /** Окно закрыто: хвост аккорда доживает, петля — нет. */
  dispose() {
    this.drop(120)
    this.quiet(600)
    this.release()
    window.clearTimeout(forget)
    forget = window.setTimeout(() => {
      buffers.clear()
      loading = null
    }, KEEP_MS)
  }
}
