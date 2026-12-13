import { useLayoutEffect, useRef, type RefObject } from 'react'
import { FIT_MIN_PX, fitText } from './fitText'

export function useFitText<T extends HTMLElement>(text: string, minPx = FIT_MIN_PX): RefObject<T | null> {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    fitText(el, minPx)
    let alive = true
    void document.fonts?.ready.then(() => {
      if (alive && ref.current) fitText(ref.current, minPx)
    })
    return () => {
      alive = false
    }
  }, [text, minPx])
  return ref
}
