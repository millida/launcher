import { useLayoutEffect, useRef } from 'react'
import { bus } from './bus'

/** Шапка страницы: плитка, по которой нажали, раскрывается в неё, а при закрытии она складывается обратно. */
export function usePageHead<T extends HTMLElement = HTMLElement>(open = true) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !el) return
    bus.land?.(el)
    return () => bus.fold?.(el)
  }, [open])
  return ref
}
