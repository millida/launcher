import '../../styles/pixel/shop-sale.css'
import { saleLastDay } from '../../lib/shopSale'
import { useShopSale } from '../../state/shopSale'
import { intlTag, useT } from '../../i18n'
import { OffBadge } from './OffBadge'

/** Верх магазина: на сколько дешевле и до какого дня. Больше нигде срок не повторяется. */
export function SaleLine() {
  const t = useT()
  const sale = useShopSale()
  if (!sale) return null
  return (
    <p className="shs">
      <OffBadge pct={sale.pct} />
      <b>{t('До {date}', { date: saleLastDay(sale, intlTag()) })}</b>
    </p>
  )
}
