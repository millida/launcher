import { sharedAudio } from './audioHub'

/**
 * Звуки новогодней темы, синтез WebAudio: колокольчик на награды и открытие сундука,
 * мягкий хруст снега на клики. Музыка лобби — готовая запись (lib/festiveMusic).
 */

type Ctx = BaseAudioContext

function env(ctx: Ctx, at: number, peak: number, attack: number, decay: number, out: AudioNode): GainNode {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  g.connect(out)
  return g
}

function osc(ctx: Ctx, type: OscillatorType, f: number, at: number, until: number, out: AudioNode, detune = 0) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, at)
  if (detune) o.detune.setValueAtTime(detune, at)
  o.connect(out)
  o.start(at)
  o.stop(until)
}

/** Колокол: негармоничные партиалы с разным затуханием. */
const BELL_PARTIALS: [number, number, number][] = [
  [1, 1, 1.6],
  [2.0, 0.55, 1.0],
  [2.76, 0.38, 0.7],
  [5.4, 0.22, 0.38],
  [8.93, 0.1, 0.22],
]

function bellTone(ctx: Ctx, f: number, at: number, vel: number, out: AudioNode, length = 1) {
  for (const [k, a, d] of BELL_PARTIALS) osc(ctx, 'sine', f * k, at, at + d * length + 0.05, env(ctx, at, 0.16 * a * vel, 0.002, d * length, out))
}

function noiseBuffer(ctx: Ctx, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  let seed = 7
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    d[i] = (seed / 0x3fffffff - 1) * 0.9
  }
  return buf
}

/** Бубенцы саней: три коротких щелчка высокого шума подряд. */
function bellBand(ctx: Ctx, out: AudioNode): BiquadFilterNode {
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 7600
  bp.Q.value = 1.4
  bp.connect(out)
  return bp
}

/** Бубенцы: `band` — общий полосовой фильтр (bellBand), один на все удары. */
function jingle(ctx: Ctx, noise: AudioBuffer, at: number, vel: number, band: AudioNode) {
  const hp = band
  for (let k = 0; k < 3; k++) {
    const t = at + k * 0.012
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.connect(env(ctx, t, 0.22 * vel * (1 - k * 0.25), 0.001, 0.05 + k * 0.02, hp))
    src.start(t, (at * 7.3 + k * 0.11) % 0.8, 0.12)
  }
}

// ---------- Звуки интерфейса ----------

function live(): AudioContext | null {
  const ctx = sharedAudio.context()
  if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
}

let liveNoise: AudioBuffer | null = null

/** «Дзинь-дзинь»: два колокольчика терцией и россыпь бубенцов — награда, сундук. */
export function playBell(level: number, big = false) {
  const ctx = live()
  if (!ctx || level <= 0) return
  const out = ctx.createGain()
  out.gain.value = Math.min(1, level) * 0.9
  out.connect(ctx.destination)
  const t = ctx.currentTime + 0.01
  bellTone(ctx, 1567.98, t, 1, out, 0.9)
  bellTone(ctx, 1975.53, t + 0.11, 0.8, out, 1.1)
  if (big) bellTone(ctx, 2349.32, t + 0.22, 0.7, out, 1.3)
  liveNoise ??= noiseBuffer(ctx, 1)
  const band = bellBand(ctx, out)
  for (let k = 0; k < (big ? 6 : 3); k++) jingle(ctx, liveNoise, t + 0.05 + k * 0.07, 0.5 - k * 0.05, band)
  sharedAudio.hold(1800)
}

/** Хруст снега: несколько коротких зёрен полосового шума за 70 мс, каждый раз немного иначе. */
export function playCrunch(level: number) {
  const ctx = live()
  if (!ctx || level <= 0) return
  liveNoise ??= noiseBuffer(ctx, 1)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 1500 + Math.random() * 1300
  bp.Q.value = 0.8
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 500
  const out = ctx.createGain()
  out.gain.value = Math.min(1, level) * 0.75
  bp.connect(hp).connect(out).connect(ctx.destination)
  const t = ctx.currentTime + 0.005
  const grains = 4 + Math.floor(Math.random() * 3)
  let at = t
  for (let k = 0; k < grains; k++) {
    const src = ctx.createBufferSource()
    src.buffer = liveNoise
    const peak = (0.5 + Math.random() * 0.5) * (1 - k / (grains + 1))
    src.connect(env(ctx, at, peak, 0.002, 0.012 + Math.random() * 0.018, bp))
    src.start(at, Math.random() * 0.8, 0.05)
    at += 0.008 + Math.random() * 0.016
  }
  sharedAudio.hold(200)
}

/** Звуки интерфейса в офлайн-буфер — только для демо-записи в DEV. */
export async function renderSfxDemo(kind: 'bell' | 'crunch', rate = 44100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, rate * 3, rate)
  const noise = noiseBuffer(ctx, 1)
  if (kind === 'bell') {
    bellTone(ctx, 1567.98, 0.05, 1, ctx.destination, 0.9)
    bellTone(ctx, 1975.53, 0.16, 0.8, ctx.destination, 1.1)
    bellTone(ctx, 2349.32, 0.27, 0.7, ctx.destination, 1.3)
    const band = bellBand(ctx, ctx.destination)
    for (let k = 0; k < 6; k++) jingle(ctx, noise, 0.1 + k * 0.07, 0.5 - k * 0.05, band)
  } else {
    for (let c = 0; c < 6; c++) {
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1500 + ((c * 431) % 1300)
      bp.Q.value = 0.8
      const g = ctx.createGain()
      g.gain.value = 0.55
      bp.connect(g).connect(ctx.destination)
      let at = 0.1 + c * 0.45
      for (let k = 0; k < 5; k++) {
        const src = ctx.createBufferSource()
        src.buffer = noise
        src.connect(env(ctx, at, 0.8 * (1 - k / 6), 0.002, 0.012 + ((k * 7) % 5) * 0.004, bp))
        src.start(at, (c * 0.13 + k * 0.07) % 0.8, 0.05)
        at += 0.008 + ((k * 3 + c) % 4) * 0.004
      }
    }
  }
  return ctx.startRendering()
}
