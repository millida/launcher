import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'

export interface SelectOption {
  value: string
  label: ReactNode
}

/** Выпадающий список для фильтров комнат: подпись, значок и пункты с флагами — родной select флаг не рисует. */
export function RoomSelect({
  value,
  options,
  onChange,
  label,
  className = '',
}: {
  value: string
  options: SelectOption[]
  onChange: (v: string) => void
  label: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  const cur = options.find((o) => o.value === value) || options[0]
  return (
    <div className={'rsel ' + className} ref={box}>
      <button className={'btn sm secondary rsel-btn' + (open ? ' open' : '')} aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((v) => !v)}>
        <span className="rsel-cur">{cur?.label}</span>
        <Icon id="i-chev-d" />
      </button>
      {open ? (
        <div className="rsel-pop" role="listbox" aria-label={label}>
          {options.map((o) => (
            <button
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={'rsel-opt' + (o.value === value ? ' on' : '')}
              onClick={() => {
                onChange(o.value)
                setOpen(false)
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
