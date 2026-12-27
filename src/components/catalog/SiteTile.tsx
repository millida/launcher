import { memo, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { ArcaniaCover, ArcaniaFx, ArcaniaTag, PackLiveCover } from '../arcania/ArcaniaCard'
import { partnerFrame } from '../premium/packView'
import { isExclusive } from '../playhub/data'
import { StarButton } from './StarButton'
import { useCatalogCtx } from './target'
import { CompactCtx, Fallback, RuMark, shortAuthor, trackKind, useOpen } from './SiteRow'
import type { RowProps } from './SiteRow'
import { displayName, fmtNum, ownDownloads } from './site'
import type { SiteCard } from './site'
import { isArcania2, useArcania2Live } from '../../lib/arcaniaRelease'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { updateMarked, useCatalogMark } from './catalogMarks'
import '../../styles/pixel/cat-tiles.css'

/**
 * Плитка каталога — та же, что у сборок на главном экране: квадратная обложка, подпись одна под ней
 * (имя и строка «автор · скачивания»), фокус и наведение даёт `lib/psFocus` (.ph-card).
 * Кнопки материала («Установить», «Создать свой сервер», звезда) — на обложке в фокусе, без них плитка чистая.
 */
function SiteTileImpl(props: RowProps) {
  const t = useT()
  const { card, sec } = props
  const open = useOpen(props)
  const name = displayName(card.title)
  const arc = isArcania2(card.slug, useArcania2Live())
  // Обложка не загрузилась — та же заглушка с названием, а не чёрный квадрат.
  const [bad, setBad] = useState(false)
  const art = bad ? null : card.cover || card.icon
  const skin = arc || !!card.premiumCard
  const live = !arc && !!card.coverVideo
  const dl = Math.max(ownDownloads(card) || 0, card.sourceDownloads || 0, card.mrHit?.dl || 0) || null
  const meta = [card.author ? shortAuthor(card.author) : sec.title, dl ? fmtNum(dl) : ''].filter(Boolean).join(' · ')
  // «Добавить на сервер»: меток «Эксклюзив» и «Новое» нет — там важно только, встанет ли на сервер (владелец 16.12.2026).
  const onServer = useCatalogCtx().target.kind === 'server'
  const mark = useCatalogMark(card)
  const badge = onServer ? null : arc ? (
    <ArcaniaTag />
  ) : card.exclusive || isExclusive(card.slug) ? (
    <span className="ph-card-tag prem">{t('Эксклюзив')}</span>
  ) : card.premium ? (
    <span className="ph-card-tag prem">{t('Премиум')}</span>
  ) : card.ru ? (
    <RuMark className="ph-card-tag ru" by={card.ruBy} />
  ) : null
  return (
    <CompactCtx.Provider value={true}>
      <article
        className={['ph-card cat-tile', skin ? 'arc2-skin' : card.premium ? 'is-premium' : '', skin ? '' : partnerFrame(card.partner) || (card.ru ? 'px-ru' : '')].filter(Boolean).join(' ')}
        tabIndex={0}
        role="link"
        aria-label={name}
        data-track="row_open"
        data-kind={trackKind(card, sec)}
        data-id={card.slug}
        data-pos={props.pos}
        onClick={open}
        onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            open(e as unknown as MouseEvent<HTMLElement>)
          }
        }}
      >
        <span className={'ph-card-art' + (skin ? ' arc2-art' : '')}>
          {arc ? <ArcaniaCover /> : live ? <PackLiveCover video={card.coverVideo} poster={card.cover} /> : art ? <img src={art} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(true)} onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth > 0 && i.naturalWidth === i.naturalHeight) i.classList.add('is-icon') }} /> : (
            <span className="cat-tile-ph">
              <Fallback slug={card.slug} section={sec.slug} title={name} />
              <i>{name}</i>
            </span>
          )}
          {badge}
          {/* Без меню при наведении (владелец 16.12.2026: «нажал — и перешёл»): действия — на странице материала. */}
          <span className="cat-tile-star" onClick={(e) => e.stopPropagation()}>
            <StarButton section={sec.slug} card={card} undo={props.list === 'favorites'} />
          </span>
        </span>
        <span className="ph-card-body">
          <b>{name}</b>
          {/* Метка выбранной сборки — вместо строки автора: «Установлено» тихо, «Обновить» одним нажатием (владелец 20.12.2026). */}
          {mark ? <CatalogMarkChip card={card} name={name} /> : <span className="ph-card-meta">{meta}</span>}
        </span>
        {skin ? <ArcaniaFx /> : null}
      </article>
    </CompactCtx.Provider>
  )
}

const same = (a: RowProps, b: RowProps) => a.card === b.card && a.sec === b.sec && a.pos === b.pos && a.list === b.list && a.onOpenPack === b.onOpenPack
export const SiteTile = memo(SiteTileImpl, same)

/** Заглушка плитки: та же форма, чтобы после ответа ничего не сдвигалось. */
export function TileSkeleton({ n = 12, from = 0 }: { n?: number; /** Место первой заглушки в ленте: ключ по месту, чтобы пришедшие плитки заменяли заглушки, а не сдвигали их. */ from?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <span key={'sk-' + (from + i)} className="ph-card cat-tile skel-card" aria-hidden="true">
          <span className="ph-card-art skel"></span>
          <span className="ph-card-body">
            <span className="skel skel-line" style={{ width: '62%' }}></span>
            <span className="skel skel-line" style={{ width: '38%', height: 9 }}></span>
          </span>
        </span>
      ))}
    </>
  )
}

/** Метка выбранной сборки на карточке: «Установлено» или «Обновить» одним нажатием (владелец 15.12.2026). */
export function CatalogMarkChip({ card, name }: { card: SiteCard; name: string }) {
  const t = useT()
  const mark = useCatalogMark(card)
  if (!mark) return null
  if (mark.kind === 'update')
    return (
      <button
        type="button"
        className="cat-tile-mark is-update"
        data-track="catalog_update"
        title={mark.next ? t('Новая версия {v}', { v: mark.next }) : undefined}
        onClick={(e) => {
          e.stopPropagation()
          void updateMarked(mark, name)
        }}
      >
        <Icon id="i-restart" />
        {t('Обновить')}
      </button>
    )
  return <InstalledMark label={t('Установлено')} className="cat-tile-mark" />
}

/** «Установлено» — маленький статус кита: галочка акцентом и слово, без плашки (владелец 20.12.2026). */
export function InstalledMark({ label, className }: { label: string; className?: string }) {
  return (
    <span className={'mr-done' + (className ? ' ' + className : '')}>
      <Icon id="i-check" />
      {label}
    </span>
  )
}
