import { useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'

/** Открытые страницы снизу вверх: сервер могли открыть со страницы сборки, и под ним она остаётся. Фон у всех один — волна (motion/backdrop.ts). */
const usePages = create<{ order: object[] }>(() => ({ order: [] }))

const publish = (order: object[]) => {
  usePages.setState({ order })
  document.documentElement.toggleAttribute('data-stage-page', order.length > 0)
}

/**
 * Страница, открытая поверх экрана. Сам экран на это время уходит (html[data-stage-page]).
 * `top` — страница верхняя: нижние прячутся, подложек у страниц нет. `depth` — какая она снизу.
 */
export function usePageLayer(open: boolean): { top: boolean; depth: number } {
  const me = useRef({}).current
  useLayoutEffect(() => {
    if (!open) return
    publish([...usePages.getState().order, me])
    return () => publish(usePages.getState().order.filter((x) => x !== me))
  }, [open])
  const order = usePages((s) => s.order)
  const at = order.indexOf(me)
  return { top: at < 0 || at === order.length - 1, depth: Math.max(0, at) }
}
