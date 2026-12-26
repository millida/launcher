import { hasMillidaAccount } from '../../lib/api'
import { dailyReady, useDaily } from '../../state/daily'
import { openBonus } from '../daily/calendarAuto'
import { HubTile } from './HubTile'
import { useT } from '../../i18n'

/** Бонус дня не забран — плитка с подарком под разделами. Забрал — её нет до завтра (владелец 26.12.2026). */
export function BonusTile() {
  const t = useT()
  const ready = useDaily((s) => dailyReady(s.status)) && hasMillidaAccount()
  return ready ? <HubTile kind="daily" daily={{ title: t('Забери бонус'), sub: '', ribbon: null, hot: true, gift: true, onClick: openBonus }} /> : null
}
