import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { t } from '../i18n'

/// Кирпичики экрана настроек: строка «название · управление», плита-группа,
/// тумблер, сегменты и поиск по строкам. Вынесены отдельно,
/// чтобы вложенные блоки (облако, общее хранилище) рисовались той же строкой.

/* ---------- Поиск: строка сама решает, показываться ли ---------- */

export const Query = createContext('')

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

/// Search words are written in Russian; the translated set is added so a query in the interface language finds the row too.
export const searchWords = (keys: string): string => (keys ? keys + ' ' + t(keys) : '')

export function useMatch(text: string): boolean {
  const q = useContext(Query)
  if (!q) return true
  const hay = norm(text)
  return norm(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w))
}

/* ---------- Кирпичики экрана ---------- */

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="s2-group">
      {title ? <div className="s2-cap">{title}</div> : null}
      <div className="s2-plate">{children}</div>
    </div>
  )
}

/// Строка настройки: название, одна строка пояснения (если без неё
/// непонятно), управление справа. `keys` — слова для поиска сверх названия.
export function Row({
  title,
  hint,
  keys = '',
  top,
  id,
  children,
}: {
  title: string
  hint?: ReactNode
  keys?: string
  top?: boolean
  id?: string
  children?: ReactNode
}) {
  const ok = useMatch(title + ' ' + searchWords(keys) + ' ' + (typeof hint === 'string' ? hint : ''))
  if (!ok) return null
  return (
    <div className={'s2-row' + (top ? ' top' : '')} id={id}>
      <span className="s2-lab">
        <b>{title}</b>
        {hint ? <small>{hint}</small> : null}
      </span>
      <div className="s2-ctl">{children}</div>
    </div>
  )
}

/// Блок целиком (устройства, облако): показывается при поиске,
/// только если запрос попал в его слова.
export function Block({ keys, children }: { keys: string; children: ReactNode }) {
  return useMatch(searchWords(keys)) ? <>{children}</> : null
}

export function Toggle({
  on,
  onChange,
  id,
  busy,
  disabled,
  label,
}: {
  on: boolean
  onChange: () => void
  id?: string
  busy?: boolean
  disabled?: boolean
  label: string
}) {
  return (
    <span
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      id={id}
      className={'tgl' + (on ? ' on' : '') + (busy ? ' busy' : '')}
      // недоступный переключатель не притворяется кнопкой: без руки-курсора, фокуса и реакции на клик (мёртвый клик, проверка C+D 16.12)
      style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onChange()
      }}
      onKeyDown={(e) => {
        if (!disabled && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault()
          onChange()
        }
      }}
    ></span>
  )
}

export function Segs<T extends string | number>({
  value,
  options,
  onPick,
  disabled,
}: {
  value: T
  options: [T, string][]
  onPick: (v: T) => void
  disabled?: (v: T) => boolean
}) {
  return (
    <div className="segs">
      {options.map(([v, label]) => (
        <button key={String(v)} data-nosound className={'seg' + (value === v ? ' on' : '')} disabled={disabled?.(v)} onClick={() => onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

