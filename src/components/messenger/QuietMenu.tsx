import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'

export interface MenuItem {
  icon: string
  label: ReactNode
  run: () => void
  track: string
  danger?: boolean
}

const W = 240

/** Меню «⋯» и правая кнопка: в корне документа, чтобы срез угла у окна его не резал. */
export function MenuAt({ x, y, items, close }: { x: number; y: number; items: MenuItem[]; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: MouseEvent) => !box.current?.contains(e.target as Node) && close()
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', out)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
    }
  }, [close])
  return createPortal(
    <div ref={box} className="tg-menu" role="menu" style={{ left: Math.max(8, Math.min(x, window.innerWidth - W - 8)), top: Math.max(8, Math.min(y, window.innerHeight - items.length * 40 - 24)), width: W }}>
      {items.map((i) => (
        <button
          key={i.track}
          role="menuitem"
          className={i.danger ? 'danger' : ''}
          data-track={i.track}
          onClick={() => {
            close()
            i.run()
          }}
        >
          <Icon id={i.icon} />
          {i.label}
        </button>
      ))}
    </div>,
    document.body,
  )
}

/** Тихая кнопка-значок с меню под ней. */
export function MenuButton({ icon, label, track, items }: { icon: string; label: string; track: string; items: MenuItem[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  return (
    <>
      <button
        className={'tg-ic' + (at ? ' on' : '')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        data-track={track}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAt(at ? null : { x: r.right - W, y: r.bottom + 6 })
        }}
      >
        <Icon id={icon} flat />
      </button>
      {at ? <MenuAt {...at} items={items} close={() => setAt(null)} /> : null}
    </>
  )
}
