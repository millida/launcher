import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { useT } from '../i18n'
import '../styles/18c-servers-v3.css'

export interface MenuItem {
  icon: string
  label: string
  run: () => void
  track?: string
}

const GAP = 12

/** «⋯» в шапке страницы (StagePage): всё, кроме главного. Esc закрывает меню, а не страницу. */
export function PageMenu({ items, track }: { items: MenuItem[]; track?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  /** Под кнопкой не помещается — меню встаёт над ней. */
  const [up, setUp] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const at = box.current?.getBoundingClientRect()
    const h = menu.current?.offsetHeight ?? 0
    if (at) setUp(at.bottom + GAP + h > innerHeight && at.top - GAP - h > 0)
  }, [open, items.length])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  return (
    <span
      className="svx-menu-wrap"
      ref={box}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        e.preventDefault()
        setOpen(false)
      }}
    >
      <button type="button" className={'btn lg secondary svx-menu-btn' + (open ? ' on' : '')} aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={open} data-notip={open || undefined} data-track={track} onClick={() => setOpen((v) => !v)}>
        <Icon id={open ? 'i-x' : 'i-dots'} />
      </button>
      {open ? (
        <span className={'svx-menu' + (up ? ' up' : '')} role="menu" ref={menu}>
          {items.map((m) => (
            <button
              type="button"
              role="menuitem"
              key={m.label}
              data-track={m.track}
              onClick={() => {
                setOpen(false)
                m.run()
              }}
            >
              <Icon id={m.icon} /> {m.label}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  )
}
