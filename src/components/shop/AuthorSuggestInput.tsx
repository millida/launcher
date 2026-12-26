import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { isExact, suggestKey, useAuthorSuggestions, type SuggestedAuthor } from '../../lib/authorSuggest'
import { useT } from '../../i18n'
import '../../styles/pixel/author-code.css'

const ROW = 48
const GAP = 6

function placeFor(el: HTMLElement, rows: number): CSSProperties {
  const box = el.getBoundingClientRect()
  const wants = rows * ROW + 8
  const below = window.innerHeight - box.bottom - GAP * 2
  const above = box.top - GAP * 2
  const up = below < wants && above > below
  return {
    left: Math.round(box.left),
    width: Math.round(box.width),
    maxHeight: Math.max(ROW, Math.min(wants, up ? above : below)),
    ...(up ? { bottom: Math.round(window.innerHeight - box.top + GAP) } : { top: Math.round(box.bottom + GAP) }),
  }
}

/** The list lives in body: the windows it opens from are cut by clip-path. */
function Options({ id, anchor, list, active, onHover, onPick }: { id: string; anchor: HTMLElement; list: SuggestedAuthor[]; active: number; onHover: (i: number) => void; onPick: (a: SuggestedAuthor) => void }) {
  const t = useT()
  const [place, setPlace] = useState<CSSProperties>(() => placeFor(anchor, list.length))
  useEffect(() => {
    const again = () => setPlace(placeFor(anchor, list.length))
    again()
    window.addEventListener('resize', again)
    window.addEventListener('scroll', again, true)
    return () => {
      window.removeEventListener('resize', again)
      window.removeEventListener('scroll', again, true)
    }
  }, [anchor, list.length])
  return createPortal(
    <div className="acf-pop" style={place} onMouseDown={(e) => e.preventDefault()}>
      <ul className="acf-list" role="listbox" id={id} aria-label={t('Авторы')}>
        {list.map((a, i) => (
          <li
            key={a.code}
            id={id + '-' + i}
            role="option"
            aria-selected={i === active}
            className={'acf-option' + (i === active ? ' on' : '')}
            data-track="author_code_pick"
            onMouseMove={() => onHover(i)}
            onClick={() => onPick(a)}
          >
            <Head nick={a.name} src={a.avatarUrl} size={32} className="acf-head" />
            <b translate="no">{a.name}</b>
            {isExact(a, a.name) ? null : <span translate="no">{a.code}</span>}
          </li>
        ))}
      </ul>
      <span className="mk-px-ring" aria-hidden="true" />
    </div>,
    document.body,
  )
}

/** Text field that offers authors from the second letter. `mixed`: a promo code fits too, so Enter takes an author only when picked or typed exactly. */
export function AuthorSuggestInput({
  id,
  value,
  label,
  placeholder,
  err,
  icon,
  disabled,
  autoFocus,
  mixed,
  suggest = true,
  onValue,
  onPick,
  onEnter,
  onLeave,
}: {
  id?: string
  value: string
  label: string
  placeholder: string
  err?: boolean
  icon?: boolean
  disabled?: boolean
  autoFocus?: boolean
  mixed?: boolean
  suggest?: boolean
  onValue: (v: string) => void
  onPick: (a: SuggestedAuthor) => void
  onEnter: () => void
  onLeave: () => void
}) {
  const listId = useId()
  const box = useRef<HTMLSpanElement>(null)
  const [focused, setFocused] = useState(false)
  const [shut, setShut] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)
  const found = useAuthorSuggestions(value, suggest && focused && !disabled)
  const list = found?.list ?? []
  const open = focused && !shut && list.length > 0
  const active = open ? Math.min(cursor ?? (mixed && !isExact(list[0], value) ? -1 : 0), list.length - 1) : -1

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      const target = e.target as Element
      if (box.current?.contains(target) || target.closest('.acf-pop')) return
      setShut(true)
      box.current?.querySelector('input')?.blur()
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [open])

  const pick = (a: SuggestedAuthor) => {
    setShut(true)
    setCursor(null)
    onPick(a)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!list.length) return
      e.preventDefault()
      if (!open) return setShut(false)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setCursor(active < 0 ? (step > 0 ? 0 : list.length - 1) : (active + step + list.length) % list.length)
    } else if (e.key === 'Enter' && value) {
      e.preventDefault()
      const a = open && active >= 0 && (cursor !== null || found?.key === suggestKey(value)) ? list[active] : undefined
      if (a) pick(a)
      else {
        setShut(true)
        onEnter()
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      setShut(true)
    }
  }
  return (
    <span ref={box} className={'input' + (err ? ' is-err' : '')}>
      {icon ? <Icon id="i-heart" flat /> : null}
      <input
        id={id}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? listId + '-' + active : undefined}
        aria-invalid={!!err}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        translate="no"
        onChange={(e) => {
          setShut(false)
          setCursor(null)
          onValue(e.target.value)
        }}
        onFocus={() => {
          setFocused(true)
          setShut(false)
        }}
        onBlur={() => {
          setFocused(false)
          onLeave()
        }}
        onKeyDown={onKeyDown}
      />
      {open && box.current ? <Options id={listId} anchor={box.current} list={list} active={active} onHover={setCursor} onPick={pick} /> : null}
    </span>
  )
}
