import type { ReactNode } from 'react'
import '../../styles/17-v8-kit.css'

/**
 * Шапка экрана: заголовок (до 6 слов), не больше одной строки пояснения и действия справа.
 * Навигации тут нет — она в верхней полосе (NavBar). Действий — не больше трёх; остальное в «Ещё» полосы.
 */
export function PageHeader({ title, line, children, back }: { title: ReactNode; line?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <div className="v8-head">
      {back}
      <div className="v8-head-t">
        <h1>{title}</h1>
        {line ? <span className="v8-head-line">{line}</span> : null}
      </div>
      {children ? <div className="v8-head-act">{children}</div> : null}
    </div>
  )
}
