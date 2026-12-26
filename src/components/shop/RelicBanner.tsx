import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Head } from '../Head'
import { ItemCardArt } from './ItemCardArt'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { CaseDrop } from '../../lib/rubies'
import { useT } from '../../i18n'
import type { CSSProperties } from 'react'
import '../../styles/pixel/relic-banner.css'

/** Баннер на весь магазин на 10 секунд: кто выбил Реликвию (цвета Реликвии из rarityPalette). Грузится лениво. */
export function RelicBanner({ drop, onEnd }: { drop: CaseDrop; onEnd: () => void }) {
  const t = useT()
  const pal = RARITY_PALETTE.RELIC
  useEffect(() => {
    const id = window.setTimeout(onEnd, 10_000)
    return () => window.clearTimeout(id)
  }, [onEnd])
  return createPortal(
    <div className="rlb" role="status" style={{ ['--rt' as string]: pal.tone, ['--rs' as string]: pal.solid, ['--ri' as string]: pal.ink } as CSSProperties}>
      <i className="mk-px-ring" aria-hidden="true" />
      <span className="rlb-art">
        <ItemCardArt item={drop.item} />
      </span>
      <Head nick={drop.nick} size={40} className="cs3-drop-head" />
      <span className="rlb-tx">
        <b>{drop.nick}</b>
        <span>{t('выбил Реликвию')}</span>
        <i>{drop.item.name}</i>
      </span>
    </div>,
    document.body,
  )
}

export default RelicBanner
