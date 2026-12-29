import { useEffect } from 'react'
import { isLegend, useLegends } from '../../state/legends'
import { useT } from '../../i18n'
import { LegendBadge } from './LegendBadge'

/** Значок «Легенда» у ника — у тех, кто привёл пятьдесят друзей. */
export function LegendMark({ id, nick, size }: { id?: string; nick?: string; size: number }) {
  const t = useT()
  const on = useLegends((s) => isLegend(s, id, nick))
  useEffect(() => void useLegends.getState().load(), [])
  return on ? <LegendBadge size={size} title={t('Легенда')} /> : null
}
