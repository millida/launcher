import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import '../../styles/17-v8-kit.css'

export interface V8Tab<K extends string = string> {
  key: K
  label: ReactNode
  icon?: string
  /** Число или «!» справа от подписи. */
  count?: number | string | null
  hot?: boolean
  track?: string
}

/** Внутренние вкладки раздела (не верхняя навигация): «Друзья | Заявки | Пригласить». Не больше пяти. */
export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: V8Tab<K>[]; value: K; onChange: (k: K) => void; label?: string }) {
  return (
    <div className="segs v8-tabs" role="tablist" aria-label={label}>
      {tabs.map((x) => (
        <button key={x.key} role="tab" aria-selected={value === x.key} className={'seg' + (value === x.key ? ' on' : '')} data-track={x.track} onClick={() => onChange(x.key)}>
          {x.icon ? <Icon id={x.icon} /> : null}
          {x.label}
          {x.count ? <span className={'v8-tab-n' + (x.hot ? ' hot' : '')}>{x.count}</span> : null}
        </button>
      ))}
    </div>
  )
}
