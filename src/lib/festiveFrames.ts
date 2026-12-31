import { cancelBeat, requestBeat } from './beat'
import { backdropLive, onRenderGate } from './renderGate'
import { onStrain, strained } from './strain'

export function startFestiveFrames(draw: (time: number, seconds: number) => void): () => void {
  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  let raf = 0
  let last = 0
  const tick = (time: number) => {
    raf = requestBeat(tick)
    const seconds = last ? Math.min(0.05, (time - last) / 1000) : 0
    last = time
    draw(time, seconds)
  }
  const start = () => {
    if (raf || still || strained() || !backdropLive()) return
    last = 0
    raf = requestBeat(tick)
  }
  const stop = () => {
    cancelBeat(raf)
    raf = 0
  }
  const onResize = () => {
    if (!raf) draw(performance.now(), 0)
  }
  draw(performance.now(), 0)
  start()
  const offGate = onRenderGate(() => (backdropLive() ? start() : stop()))
  const offStrain = onStrain((on) => (on ? stop() : start()))
  window.addEventListener('resize', onResize)
  return () => {
    offGate()
    offStrain()
    stop()
    window.removeEventListener('resize', onResize)
  }
}
