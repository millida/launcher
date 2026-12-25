import type { ReactNode } from 'react'
import '../../styles/17-v8-kit.css'

/**
 * Строка списка там, где плитки не годятся (друзья, заказы, файлы): значок или аватар, название, одна строка,
 * действия справа. Есть onClick — строка кнопка с рамкой фокуса по ступенькам (.mk-px-ring).
 */
export function ListRow({ lead, title, sub, children, onClick, on, track, className }: { lead?: ReactNode; title: ReactNode; sub?: ReactNode; children?: ReactNode; onClick?: () => void; on?: boolean; track?: string; className?: string }) {
  const body = (
    <>
      {lead ? <span className="v8-row-ic">{lead}</span> : null}
      <span className="v8-row-body">
        <b>{title}</b>
        {sub ? <span>{sub}</span> : null}
      </span>
    </>
  )
  const cls = 'v8-row' + (on ? ' on' : '') + (className ? ' ' + className : '')
  if (!onClick)
    return (
      <div className={cls}>
        {body}
        {children ? <span className="v8-row-act">{children}</span> : null}
      </div>
    )
  return (
    <div className={cls + ' is-btn'}>
      <button className="v8-row-hit" data-sound="nav" data-track={track} onClick={onClick}>
        {body}
        <span className="mk-px-ring" aria-hidden="true" />
      </button>
      {children ? <span className="v8-row-act">{children}</span> : null}
    </div>
  )
}
