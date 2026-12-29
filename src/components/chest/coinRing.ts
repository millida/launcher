import { sharedAudio } from '../../lib/audioHub'
import { effectsEnabled, soundVolume } from '../../lib/sound'

const FILES = ['coin-1', 'coin-2', 'coin-3'].map((n) => `/sounds/chest/${n}.ogg`)
/** Чаще звенеть незачем: полсотни монет за секунду сливаются в шум. */
const GAP_MS = 55
let bufs: Promise<AudioBuffer[]> | null = null
let last = 0

const load = (ac: AudioContext) =>
  (bufs ??= Promise.all(FILES.map(async (f) => ac.decodeAudioData(await (await fetch(f)).arrayBuffer()))).catch(() => ((bufs = null), [])))

/** Файлы — заранее, пока идёт ролик: первая монета звенит в тот же миг, когда упала. */
export function warmCoins(): void {
  const ac = effectsEnabled() ? sharedAudio.context() : null
  if (ac) void load(ac)
}
/** Монета стукнулась о землю: чем позже упала, тем тише. */
export async function ringCoin(n: number, of: number): Promise<void> {
  const vol = soundVolume() / 100
  const now = performance.now()
  if (!effectsEnabled() || vol <= 0 || now - last < GAP_MS) return
  last = now
  const ac = sharedAudio.context()
  if (!ac || ac.state !== 'running') return void ac?.resume().catch(() => {})
  const all = await load(ac)
  if (!all.length) return
  const node = ac.createBufferSource()
  const gain = ac.createGain()
  node.buffer = all[n % all.length]!
  node.playbackRate.value = 0.94 + Math.random() * 0.14
  gain.gain.value = vol * (0.5 - 0.25 * (n / Math.max(1, of)))
  node.connect(gain).connect(ac.destination)
  node.start()
  sharedAudio.hold(node.buffer.duration * 1000 + 50)
}
