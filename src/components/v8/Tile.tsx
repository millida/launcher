import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { useStageItem, type StageItem } from '../../stage/store'
import '../../styles/17-v8-kit.css'

export interface TileBadge {
  text: ReactNode
  /** «live» — зелёная точка (в сети), «hot» — акцент, по умолчанию тёмная. */
  tone?: 'live' | 'off' | 'hot'
}

/**
 * Квадратная плитка: обложка (url или узел), подпись и одна строка под ней, бейджи в углу,
 * при наведении и фокусе — кнопка-действие (`action`, 1–2 слова). Это <button>: клик = главное действие.
 * Разметка та же, что у .ph-card, поэтому фокус как на PS5 (psFocus) и рамка по ступенькам работают сами.
 * `add` — плитка «+»: первая в сетке, подпись «Создать».
 */
export function Tile({
  title,
  sub,
  art,
  fallback,
  badges,
  action,
  onClick,
  track,
  on,
  add,
  className,
  label,
  fav,
  onFav,
  glow,
  stage,
}: {
  title: ReactNode
  sub?: ReactNode
  art?: string | ReactNode
  /** Что показать, пока нет обложки: значок спрайта. */
  fallback?: string
  badges?: TileBadge[]
  action?: string
  onClick?: () => void
  track?: string
  on?: boolean
  add?: boolean
  className?: string
  label?: string
  /** Сердечко в углу плитки (избранное): нажатие не открывает плитку. */
  fav?: boolean
  onFav?: () => void
  /** Логотип сервера: на наведении и фокусе подложка подписи — волна его цветов (lib/tileGlow, подключает экран). */
  glow?: string
  /** Что показать на сцене экрана, когда рамка стоит на этой плитке. */
  stage?: { key: string; item: StageItem }
}) {
  const st = useStageItem(stage?.key ?? null, stage?.item ?? null, [stage?.item.title, stage?.item.scene?.src])
  return (
    <button {...st} className={'ph-card v8-tile' + (add ? ' ph-new v8-add' : '') + (on ? ' on' : '') + (glow ? ' v8-glow' : '') + (className ? ' ' + className : '')} data-glow={glow || undefined} data-sound={add ? 'open' : 'nav'} data-track={track} aria-label={label} onClick={onClick}>
      <span className="ph-card-art">
        {add ? (
          <Icon id="i-plus" />
        ) : typeof art === 'string' ? (
          <img src={art} alt="" loading="lazy" draggable={false} />
        ) : art ? (
          art
        ) : fallback ? (
          <span className="v8-tile-fb">
            <Icon id={fallback} />
          </span>
        ) : null}
        {badges?.length ? (
          <span className="v8-badges">
            {badges.map((b, i) => (
              <span key={i} className={'v8-badge' + (b.tone ? ' ' + b.tone : '')}>
                {b.tone === 'live' || b.tone === 'off' ? <i /> : null}
                {b.text}
              </span>
            ))}
          </span>
        ) : null}
        {onFav ? (
          <span
            role="button"
            tabIndex={0}
            className={'v8-tile-fav' + (fav ? ' on' : '')}
            aria-pressed={!!fav}
            aria-label={fav ? 'Unfavorite' : 'Favorite'}
            data-track={fav ? 'server_unfav' : 'server_fav'}
            onClick={(e) => {
              e.stopPropagation()
              onFav()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.stopPropagation()
                onFav()
              }
            }}
          >
            <Icon id="i-heart" />
          </span>
        ) : null}
        {action && !add ? <span className="v8-tile-go">{action}</span> : null}
      </span>
      <span className="ph-card-body">
        <b title={typeof title === 'string' ? title : undefined}>{title}</b>
        {sub ? <span className="ph-card-meta">{sub}</span> : null}
      </span>
    </button>
  )
}
