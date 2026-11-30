import { useCallback, useEffect, useRef, useState } from 'react'
import { liveInterval } from '../../lib/liveInterval'
import { recallAttempt, rememberAttempt, retryDelaySec } from './retry'

const MIN_BUSY_MS = 700

export type RetryRun = () => unknown

export interface AutoRetry {
  left: number
  busy: boolean
  retry: () => void
}

export function useAutoRetry(onRetry: RetryRun, key?: string): AutoRetry {
  const attemptRef = useRef(-1)
  if (attemptRef.current < 0) attemptRef.current = recallAttempt(key)
  const [left, setLeft] = useState(() => retryDelaySec(attemptRef.current))
  const [busy, setBusy] = useState(false)
  const run = useRef(onRetry)
  run.current = onRetry
  const keyRef = useRef(key)
  keyRef.current = key
  const busyRef = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const retry = useCallback(() => {
    if (busyRef.current) return
    busyRef.current = true
    const next = attemptRef.current + 1
    rememberAttempt(keyRef.current, next)
    setBusy(true)
    const started = performance.now()
    void Promise.resolve()
      .then(() => run.current())
      .catch((e: unknown) => console.warn('[loadfail] retry did not load', e))
      .then(() => {
        window.setTimeout(
          () => {
            if (!alive.current) return
            attemptRef.current = next
            busyRef.current = false
            setLeft(retryDelaySec(next))
            setBusy(false)
          },
          Math.max(0, MIN_BUSY_MS - (performance.now() - started)),
        )
      })
  }, [])

  useEffect(() => {
    if (busy) return
    return liveInterval(() => setLeft((s) => s - 1), 1000)
  }, [busy])

  useEffect(() => {
    if (left <= 0 && !busyRef.current) retry()
  }, [left, retry])

  return { left: Math.max(0, left), busy, retry }
}
