import { PxIcon } from '../PxIcon'
import { hasMillidaAccount } from '../../lib/api'
import { dailyReady, useDaily } from '../../state/daily'
import { openBonus } from '../daily/calendarAuto'
import { useT } from '../../i18n'
import '../../styles/pixel/bonus-tile.css'

/** Бонус дня не забран — плитка с подарком под разделами. Забрал — её нет до завтра (владелец 26.12.2026). */
export function BonusTile() {
  const t = useT()
  const ready = useDaily((s) => dailyReady(s.status)) && hasMillidaAccount()
  if (!ready) return null
  return (
    <button type="button" className="bns" data-tile data-sound="nav" data-track="tile_bonus" data-section="lobby_tiles" onClick={openBonus}>
      <span className="bns-pl" aria-hidden="true" />
      <PxIcon name="gift" size={44} />
      <b>{t('Забери бонус')}</b>
    </button>
  )
}
