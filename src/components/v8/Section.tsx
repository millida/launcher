import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import '../../styles/17-v8-kit.css'

/** Ряд экрана: заголовок слева, «Показать все» справа (если передан onAll). Тело — обычно TileGrid. */
export function Section({ title, onAll, allLabel, track, id, className, action, arrow, expanded, children }: { /** Ряд раскрывается на месте: кнопка получает aria-expanded. */ expanded?: boolean; /** Вместо кнопки «Показать все» — стрелка у заголовка. */ arrow?: boolean; className?: string; title?: ReactNode; onAll?: () => void; allLabel?: string; track?: string; id?: string; /** Своё справа в заголовке (например, «Ставим в: сборка ▾»). */ action?: ReactNode; children: ReactNode }) {
  const t = useT()
  return (
    <section className={'v8-sec' + (className ? ' ' + className : '')} id={id}>
      {title || onAll || action ? (
        <div className={'v8-sec-head' + (arrow ? ' arrow' : '')}>
          <h2>{title}</h2>
          {onAll && arrow ? (
            <button className="v8-sec-go" aria-label={allLabel || t('Показать все')} aria-expanded={expanded} data-sound="nav" data-track={track || 'show_all'} onClick={onAll}>
              <Icon id={expanded ? 'i-chev-u' : expanded === false ? 'i-chev-d' : 'i-chev-r'} />
            </button>
          ) : null}
          {action ? <div className="v8-sec-action">{action}</div> : null}
          {onAll && !arrow ? (
            <button className="btn sm secondary v8-all" aria-expanded={expanded} data-sound="nav" data-track={track || 'show_all'} onClick={onAll}>
              {allLabel || t('Показать все')}
              {expanded !== undefined ? <Icon id={expanded ? 'i-chev-u' : 'i-chev-d'} /> : null}
            </button>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
