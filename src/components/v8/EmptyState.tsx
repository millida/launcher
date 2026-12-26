import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import '../../styles/17-v8-kit.css'

/** Пусто: значок, одна строка и одна кнопка (children). Абзацев нет. */
export function EmptyState({ icon = 'i-box', title, children }: { icon?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="v8-empty">
      <span className="v8-empty-ic">
        <Icon id={icon} />
      </span>
      <b>{title}</b>
      {children ? <div className="v8-empty-act">{children}</div> : null}
    </div>
  )
}
