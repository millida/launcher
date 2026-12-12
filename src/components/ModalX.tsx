import { useEffect, useRef } from 'react'
import { Icon } from './Icon'
import { useT } from '../i18n'
import '../styles/pixel/modal-x.css'

/** Верхняя ли это подложка среди открытых окон (при равном z выше та, что позже в документе). */
function isTopLayer(bg: Element | null): boolean {
  if (!bg) return true
  let top: Element | null = null
  let topZ = -Infinity
  document.querySelectorAll('.modal-bg.vis, .modal-bg.open').forEach((el) => {
    const z = Number.parseInt(getComputedStyle(el).zIndex, 10) || 0
    if (z >= topZ) {
      top = el
      topZ = z
    }
  })
  return top === bg
}

/** Esc закрывает окно, у которого нет своей подложки `.modal-bg` (лист, карточка поверх экрана). */
export function useEscClose(onClose: () => void, enabled = true) {
  const cb = useRef(onClose)
  cb.current = onClose
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      cb.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])
}

/**
 * Крестик «Закрыть» справа сверху окна — ОДНО правило для всех окон лаунчера.
 * Ставится первым ребёнком `.modal`. `esc` — окно само не слушает Esc, пусть
 * его закроет крестик (только когда это верхнее окно и Esc не отдан полю/меню).
 */
export function ModalX({
  onClick,
  esc = false,
  disabled = false,
  track,
}: {
  onClick: () => void
  esc?: boolean
  disabled?: boolean
  track?: string
}) {
  const t = useT()
  const ref = useRef<HTMLButtonElement>(null)
  const cb = useRef(onClick)
  cb.current = onClick
  useEffect(() => {
    if (!esc) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (!isTopLayer(ref.current?.closest('.modal-bg') ?? null)) return
      if (ref.current?.disabled) return
      cb.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [esc])
  return (
    <button
      ref={ref}
      type="button"
      className="btn sm secondary mx-close"
      aria-label={t('Закрыть')}
      title={t('Закрыть')}
      data-track={track}
      data-sound="close"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon id="i-x" />
    </button>
  )
}
