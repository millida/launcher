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

const CRUNCH_GRAINS = 9
const CRUNCH_SPAN = 0.075
const CRUNCH_ATTACK = 0.007
const CRUNCH_DECAY = 0.035
const CRUNCH_VARY = 0.06

/** Pink, not white: the weight sits in the lows, so the crunch does not hiss. */
function pinkBuffer(ctx: Ctx, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    b0 = 0.99765 * b0 + w * 0.099046
    b1 = 0.963 * b1 + w * 0.2965164
    b2 = 0.57 * b2 + w * 1.0526913
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16
  }
  return buf
}

const spread = (v: number, part: number) => v * (1 + (Math.random() * 2 - 1) * part)

function lowpass(ctx: Ctx, hz: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = hz
  f.Q.value = 0.5
  return f
}

function snowGrain(ctx: Ctx, noise: AudioBuffer, at: number, peak: number, attack: number, decay: number, out: AudioNode) {
  const src = ctx.createBufferSource()
  src.buffer = noise
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(peak, at + attack)
  g.gain.setTargetAtTime(0, at + attack, decay / 3)
  src.connect(g).connect(out)
  src.start(at, Math.random() * 1.5, attack + decay * 2)
}

/** Мягкий хруст: зёрна розового шума наплывают друг на друга, полоса съезжает вниз, под ними тихий низ. */
function crunch(ctx: Ctx, noise: AudioBuffer, t: number, out: AudioNode) {
  const shift = spread(1, CRUNCH_VARY)
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 0.5
  band.frequency.setValueAtTime(1300 * shift, t)
  band.frequency.exponentialRampToValueAtTime(750 * shift, t + CRUNCH_SPAN + CRUNCH_DECAY)
  const level = ctx.createGain()
  level.gain.value = 0.66
  band.connect(lowpass(ctx, 3200)).connect(level)
  level.connect(lowpass(ctx, 5000)).connect(out)
  for (let k = 0; k < CRUNCH_GRAINS; k++) {
    const part = k / CRUNCH_GRAINS
    const at = t + CRUNCH_SPAN * part + Math.random() * (CRUNCH_SPAN / CRUNCH_GRAINS)
    const peak = spread(0.6, 0.4) * Math.sin(Math.PI * Math.min(1, part * 0.75 + 0.3))
    snowGrain(ctx, noise, at, peak, spread(CRUNCH_ATTACK, 0.3), spread(CRUNCH_DECAY, 0.3), band)
  }
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 260 * shift
  low.connect(level)
  snowGrain(ctx, noise, t, 0.25, 0.012, CRUNCH_SPAN + CRUNCH_DECAY, low)
}

let livePink: AudioBuffer | null = null

/** Хруст снега на клик, каждый раз немного иначе. */
export function playCrunch(level: number) {
  const ctx = live()
  if (!ctx || level <= 0) return
  livePink ??= pinkBuffer(ctx, 2)
  const out = ctx.createGain()
  out.gain.value = Math.min(1, level)
  out.connect(ctx.destination)
  crunch(ctx, livePink, ctx.currentTime + 0.005, out)
  sharedAudio.hold(500)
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
    const pink = pinkBuffer(ctx, 2)
    for (let c = 0; c < 6; c++) crunch(ctx, pink, 0.1 + c * 0.45, ctx.destination)
  }
  return ctx.startRendering()
}
