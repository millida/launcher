import type { ReactNode } from 'react'
import { PackArt } from './Packs'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import { intlTag } from '../../i18n'

/**
 * Карточка пакета рубинов (окно пополнения и раздел «Рубины») — та же ShopItemCard, что у вещей, наборов и лавки
 * (владелец 20.12: «карточки рубинов ужасные — как все остальные»): картинка пакета, число рубинов, цена.
 * Тон — рубиновый (мифический), выгодный пакет — в рамке акцента. Нажатие — покупка (onBuy снаружи, платёжный путь не тут).
 */
export function RubyPackCard({
  art,
  rubies,
  price,
  was,
  ribbon,
  ribbonKind,
  grow,
  best,
  busy,
  onBuy,
  code,
  track,
  label,
  extra,
}: {
  art: string
  rubies: number
  price: ReactNode
  was?: ReactNode
  /** Ленточка («+N%», «Хит»); без неё её нет. */
  ribbon?: ReactNode
  ribbonKind?: 'pct' | 'best' | 'hit'
  /** Рост картинки от пакета к пакету, 0..1. */
  grow: number
  best?: boolean
  busy: boolean
  onBuy: () => void
  code: string
  track: string
  label: string
  extra?: ReactNode
}) {
  void label
  return (
    <ShopItemCard
      art={<span className="rp-art" style={{ ['--rp-g' as string]: grow }}><PackArt src={art} /></span>}
      // Число без слова «рубинов» (ресёрч 20.12): горка рубинов на картинке и раздел «Рубины» уже это говорят.
      name={rubies.toLocaleString(intlTag())}
      rarity="MYTHIC"
      noRarity
      kind="ruby_pack"
      dataId={code}
      className={'rp-card' + (best ? ' is-best' : '')}
      extraProps={{ 'data-track': track, 'aria-busy': busy || undefined }}
      onPick={busy ? undefined : onBuy}
      act={
        <CardBtn track={track + '_price'} id={code} disabled={busy} onClick={onBuy}>
          <span className="rp-price">
            {was ? <s>{was}</s> : null}
            <em>{price}</em>
          </span>
        </CardBtn>
      }
      extra={
        <>
          {ribbon ? (
            <span className="sic-corner">
              <span className={'rp-ribbon is-' + (ribbonKind ?? 'pct')} dir="ltr">{ribbon}</span>
            </span>
          ) : null}
          {extra ? <span className="rp-extra">{extra}</span> : null}
        </>
      }
    />
  )
}
