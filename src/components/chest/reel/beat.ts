import { mix } from './sound'

/**
 * Sounds the hand and the prize make, over the recorded track of the film: a blow, a step of the light, the breath before the burst,
 * the wait for the shadow, a motif of each rarity. All of it is put together on the spot from tones and one second of noise that
 * lies in memory from the start: a blow must sound in the same instant, and there is nothing to download for it.
 */
const semi = (n: number) => 2 ** (n / 12)
/** The motif of the rarity, half tones from A4. The dearer, the longer and the higher. */
const MOTIF: readonly (readonly number[])[] = [
  [-5, -2],
  [3, 7, 10],
  [3, 7, 10, 15],
  [0, 3, 7, 12, 15],
  [3, 7, 10, 15, 19, 22],
  [5, 8, 12, 17, 20, 24, 29],
  [5, 9, 12, 17, 21, 24, 29],
]
const STEP_S = [0.13, 0.1, 0.09, 0.085, 0.08, 0.075, 0.075]

let hiss: AudioBuffer | null = null
function noise(ac: AudioContext): AudioBuffer {
  if (hiss?.sampleRate === ac.sampleRate) return hiss
  hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
  const d = hiss.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return hiss
}

export class Beat {
  private bus: GainNode
  private readonly end: DynamicsCompressorNode
  private wait: { stop: () => void } | null = null
  constructor(private readonly ac: AudioContext, private readonly volume: number) {
    noise(ac)
    const c = (this.end = ac.createDynamicsCompressor())
    // The first instant of a blow goes through untouched: that is what the hand feels.
    c.threshold.value = -5
    c.ratio.value = 3
    c.attack.value = 0.008
    c.release.value = 0.12
    c.connect(mix(ac))
    this.bus = this.open()
  }
  private open(): GainNode {
    const g = this.ac.createGain()
    g.gain.value = this.volume
    g.connect(this.end)
    return g
  }
  /** One note: from `f0` to `f1` in `s` seconds, `at` seconds from now. */
  private tone(type: OscillatorType, f0: number, f1: number, at: number, s: number, gain: number, attack = 0.002) {
    const a = this.ac, t = a.currentTime + at, o = a.createOscillator(), g = a.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + s)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0008, t + s)
    o.connect(g).connect(this.bus)
    o.onended = () => g.disconnect()
    o.start(t)
    o.stop(t + s + 0.02)
  }
  private rush(type: BiquadFilterType, f0: number, f1: number, at: number, s: number, gain: number, q = 1, attack = 0.002) {
    const a = this.ac, t = a.currentTime + at, n = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain()
    n.buffer = noise(a)
    n.loop = true
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(f1, t + s)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0008, t + s)
    n.connect(f).connect(g).connect(this.bus)
    n.onended = () => g.disconnect()
    n.start(t, Math.random() * 0.8)
    n.stop(t + s + 0.02)
  }
  private bell(f: number, at: number, s: number, gain: number) {
    this.tone('sine', f, f, at, s, gain)
    this.tone('sine', f * 2.756, f * 2.756, at, s * 0.45, gain * 0.32)
    this.tone('triangle', f * 2, f * 2, at, s * 0.6, gain * 0.22)
  }
  /** The chest has landed before the player. */
  land() {
    this.tone('sine', 96, 34, 0, 0.3, 1.3)
    this.rush('lowpass', 900, 120, 0, 0.16, 0.6)
  }
  /** A knock from inside, quiet. */
  stir() {
    this.tone('sine', 120, 58, 0, 0.09, 0.4)
    this.rush('bandpass', 900, 500, 0, 0.04, 0.22, 1.4)
  }
  /** `n` — which blow, `k` 0…1 — how far it all has gone. Each one half a tone higher and a little louder. */
  blow(n: number, k: number) {
    const r = semi(n), loud = 1.15 + k * 0.65
    this.tone('sine', 168 * Math.sqrt(r), 44, 0, 0.17, 0.85 * loud)
    this.rush('bandpass', 1500 * r, 700, 0, 0.055, 0.85 * loud, 1.6)
    this.tone('triangle', 247 * r, 233 * r, 0, 0.11, 0.42 * loud)
    this.tone('square', 494 * r, 494 * r, 0.004, 0.09, 0.07 * loud)
    if (k > 0.55) this.rush('highpass', 4200, 7000, 0.01, 0.12, 0.16 * k)
  }
  /** The light took a step up. */
  jump(level: number) {
    const f = 440 * semi(level * 2 - 2)
    ;[0, 4, 7, 12].forEach((n, i) => (this.bell(f * semi(n), i * 0.045, 0.42, 0.2), this.tone('square', f * semi(n), f * semi(n), i * 0.045, 0.08, 0.05)))
    this.tone('sine', 82, 38, 0, 0.36, 0.8)
    this.rush('highpass', 3000, 9000, 0, 0.42, 0.26, 0.7, 0.03)
  }
  /** It rose and fell back. */
  miss() {
    this.tone('triangle', 392, 349, 0.05, 0.12, 0.17)
    this.tone('triangle', 330, 262, 0.15, 0.17, 0.15)
  }
  /** Not a sound, at once. */
  silence() {
    this.quiet()
    const old = this.bus, t = this.ac.currentTime
    old.gain.setValueAtTime(old.gain.value, t)
    old.gain.linearRampToValueAtTime(0, t + 0.006)
    setTimeout(() => old.disconnect(), 60)
    this.bus = this.open()
  }
  burst(level: number) {
    this.tone('sine', 74, 26, 0, 0.9, 1)
    this.rush('lowpass', 5200, 160, 0, 0.7, 0.9, 0.6)
    this.rush('highpass', 2600, 8200, 0.02, 0.9, 0.2, 0.6)
    this.bell(440 * semi(level * 2 - 7), 0.02, 0.9, 0.16)
  }
  /** The shadow turns: a hum that grows, a heart, a tinkle on every turn. `rings` — seconds of the turns, `stop` — the false stop, from and to. */
  hold(s: number, rings: readonly number[], stop: readonly [number, number] | null) {
    this.quiet()
    const a = this.ac, t = a.currentTime, f = a.createBiquadFilter(), g = a.createGain(), all: OscillatorNode[] = []
    f.type = 'lowpass'
    f.Q.value = 3
    f.frequency.setValueAtTime(110, t)
    f.frequency.exponentialRampToValueAtTime(1400, t + s)
    g.gain.setValueAtTime(0.0001, t)
    if (stop) {
      g.gain.linearRampToValueAtTime(0.1, t + stop[0] - 0.02)
      g.gain.linearRampToValueAtTime(0.004, t + stop[0] + 0.03)
      g.gain.setValueAtTime(0.004, t + stop[1])
      g.gain.linearRampToValueAtTime(0.13, t + stop[1] + 0.05)
    }
    g.gain.linearRampToValueAtTime(0.2, t + s)
    for (const [hz, up] of [[55, 1.5], [55.6, 1.5], [82.6, 1.5], [110, 2]] as const) {
      const o = a.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(hz, t)
      o.frequency.exponentialRampToValueAtTime(hz * up, t + s)
      o.connect(f)
      o.start(t)
      all.push(o)
    }
    f.connect(g).connect(this.bus)
    // The heart hurries towards the end and misses the beats of the false stop.
    for (let at = 0.06, gap = 0.62; at < s - 0.1; at += gap, gap = Math.max(0.34, gap * 0.86)) if (!stop || at < stop[0] - 0.05 || at > stop[1]) this.tone('sine', 66, 40, at, 0.13, 0.62), this.tone('sine', 58, 36, at + 0.13, 0.15, 0.42)
    rings.forEach((at, i) => this.bell(1568 * semi(i * 2), at, 0.4, 0.075))
    const voices = this.bus
    this.wait = {
      stop: () => {
        const now = a.currentTime
        g.gain.cancelScheduledValues(now)
        g.gain.setValueAtTime(g.gain.value, now)
        g.gain.linearRampToValueAtTime(0, now + 0.03)
        all.forEach((o) => o.stop(now + 0.05))
        // Beats and tinkles that were still to come belong to the wait: they go with it.
        if (voices === this.bus) (this.bus = this.open()), voices.gain.setValueAtTime(voices.gain.value, now), voices.gain.linearRampToValueAtTime(0, now + 0.04), setTimeout(() => voices.disconnect(), 120)
      },
    }
  }
  private quiet() {
    this.wait?.stop()
    this.wait = null
  }
  /** The thing is in colour: its rarity sings. */
  motif(level: number) {
    this.quiet()
    const notes = MOTIF[level]!, step = STEP_S[level]!, last = (notes.length - 1) * step
    this.rush('highpass', 5000, 9500, 0, 0.35, 0.22, 0.7)
    this.tone('sine', 120, 45, 0, 0.28, 0.6)
    notes.forEach((n, i) => (this.bell(440 * semi(n), i * step, i === notes.length - 1 ? 0.7 + level * 0.18 : 0.34, 0.27), this.tone('triangle', 220 * semi(n), 220 * semi(n), i * step, 0.2, 0.17)))
    if (level >= 3) for (const n of [0, 4, 7]) this.tone('triangle', 220 * semi(notes[0]! + n), 220 * semi(notes[0]! + n), last, 1.1 + level * 0.12, 0.14, 0.02)
    if (level >= 5) for (let i = 0; i < 6; i++) this.bell(1760 * semi([0, 4, 7, 12, 16, 19][i]!), last + 0.12 + i * 0.05, 0.5, 0.06)
  }
  coins(n: number) {
    for (let i = 0; i < Math.min(7, Math.max(2, n)); i++) this.bell(2093 * semi([0, 4, 7, 4, 9, 7, 12][i]!), i * 0.07, 0.26, 0.24)
  }
  /** The thing flies to the hero, and he has it on. */
  fly() {
    this.rush('bandpass', 420, 2600, 0, 0.36, 0.4, 0.9, 0.12)
  }
  worn(level: number) {
    this.tone('sine', 150, 52, 0, 0.2, 0.7)
    this.rush('bandpass', 2400, 900, 0, 0.09, 0.5, 1.2)
    ;[0, 4, 7, 12].forEach((n) => this.bell(523 * semi(level + n), 0.02, 0.55, 0.075))
  }
  dispose() {
    this.quiet()
    const b = this.bus, t = this.ac.currentTime
    b.gain.setValueAtTime(b.gain.value, t)
    b.gain.linearRampToValueAtTime(0, t + 0.12)
    setTimeout(() => (b.disconnect(), this.end.disconnect()), 300)
  }
}
