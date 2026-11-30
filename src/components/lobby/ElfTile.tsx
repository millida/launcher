import { useEffect, useState } from 'react'
import { PxIcon } from '../PxIcon'
import { hasMillidaAccount } from '../../lib/api'
import { loadElfLetter, type ElfLetter } from '../../lib/elfLetter'
import { useT } from '../../i18n'
import '../../styles/pixel/hubtile.css'
import '../../styles/pixel/elf-tile.css'

/**
 * Плитка «Письмо эльфам» в лобби (ТЗ нового года, раздел 9: «плитка в лобби и в магазине»).
 * Видна, только пока служба принимает письмо (01.12–25.12) и оно ещё не отправлено.
 * Свой чанк: Play.tsx монтирует её через lazyHost только в новогодний сезон.
 */
export default function ElfTile() {
  const t = useT()
  const [letter, setLetter] = useState<ElfLetter | null>(null)
  const signedIn = hasMillidaAccount()

  const load = () => {
    if (!signedIn) return
    loadElfLetter()
      .then(setLetter)
      .catch(() => setLetter(null))
  }
  useEffect(load, [signedIn])

  if (!letter?.open || letter.sent) return null
  const open = () => void import('../elf/ElfLetter').then((m) => m.openElfLetter(load))
  return (
    <button
      type="button"
      className="ht ht-elf is-gift"
      data-sound="nav"
      data-track="tile_elf"
      data-section="lobby_tiles"
      onClick={open}
      aria-label={t('Письмо эльфам') + ': ' + t('Написать')}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      <span className="ht-artbox" aria-hidden="true">
        <PxIcon name="gift" className="ht-elf-art" />
      </span>
      <span className="ht-band">
        <b className="ht-title">{t('Письмо эльфам')}</b>
        <span className="ht-sub">{t('Написать')}</span>
      </span>
      <span className="ht-gift" aria-hidden="true">
        !
      </span>
    </button>
  )
}
