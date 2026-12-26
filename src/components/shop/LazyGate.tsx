import { useEffect, useRef, useState, type ReactNode } from 'react'
import { scrollRoot } from '../../lib/scrollRoot'

/**
 * Секция ленты ниже экрана монтируется, когда до неё остаётся полтора экрана (18.12.2026, «шоп лагает»):
 * вся лента разом давала 10–13 тыс. узлов и долгие задачи React. До этого на её месте стоит заглушка
 * с теми же id, data-section и классом (якоря, scroll-spy и CSS по [data-section] видят её как раздел)
 * и высотой, запомненной после первого показа (sessionStorage); первая оценка — по типу раздела.
 * Смонтированное не размонтируется. Клик по якорю монтирует раздел сразу (MOUNT_EVENT).
 */
export const MOUNT_EVENT = 'm-shop-mount'
/** Лента перерисовала разделы: скролл-шпион перечитывает узлы. */
export const MOUNTED_EVENT = 'm-shop-mounted'
const KEY = 'm-shop-h:'
const mounted = new Set<string>()

export type GateSlot = { id: string; section: string; cls?: string; tag?: 'section' | 'div'; guess: number }

const savedH = (id: string, guess: number): number => {
  try {
    const v = Number(sessionStorage.getItem(KEY + id))
    return v > 40 ? v : guess
  } catch {
    return guess
  }
}

/** Просит смонтировать раздел и дожидается отрисовки: после этого его можно прокручивать в видимость. */
export function mountShopSection(id: string): Promise<void> {
  if (mounted.has(id)) return Promise.resolve()
  window.dispatchEvent(new CustomEvent(MOUNT_EVENT, { detail: id }))
  return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())))
}

export function LazyGate({ slots, eager, children }: { slots: GateSlot[]; eager?: boolean; children: ReactNode }) {
  const key = slots[0].id
  const [on, setOn] = useState(!!eager || slots.some((s) => mounted.has(s.id)))
  const stub = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (on) return
    const go = () => setOn(true)
    const ask = (e: Event) => {
      if (slots.some((s) => s.id === (e as CustomEvent<string>).detail)) go()
    }
    window.addEventListener(MOUNT_EVENT, ask)
    const el = stub.current
    // Пока магазин грузится, лента ужата и всё «рядом»: первые 1,5 с монтируем лишь то, что и вправду близко.
    const born = performance.now()
    const near = () => {
      const r = el!.getBoundingClientRect()
      return r.top < innerHeight * 2.5 && r.bottom > -innerHeight * 1.5
    }
    const io =
      el && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (es) => {
              if (!es.some((e) => e.isIntersecting)) return
              const wait = 1500 - (performance.now() - born)
              if (wait <= 0) return go()
              timer = window.setTimeout(() => near() && go(), wait)
            },
            { root: scrollRoot(el), rootMargin: '150% 0px' },
          )
        : null
    let timer = 0
    if (el && io) io.observe(el)
    else go()
    return () => {
      window.removeEventListener(MOUNT_EVENT, ask)
      window.clearTimeout(timer)
      io?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key])
  useEffect(() => {
    if (!on) return
    for (const s of slots) mounted.add(s.id)
    window.dispatchEvent(new Event(MOUNTED_EVENT))
    // Высоту раздела запоминаем после того, как он осел.
    const timer = window.setTimeout(() => {
      for (const s of slots) {
        const h = document.getElementById(s.id)?.getBoundingClientRect().height ?? 0
        if (h > 40) try { sessionStorage.setItem(KEY + s.id, String(Math.round(h))) } catch {}
      }
    }, 1500)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key])
  if (on) return <>{children}</>
  return (
    <>
      {slots.map((s, i) => {
        const props = { id: s.id, 'data-section': s.section, 'data-lazy': '', className: s.cls ?? 'sv-sec', 'aria-hidden': true as const, style: { minHeight: savedH(s.id, s.guess) } }
        return s.tag === 'div' ? <div key={s.id} ref={i === 0 ? stub : undefined} {...props} /> : <section key={s.id} ref={i === 0 ? (stub as never) : undefined} {...props} />
      })}
    </>
  )
}

/**
 * Один наблюдатель на все разделы ленты: вне экрана у раздела data-off, и shop-motion.css ставит
 * бесконечным анимациям внутри (искры пропуска, блики, ленты) паузу. Раньше это делали лишь
 * отдельные блоки, остальные 60+ анимаций бежали за экраном.
 */
export function useSectionPause(on = true) {
  useEffect(() => {
    if (!on || typeof IntersectionObserver === 'undefined') return
    const seen = new WeakSet<Element>()
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) e.target.toggleAttribute('data-off', !e.isIntersecting)
      },
      { rootMargin: '80px 0px' },
    )
    const scan = () => {
      for (const el of document.querySelectorAll('[data-section]')) {
        if (seen.has(el)) continue
        seen.add(el)
        io.observe(el)
      }
    }
    scan()
    window.addEventListener(MOUNTED_EVENT, scan)
    const timer = window.setInterval(scan, 2500)
    return () => {
      window.removeEventListener(MOUNTED_EVENT, scan)
      window.clearInterval(timer)
      io.disconnect()
    }
  }, [on])
}
