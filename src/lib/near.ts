import { scrollRoot } from './scrollRoot'

/**
 * «Карточка рядом с экраном» — один наблюдатель на ленту, а не по одному на карточку. Лента новой карточки ищется после
 * кадра: спросить её прямо при появлении карточки значило пересчитать стили страницы посреди сборки ряда, 40 мс на ряд на
 * слабом ПК (24.12.2026), а к следующему кадру они уже посчитаны.
 */
const soon: (() => void)[] = []
let booked = false
function flush() {
  if (!booked) return
  booked = false
  for (const f of soon.splice(0)) f()
}
/** После ближайшего кадра; кадров нет — всё равно вскоре. */
export function afterFrame(f: () => void): void {
  soon.push(f)
  if (booked) return
  booked = true
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(flush, 0))
  setTimeout(flush, 120)
}

interface Eye {
  io: IntersectionObserver
  waits: Map<Element, () => void>
}
const eyes = new Map<Element | null, Map<string, Eye>>()

function eye(root: Element | null, margin: string): Eye {
  // Экраны пересоздаются: наблюдателя снятого экрана не держим.
  for (const [old, byMargin] of eyes)
    if (old && !old.isConnected) {
      for (const e of byMargin.values()) e.io.disconnect()
      eyes.delete(old)
    }
  const byMargin = eyes.get(root) ?? new Map<string, Eye>()
  eyes.set(root, byMargin)
  const was = byMargin.get(margin)
  if (was) return was
  const waits = new Map<Element, () => void>()
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const go = waits.get(e.target)
        waits.delete(e.target)
        io.unobserve(e.target)
        go?.()
      }
    },
    { root, rootMargin: margin },
  )
  const made = { io, waits }
  byMargin.set(margin, made)
  return made
}

/** Позвать `go` один раз, когда элемент подъедет к экрану ближе `margin`. Вернёт отказ. */
export function whenNear(el: Element, margin: string, go: () => void): () => void {
  let on = true
  let drop = () => {}
  afterFrame(() => {
    if (!on || !el.isConnected) return
    const { io, waits } = eye(scrollRoot(el), margin)
    waits.set(el, go)
    io.observe(el)
    drop = () => {
      waits.delete(el)
      io.unobserve(el)
    }
  })
  return () => {
    on = false
    drop()
  }
}
