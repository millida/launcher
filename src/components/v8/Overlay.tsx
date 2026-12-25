import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ReactElement } from 'react'

/** В body через портал; без DOM (рендер в строку в тестах) — на месте, иначе renderToString падает на document. */
const portal = (el: ReactElement) => (typeof document === 'undefined' ? el : createPortal(el, document.body))
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { backdropClose } from '../../lib/dismiss'
import { REST, glide } from '../../motion/play'
import '../../styles/17-v8-kit.css'

/** Открытые слои по порядку: Esc слушает только верхний (подтверждение поверх окна не закрывает окно под собой). */
const stack: symbol[] = []

/**
 * Слой поверх экрана вместо окна по центру: крестик справа сверху, Esc закрывает, фокус уходит в первое поле.
 * Содержимое — колонка до 1040 px, прокрутка нативная. Закрытие по подложке — нет (случайно не потерять ввод).
 */
export function Overlay({
  onClose,
  title,
  children,
  wide,
  label,
  center,
  size = 560,
  onSubmit,
  id,
  backdrop,
  z,
  closable = true,
  holdEsc,
}: {
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  wide?: boolean
  label?: string
  /** Окно по центру (создание, импорт, вылет): карточка со срезом угла и рамкой по ступенькам, крестик в её углу. */
  center?: boolean
  /** Ширина карточки в px (только center). */
  size?: number
  /** Enter в поле ввода = главное действие (только center). */
  onSubmit?: () => void
  id?: string
  /** Клик по фону закрывает (только center: вопросы и короткие диалоги без ввода, который жалко потерять). */
  backdrop?: boolean
  /** Выше окон, из которых открывается вопрос (подтверждение). */
  z?: number
  /** Нельзя закрыть (идёт установка): без крестика, Esc и фона. */
  closable?: boolean
  /** Верхний слой внутри окна (картинка во весь экран) сам ждёт Esc: окно его не перехватывает. */
  holdEsc?: () => boolean
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const cb = useRef(onClose)
  cb.current = closable ? onClose : () => {}
  const hold = useRef(holdEsc)
  const zRef = useRef(z)
  zRef.current = z
  hold.current = holdEsc
  // Окно поднимается на место, подложка проявляется сама.
  useLayoutEffect(() => {
    const dlg = root.current?.querySelector<HTMLElement>(':scope > .v8-dlg')
    if (dlg) void glide(dlg, REST, { from: { o: 0, y: 24 }, ms: 200 })
  }, [])
  useEffect(() => {
    const me = Symbol('ov')
    stack.push(me)
    const el = root.current
    const prev = document.activeElement as HTMLElement | null
    const first = el?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select, [data-autofocus]') ?? el?.querySelector<HTMLElement>('button.primary:not(:disabled)') ?? el?.querySelector<HTMLElement>('button:not(.v8-ov-x, .v8-dlg-x), [href]')
    ;(first ?? el)?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || stack[stack.length - 1] !== me || hold.current?.()) return
      // поверх открыто прежнее окно (тариф, ожидание оплаты) — Esc его, а не окна кита под ним
      if (((zRef.current ?? 950) < 1000 && document.querySelector('.modal-bg.open.hpp-bg')) || (e.target instanceof Element && e.target.closest('.modal-bg'))) return
      e.preventDefault()
      e.stopPropagation()
      cb.current()
    }
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      const i = stack.indexOf(me)
      if (i >= 0) stack.splice(i, 1)
      prev?.focus?.({ preventScroll: true })
    }
  }, [])
  const enter = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.shiftKey || e.nativeEvent.isComposing) return
    const el = e.target as HTMLElement
    const tag = el.tagName
    const field = tag === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox' && (el as HTMLInputElement).type !== 'button' && (el as HTMLInputElement).type !== 'radio'
    // Enter на кнопке, ссылке, списке, поле с несколькими строками — их собственное действие.
    if (!field && tag !== 'DIV') return
    if (tag === 'DIV' && (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'switch' || el.tabIndex >= 0 && el !== root.current)) return
    if (onSubmit) {
      e.preventDefault()
      onSubmit()
      return
    }
    // Окно без своего onSubmit: Enter = главная кнопка окна (button[data-enter] или первая доступная .primary).
    const main = root.current?.querySelector<HTMLButtonElement>('button[data-enter]:not(:disabled), button.primary:not(:disabled):not([aria-disabled="true"])')
    if (main) {
      e.preventDefault()
      main.click()
    }
  }
  if (center)
    return portal(
      <div className="v8-ov center" id={id} role="dialog" aria-modal="true" aria-label={label} ref={root} tabIndex={-1} onKeyDown={enter} style={z ? { zIndex: z } : undefined} {...(backdrop ? backdropClose(() => cb.current()) : {})}>
        <div className="v8-dlg" style={{ ['--dlg-w' as string]: size + 'px' }}>
          <span className="mk-px-ring" />
          {closable ? (
            <button className="v8-dlg-x" aria-label={t('Закрыть')} data-sound="nav" data-track="overlay_close" onClick={onClose}>
              <Icon id="i-x" />
            </button>
          ) : null}
          <div className="v8-dlg-in">
            {title ? <h2 className="v8-ov-h">{title}</h2> : null}
            {children}
          </div>
        </div>
      </div>,
    )
  return portal(
    <div className="v8-ov" role="dialog" aria-modal="true" aria-label={label} ref={root} tabIndex={-1}>
      <button className="v8-ov-x" aria-label={t('Закрыть')} data-sound="nav" data-track="overlay_close" onClick={onClose}>
        <Icon id="i-x" />
      </button>
      <div className={'v8-ov-col' + (wide ? ' wide' : '')}>
        {title ? <h2 className="v8-ov-h">{title}</h2> : null}
        {children}
      </div>
    </div>,
  )
}
