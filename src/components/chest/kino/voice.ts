import { sharedAudio } from '../../../lib/audioHub'
import { soundEnabled, soundVolume } from '../../../lib/sound'

/** Звуковая дорожка идеи: сцена говорит, что и когда прозвучало, здесь это играет. По тому же списку сводится запись. */
export interface Cue {
  t: number
  do: 'play' | 'quiet'
  f?: string
  gain?: number
  rate?: number
  from?: number
  pan?: number
  loop?: boolean
  ms?: number
}

export class Voice {
  readonly log: Cue[] = []
  private readonly buf = new Map<string, AudioBuffer>()
  private readonly live = new Set<{ s: AudioBufferSourceNode; g: GainNode }>()
  private out: GainNode | null = null
  readonly ready: Promise<unknown>
  constructor(files: readonly string[]) {
    const ac = sharedAudio.context()
    this.ready = Promise.all(
      files.map(async (f) => {
        try {
          const r = await fetch(`/sounds/chest/${f}.ogg`)
          if (r.ok && ac) this.buf.set(f, await ac.decodeAudioData(await r.arrayBuffer()))
        } catch {}
      }),
    )
    if (!ac) return
    sharedAudio.lease()
    const c = ac.createDynamicsCompressor()
    c.threshold.value = -11
    c.ratio.value = 3.5
    c.attack.value = 0.004
    c.release.value = 0.16
    this.out = ac.createGain()
    this.out.gain.value = Math.max(0.6, soundVolume() / 100)
    this.out.connect(c).connect(ac.destination)
  }
  play(t: number, f: string, gain = 1, { rate = 1, from = 0, pan = 0, loop = false } = {}) {
    this.log.push({ t: t * 1000, do: 'play', f, gain, rate, from, pan, ...(loop && { loop }) })
    const ac = sharedAudio.context(), b = this.buf.get(f)
    if (!ac || !b || !this.out || !soundEnabled()) return
    if (ac.state !== 'running') void ac.resume().catch(() => {})
    const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner()
    s.buffer = b
    s.playbackRate.value = rate
    s.loop = loop
    g.gain.value = gain
    p.pan.value = pan
    s.connect(g).connect(p).connect(this.out)
    const v = { s, g }
    this.live.add(v)
    s.onended = () => void this.live.delete(v)
    s.start(0, from)
  }
  /** Перед ударом должно стать совсем тихо. */
  quiet(t: number, ms: number) {
    this.log.push({ t: t * 1000, do: 'quiet', ms })
    const ac = sharedAudio.context()
    if (!ac) return
    for (const { s, g } of this.live) {
      g.gain.setValueAtTime(g.gain.value, ac.currentTime)
      g.gain.linearRampToValueAtTime(0, ac.currentTime + ms / 1000)
      s.stop(ac.currentTime + ms / 1000 + 0.02)
    }
  }
  clear() {
    this.quiet(0, 60)
    this.log.length = 0
  }
}
