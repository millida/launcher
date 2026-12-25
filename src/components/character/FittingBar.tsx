import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { t, useT } from '../../i18n'
import { plural } from '../../lib/format'

/**
 * Панель «Сет» под фигурой. Сет собирается кликами по вещам в разделах: своя
 * вещь надевается сразу, чужая встаёт на фигуру примеркой и попадает сюда.
 * Повторный клик по вещи в разделе или крестик на миниатюре снимает её из сета.
 * Касса одна на весь сет: «Купить всё».
 */
export interface SetPiece {
  id: string
  name: string
  art: ReactNode
  /** Цена в рубинах. Пусто — вещь открывает PLUS. */
  price?: number
  topUp?: number
  plus?: boolean
  note?: string
  /** Модель ещё едет — на фигуре вещи пока нет. */
  loading?: boolean
  tones?: { name: string; color?: string }[]
  tone?: string
}

const things = (n: number) => plural(n, t('{n} вещь', { n }), t('{n} вещи', { n }), t('{n} вещей', { n }))

export function FittingBar({
  pieces,
  total,
  rubies,
  busy,
  canWear,
  needLogin,
  onPick,
  onRemove,
  onTone,
  onClear,
  onBuy,
  onTopUp,
  onTopUpPiece,
  onWear,
  onPlus,
  offer,
}: {
  pieces: SetPiece[]
  /** Сумма за вещи, которые продаются за рубины. */
  total: number
  /** null: the balance did not load, so neither a number nor a shortfall is shown. */
  rubies: number | null
  busy: boolean
  /** В сете есть уже открытые вещи (например, после оформления PLUS). */
  canWear: boolean
  /** Купить нечем, пока нет аккаунта: кнопка ведёт на вход, а не в кассу. */
  needLogin?: boolean
  /** Клик по миниатюре — показать вещь в её разделе. */
  onPick: (id: string) => void
  onRemove: (id: string) => void
  onTone: (id: string, tone: string) => void
  onClear: () => void
  onBuy: () => void
  /** Рубинов не хватает — в пополнение. */
  onTopUp: () => void
  onTopUpPiece?: (id: string) => void
  onWear: () => void
  /** В сете есть вещи PLUS, а подписки нет. */
  onPlus?: () => void
  /** Примеряется набор магазина: «Докупить набор» со скидкой набора. */
  offer?: { price: number; onBuy: () => void }
}) {
  const t = useT()
  if (!pieces.length) return null
  const short = rubies === null ? 0 : Math.max(0, total - rubies)
  const tops = onTopUpPiece ? pieces.filter((p) => p.topUp !== undefined) : []
  return (
    <div className="ch-fit ch-set" aria-label={t('Примерка')} data-section="fitting">
      <div className="ch-set-head">
        <b>{t('Примерка')}</b>
        <small>{things(pieces.length)}</small>
        <button className="btn sm ghost" disabled={busy} data-track="fitting_clear" onClick={onClear}>
          {t('Сбросить')}
        </button>
      </div>
      <div className="ch-set-list">
        {pieces.map((piece) => (
          <div key={piece.id} className={'ch-set-item' + (piece.loading ? ' is-loading' : '')}>
            <button className="ch-set-art" title={piece.name} aria-label={piece.name} data-track="fitting_piece" data-kind="item" data-id={piece.id} onClick={() => onPick(piece.id)}>
              {piece.art}
            </button>
            <button className="ch-set-off" aria-label={t('Убрать')} title={t('Убрать')} disabled={busy} data-track="fitting_remove" onClick={() => onRemove(piece.id)}>
              <Icon id="i-x" />
            </button>
            <span className={'ch-set-price' + (piece.plus ? ' plus' : '')}>
              {piece.plus ? (
                'PLUS'
              ) : piece.topUp !== undefined ? (
                <>
                  <Ruby size={10} />
                  {piece.topUp}
                </>
              ) : piece.price !== undefined ? (
                <>
                  <Ruby size={10} />
                  {piece.price}
                </>
              ) : (
                piece.note ?? t('твоя')
              )}
            </span>
            {(piece.tones?.length ?? 0) > 1 ? (
              <span className="ch-fit-tones">
                {(piece.tones ?? []).map((tone) => (
                  <button
                    key={tone.name}
                    className={'ch-tone' + (piece.tone === tone.name ? ' on' : '')}
                    style={{ background: '#' + (tone.color ?? '888888') }}
                    aria-label={tone.name}
                    data-track="fitting_tone"
                    onClick={() => onTone(piece.id, tone.name)}
                  />
                ))}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="ch-fit-buy">
        {offer && !needLogin ? (
          <button className="btn md primary" disabled={busy} data-track="set_buy_fitting" onClick={offer.onBuy}>
            {t('Докупить набор')}
            <Ruby size={14} />
            {offer.price}
          </button>
        ) : null}
        {!needLogin
          ? tops.map((p) => (
              <button
                key={'topup-' + p.id}
                className={'btn md ' + (total > 0 || offer ? 'secondary' : 'primary')}
                disabled={busy}
                title={p.name}
                data-track="fitting_fragments_topup"
                data-kind="item"
                data-id={p.id}
                onClick={() => onTopUpPiece?.(p.id)}
              >
                {t('Докупить')}
                <Ruby size={14} />
                {p.topUp}
              </button>
            ))
          : null}
        {total > 0 || (needLogin && tops.length) ? (
          needLogin ? (
            <button className="btn md primary" disabled={busy} data-track="login" onClick={onBuy}>
              <Icon id="i-login" />
              {t('Войти')}
            </button>
          ) : short > 0 ? (
            <button className="btn md primary" disabled={busy} data-track="fitting_topup" onClick={onTopUp}>
              {t('Не хватает')}
              <Ruby size={14} />
              {short}
            </button>
          ) : (
            <button className={'btn md ' + (offer ? 'secondary' : 'primary')} disabled={busy} data-track="fitting_buy" onClick={onBuy}>
              {busy ? (
                t('Покупаем…')
              ) : (
                <>
                  {t('Купить всё')}
                  <Ruby size={14} />
                  {total}
                </>
              )}
            </button>
          )
        ) : null}
        {onPlus ? (
          <button className={'btn md ' + (total > 0 ? 'secondary' : 'primary')} disabled={busy} data-track="plus_subscribe" onClick={onPlus}>
            <Icon id="i-star" />
            PLUS
          </button>
        ) : null}
        {canWear ? (
          <button className={'btn md ' + (total > 0 || onPlus ? 'secondary' : 'primary wear-on')} disabled={busy} data-track="fitting_wear" onClick={onWear}>
            {t('Надеть')}
          </button>
        ) : null}
        {(total > 0 || tops.length > 0) && !needLogin && rubies !== null ? (
          <span className="ch-fit-have" title={t('Твои рубины')}>
            <Ruby size={12} />
            {rubies}
          </span>
        ) : null}
      </div>
    </div>
  )
}
