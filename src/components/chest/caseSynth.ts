import { sharedAudio } from '../../lib/audioHub'
import { effectsEnabled, soundVolume } from '../../lib/sound'

/**
 * Свои звуки сундуков, которых нет среди образцов игры: гул огня, раскат грома, удар сердца, вдох темноты,
 * взмах крыла, бочка, барабан, звон стекла, порез. Это шум через фильтр и короткий тон — ни файлов, ни мелодии. Громкость и «выключено» — общие настройки звука.
 */
export type Own =
  | { t: 'fire' | 'gust' | 'scan'; k: number; ms: number }
  | { t: 'thunder' | 'beat' | 'drum' | 'glass' | 'slash' | 'poof' | 'pop'; k: number }
  | { t: 'heart' | 'scratch' | 'bells' }
  | { t: 'void'; ms: number; up: boolean }
export const OWN: ReadonlySet<string> = new Set<Own['t']>(['fire', 'gust', 'scan', 'thunder', 'beat', 'drum', 'glass', 'slash', 'poof', 'pop', 'heart', 'scratch', 'bells', 'void'])

let hiss: AudioBuffer | null = null
function noise(ac: AudioContext): AudioBuffer {
  if (hiss?.sampleRate === ac.sampleRate) return hiss
  hiss = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate)
  const d = hiss.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return hiss
}

/** Точки кривой: время от начала, с, и значение. */
type Curve = [number, number][]
const ride = (p: AudioParam, t: number, curve: Curve) => {
  p.setValueAtTime(curve[0]![1], t)
  for (const [at, v] of curve.slice(1)) p.linearRampToValueAtTime(v, t + at)
}

export function synth(s: Own): void {
  const vol = soundVolume() / 100
  if (!effectsEnabled() || vol <= 0) return
  const ac = sharedAudio.context()
  if (!ac || ac.state !== 'running') return void ac?.resume().catch(() => {})
  const t = ac.currentTime
  const end = (secs: number) => sharedAudio.hold(secs * 1000 + 50)
  const wind = (secs: number, type: BiquadFilterType, freq: Curve, gain: Curve, q = 0.7) => {
    const n = ac.createBufferSource()
    const f = ac.createBiquadFilter()
    const g = ac.createGain()
    n.buffer = noise(ac)
    n.loop = true
    f.type = type
    f.Q.value = q
    ride(f.frequency, t, freq)
    ride(g.gain, t, gain.map(([a, v]) => [a, v * vol]))
    n.connect(f).connect(g).connect(ac.destination)
    n.start(t, Math.random())
    n.stop(t + secs)
    end(secs)
  }
  const thump = (at: number, from: number, to: number, secs: number, gain: number, type: OscillatorType = 'sine') => {
    const o = ac.createOscillator()
    o.type = type
    const g = ac.createGain()
    o.frequency.setValueAtTime(from, t + at)
    o.frequency.exponentialRampToValueAtTime(to, t + at + secs)
    g.gain.setValueAtTime(gain * vol, t + at)
    g.gain.exponentialRampToValueAtTime(0.001, t + at + secs)
    o.connect(g).connect(ac.destination)
    o.start(t + at)
    o.stop(t + at + secs)
    end(at + secs)
  }
  /** Щелчок шума: удар палочки, коготь, искра. */
  const tick = (at: number, freq: number, secs: number, gain: number) => {
    const n = ac.createBufferSource()
    const f = ac.createBiquadFilter()
    const g = ac.createGain()
    n.buffer = noise(ac)
    f.type = 'bandpass'
    f.frequency.value = freq
    f.Q.value = 1.4
    g.gain.setValueAtTime(gain * vol, t + at)
    g.gain.exponentialRampToValueAtTime(0.001, t + at + secs)
    n.connect(f).connect(g).connect(ac.destination)
    n.start(t + at, Math.random())
    n.stop(t + at + secs)
    end(at + secs)
  }
  switch (s.t) {
    case 'gust': {
      const d = s.ms / 1000
      return wind(d, 'bandpass', [[0, 220], [d * 0.4, 700 + s.k * 700], [d, 180]], [[0, 0], [d * 0.35, 0.8 * s.k], [d, 0]], 0.9)
    }
    case 'scan': {
      const d = s.ms / 1000
      thump(0, 260, 1100 + s.k * 500, d, 0.07, 'sawtooth')
      return thump(d * 0.92, 1760, 1740, 0.12, 0.12, 'square')
    }
    case 'beat':
      thump(0, 150, 42, 0.24, 0.9 * s.k)
      return tick(0, 6500, 0.05, 0.3 * s.k)
    case 'drum':
      thump(0, 118, 62, 0.3, 0.9 * s.k)
      return tick(0, 420, 0.14, 0.7 * s.k)
    case 'glass':
      for (let i = 0; i < 5; i++) thump(i * 0.03 + Math.random() * 0.02, 1900 + Math.random() * 2600, 1800, 0.22 + Math.random() * 0.2, 0.1 * s.k)
      return tick(0, 5200, 0.09, 0.5 * s.k)
    case 'slash':
      wind(0.18, 'bandpass', [[0, 5200], [0.18, 1100]], [[0, 0], [0.03, 0.7 * s.k], [0.18, 0]], 1.2)
      return thump(0.04, 1850, 1700, 0.24, 0.07 * s.k, 'triangle')
    case 'poof':
      return wind(0.42, 'lowpass', [[0, 1300], [0.42, 180]], [[0, 0.9 * s.k], [0.42, 0]])
    case 'pop':
      return thump(0, 300 * s.k, 820 * s.k, 0.08, 0.28)
    case 'scratch':
      for (let i = 0; i < 3; i++) tick(i * 0.085, 2400 + i * 500, 0.06, 0.8)
      return
    case 'bells':
      for (let i = 0; i < 4; i++) thump(i * 0.07, [2093, 2637, 3136, 2637][i]!, [2093, 2637, 3136, 2637][i]! * 0.995, 0.3, 0.07)
      return tick(0, 7600, 0.05, 0.2)
    case 'fire': {
      const d = s.ms / 1000
      wind(d, 'bandpass', [[0, 300], [d * 0.18, 900 + s.k * 900], [d, 260]], [[0, 0], [d * 0.12, 0.5 * s.k], [d * 0.5, 0.26 * s.k], [d, 0]])
      wind(d, 'lowpass', [[0, 90], [d * 0.2, 220], [d, 70]], [[0, 0], [d * 0.1, 0.7 * s.k], [d, 0]])
      return
    }
    case 'thunder':
      wind(0.12, 'highpass', [[0, 1800], [0.12, 900]], [[0, 0.5 * s.k], [0.12, 0]])
      wind(1.1 * (0.5 + s.k), 'lowpass', [[0, 420], [0.25, 160], [1.1 * (0.5 + s.k), 60]], [[0, 0.9 * s.k], [0.2, 0.55 * s.k], [1.1 * (0.5 + s.k), 0]])
      return thump(0, 90, 34, 0.5, 0.7 * s.k)
    case 'heart':
      thump(0, 74, 38, 0.16, 0.9)
      return thump(0.17, 62, 34, 0.2, 0.65)
    case 'void': {
      const d = s.ms / 1000
      const rise: Curve = s.up ? [[0, 70], [d, 420]] : [[0, 700], [d, 60]]
      wind(d, 'bandpass', rise, s.up ? [[0, 0], [d * 0.8, 0.55], [d, 0]] : [[0, 0], [d * 0.9, 0.8], [d, 0]], 3)
      return thump(0, s.up ? 40 : 64, s.up ? 58 : 30, d, 0.35)
    }
  }
}
