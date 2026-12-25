import { useEffect, useRef } from 'react'
import { isRealtimeLive, onRealtime, onRealtimeLiveChange } from './realtime'
import { realtimePaceMs, type RealtimeTopic } from './realtimePace'
import { onRenderGate, windowPace } from './renderGate'
import { pollWait } from './pollWait'

interface Options {
  /** Пауза, пока окна не видно; 0 — не спрашивать вовсе, до возвращения. */
  hiddenMs?: number
  enabled?: boolean
  immediate?: boolean
  /** A server poke of this topic refreshes at once, and while the socket is live the timer stops. */
  realtime?: RealtimeTopic
}

/** Окна не видно: свёрнуто, поверх идёт игра или человек давно в другом окне. */
const unseen = () => document.hidden || windowPace() === 'away'

export function usePolling(fn: () => void, ms: number, opts: Options = {}) {
  const { hiddenMs = ms * 4, enabled = true, immediate = true, realtime } = opts
  const saved = useRef(fn)
  saved.current = fn

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    /** О возвращении говорят двое (браузер и выключатель окна), спрашиваем один раз. */
    let backAt = 0

    const pace = () => realtimePaceMs(!!realtime && isRealtimeLive(), ms)
    const delay = () => pollWait(pace(), unseen(), hiddenMs)
    const arm = (wait: number | null) => {
      clearTimeout(timer)
      timer = wait === null ? undefined : setTimeout(tick, wait)
    }

    const tick = () => {
      if (stopped) return
      if (!unseen() || hiddenMs > 0) saved.current()
      arm(delay())
    }

    const onVisible = () => {
      if (stopped || unseen() || pace() === null || Date.now() - backAt < 1000) return
      backAt = Date.now()
      saved.current()
      arm(pace())
    }
    // Окно ожило: спрашиваем сразу, только если опрос стоял. Каждый возврат фокуса сам по себе не повод для запроса.
    const onGate = () => {
      if (timer === undefined) onVisible()
    }

    const rearm = () => {
      if (stopped) return
      arm(delay())
    }

    const onPoke = () => {
      if (stopped) return
      saved.current()
      arm(delay())
    }

    if (immediate) saved.current()
    arm(delay())
    document.addEventListener('visibilitychange', onVisible)
    const offGate = onRenderGate(onGate)
    const offPoke = realtime ? onRealtime(realtime, onPoke) : () => {}
    const offLive = realtime ? onRealtimeLiveChange(rearm) : () => {}
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      offGate()
      offPoke()
      offLive()
    }
  }, [ms, hiddenMs, enabled, immediate, realtime])
}
