import { useT } from '../../i18n'
import { usePlusOffer } from '../../lib/plusOffer'
import type { Tier } from './PlusV4'
import '../../styles/pixel/plus-price.css'

/** Цена подписки: месяц при оплате за год, рядом обычный месяц зачёркнут и скидка, мелко — сколько спишут за год. Года нет — обычный месяц. */
export function PlusPrice({ tier }: { tier: Tier }) {
  const t = useT()
  const { month, year } = usePlusOffer(tier)
  if (!year && !month) return null
  return (
    <div className="pyp">
      <span className="pyp-row">
        <b>{year ? year.month : month}</b>
        <i>{t('в месяц')}</i>
        {year ? <s>{year.was}</s> : null}
        {year ? <em>−{year.pct}%</em> : null}
      </span>
      {year ? <small>{t('при оплате за год, {price}', { price: year.total })}</small> : null}
    </div>
  )
}
